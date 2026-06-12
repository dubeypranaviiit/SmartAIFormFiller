/**
 * Content Script – Entry Point
 *
 * Runs on every page. Listens for messages from the popup and
 * background service worker, orchestrates form filling, undo,
 * and teach mode.
 */

import type { DomainMapping, ExtensionMessage, FieldMatchResult } from '../types';
import { STORAGE_KEYS, DEFAULT_SETTINGS } from '../types';

import { startTeachMode, stopTeachMode } from './teachMode';
import {
  captureFormState,
  pushUndoState,
  popUndoState,
  hasUndoState,
  clearUndoState,
} from './undoSystem';
import {
  getFormFields,
  matchFieldsToProfile,
  fillFormFields,
  isElementHidden,
  getElementValue,
  isContentEditable,
} from '../mapping/mappingEngine';
import { extractFieldInfo, buildUniqueSelector } from '../heuristics/heuristicsEngine';

// ────────────────────────────────────────────────────────────────────
// Types
// ────────────────────────────────────────────────────────────────────

interface FillPayload {
  profileFields: Record<string, string>;
  domainMappings: DomainMapping[];
  domain: string;
  settings: {
    fillOnlyEmpty: boolean;
    skipHidden: boolean;
    highlightFilled: boolean;
    confidenceThreshold: number;
    enableConfidenceThreshold: boolean;
  };
  ai?: {
    enableGroq: boolean;
    groqApiKey: string;
    groqModel: string;
    resumeText: string;
  };
}

// ────────────────────────────────────────────────────────────────────
// Message Listener
// ────────────────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener(
  (
    message: ExtensionMessage,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void
  ) => {
    // We handle async responses by returning true and calling sendResponse later.
    handleMessage(message, sendResponse);
    return true; // keep the message channel open for async response
  }
);

async function handleMessage(
  message: ExtensionMessage,
  sendResponse: (response?: unknown) => void
): Promise<void> {
  try {
    switch (message.type) {
      // ── Fill Form ────────────────────────────────────────────────
      case 'FILL_FORM': {
        const payload = message.payload as FillPayload;
        executeFill(payload).then((result) => {
          sendResponse(result);

          // Also notify the background so popup can update
          try {
            chrome.runtime.sendMessage({
              type: 'FILL_RESULT',
              payload: result,
            } satisfies ExtensionMessage);
          } catch {
            // popup may be closed
          }
        }).catch((err) => {
          console.error('[FormFill:Content] Fill error:', err);
          sendResponse({ success: false, error: err instanceof Error ? err.message : 'Fill failed' });
        });
        break;
      }

      // ── Undo Fill ────────────────────────────────────────────────
      case 'UNDO_FILL': {
        if (hasUndoState()) {
          const restored = popUndoState();
          sendResponse({ success: true, restoredCount: restored });
        } else {
          sendResponse({ success: false, error: 'Nothing to undo' });
        }
        break;
      }

      // ── Teach Mode ──────────────────────────────────────────────
      case 'START_TEACH_MODE': {
        startTeachMode();
        sendResponse({ success: true });
        break;
      }

      case 'STOP_TEACH_MODE': {
        stopTeachMode();
        sendResponse({ success: true });
        break;
      }

      // ── Get Form Fields ──────────────────────────────────────────
      case 'GET_FORM_FIELDS': {
        const fields = getFormFields();
        sendResponse({
          success: true,
          fieldCount: fields.length,
          fields: fields.map((el) => ({
            tagName: el.tagName.toLowerCase(),
            type: el.getAttribute('type') || '',
            name: el.getAttribute('name') || '',
            id: el.id || '',
            placeholder: el.getAttribute('placeholder') || '',
            isContentEditable: isContentEditable(el),
            role: el.getAttribute('role') || '',
          })),
        });
        break;
      }

      // ── Auto-fill Check ──────────────────────────────────────────
      case 'AUTO_FILL_CHECK': {
        // The background script might ask us if we should auto-fill
        // Check if auto-fill is enabled and execute if so
        await checkAutoFill();
        sendResponse({ success: true });
        break;
      }

      default:
        sendResponse({ success: false, error: `Unknown message type: ${message.type}` });
    }
  } catch (err) {
    console.error('[FormFill:Content] Error handling message:', err);
    sendResponse({
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    });
  }
}

// ────────────────────────────────────────────────────────────────────
// Fill Execution
// ────────────────────────────────────────────────────────────────────

interface FillResult {
  success: boolean;
  filledCount: number;
  totalFields: number;
  matchedFields: number;
  aiError?: string;
  aiSkippedReason?: string;
  matches: Array<{
    selector: string;
    profileKey: string;
    confidence: number;
    source: string;
  }>;
}

async function executeFill(payload: FillPayload): Promise<FillResult> {
  const { profileFields, domainMappings, domain, settings, ai } = payload;

  // 1. Scan for form fields
  const elements = getFormFields();

  // 2. Capture current state for undo
  const undoEntries = captureFormState(elements);

  // 3. Match fields to profile (local heuristics)
  const matches: FieldMatchResult[] = matchFieldsToProfile(
    elements,
    profileFields,
    domainMappings,
    domain,
    settings
  );

  // 4. AI Fallback – send unmatched fields to Groq
  let aiError: string | undefined = undefined;
  let aiSkippedReason: string | undefined = undefined;

  if (ai?.enableGroq) {
    if (!ai.groqApiKey || !ai.resumeText) {
      aiSkippedReason = 'Groq API Key or Resume text is empty in settings';
      console.warn(`[FormFill:Content] AI fallback skipped: ${aiSkippedReason}`);
    } else {
      try {
        const matchedSelectors = new Set(matches.map((m) => m.selector));

        // Collect ALL unmatched fields + textarea/contenteditable fields for AI processing
        // This ensures EVERY unfilled field gets a chance at AI-generated values
        const aiCandidates: Array<{
          element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLElement;
          selector: string;
          fieldInfo: {
            id: string;
            name: string;
            type: string;
            label: string;
            placeholder: string;
            tagName: string;
            options?: string[];
            aiKey: string; // Unique key for this field in AI response
          };
        }> = [];

        let aiFieldIndex = 0;
        for (const el of elements) {
          if (settings.skipHidden && isElementHidden(el)) continue;

          const selector = buildUniqueSelector(el);
          const info = extractFieldInfo(el);
          const isTextarea = el.tagName.toLowerCase() === 'textarea';
          const isSelect = el.tagName.toLowerCase() === 'select';
          const isEditable = isContentEditable(el);
          const isUnmatched = !matchedSelectors.has(selector);

          // Send to AI: all unmatched fields + all textareas + all contenteditable
          // (even if matched locally, AI can produce better answers for long-form fields)
          if (isUnmatched || isTextarea || isEditable) {
            // Skip if fillOnlyEmpty and field already has a value
            const currentValue = getElementValue(el).trim();
            if (settings.fillOnlyEmpty && currentValue !== '') continue;

            const labelEl = info.labelText || '';

            // Build a unique key for this field: prefer id > name > label-slug > index
            let aiKey = (el.id || '').trim();
            if (!aiKey) aiKey = (el.getAttribute('name') || '').trim();
            if (!aiKey && labelEl) {
              // Create a slug from the label text
              aiKey = 'label_' + labelEl.substring(0, 80).toLowerCase()
                .replace(/[^a-z0-9]+/g, '_')
                .replace(/^_|_$/g, '');
            }
            if (!aiKey) {
              aiKey = `field_${aiFieldIndex}`;
            }
            aiFieldIndex++;

            let options: string[] | undefined = undefined;
            if (isSelect && el instanceof HTMLSelectElement) {
              options = Array.from(el.options)
                .map((opt) => (opt.textContent || opt.value || '').trim())
                .filter(Boolean);
            }

            aiCandidates.push({
              element: el,
              selector,
              fieldInfo: {
                id: el.id || '',
                name: el.getAttribute('name') || '',
                type: el.getAttribute('type') || (isTextarea ? 'textarea' : isSelect ? 'select' : isEditable ? 'textbox' : 'text'),
                label: labelEl,
                placeholder: el.getAttribute('placeholder') || el.getAttribute('data-placeholder') || '',
                tagName: el.tagName.toLowerCase(),
                options,
                aiKey,
              },
            });
          }
        }

        if (aiCandidates.length > 0) {
          console.log(`[FormFill:Content] Sending ${aiCandidates.length} fields to Groq AI`);

          const response = await chrome.runtime.sendMessage({
            type: 'GENERATE_AI_VALUES',
            payload: {
              // Send aiKey as the id so the AI response maps back correctly
              fields: aiCandidates.map((c) => ({ ...c.fieldInfo, id: c.fieldInfo.aiKey || c.fieldInfo.id })),
              resumeText: ai.resumeText,
              groqApiKey: ai.groqApiKey,
              groqModel: ai.groqModel,
            },
          } satisfies ExtensionMessage);

          if (response?.success && response.values) {
            const aiValues = response.values as Record<string, string>;
            console.log('[FormFill:Content] AI values received:', Object.keys(aiValues).length);

            for (const candidate of aiCandidates) {
              // Try multiple key lookups: aiKey, id, name, label-slug
              const keysToTry = [
                candidate.fieldInfo.aiKey,
                candidate.fieldInfo.id,
                candidate.fieldInfo.name,
              ].filter(Boolean);

              let aiValue: string | undefined;
              for (const key of keysToTry) {
                if (key && aiValues[key]) {
                  aiValue = aiValues[key];
                  break;
                }
              }

              if (aiValue && typeof aiValue === 'string') {
                // Remove any existing local match for this selector (textarea/contenteditable override)
                const existingIdx = matches.findIndex((m) => m.selector === candidate.selector);
                if (existingIdx >= 0) {
                  matches.splice(existingIdx, 1);
                }

                matches.push({
                  element: candidate.element,
                  selector: candidate.selector,
                  profileKey: `ai:${candidate.fieldInfo.aiKey}`,
                  value: aiValue,
                  confidence: 0.85,
                  source: 'ai',
                });
              }
            }
          } else {
            aiError = response?.error || 'Unknown Groq completion failure';
            console.warn('[FormFill:Content] AI fallback failed:', aiError);
          }
        }
      } catch (err) {
        aiError = err instanceof Error ? err.message : 'AI fallback exception';
        console.warn('[FormFill:Content] AI fallback error:', err);
      }
    }
  }

  // 5. Fill matched fields (local + AI merged)
  const filledCount = fillFormFields(matches, settings);

  // 6. Save undo state (only if we actually filled something)
  if (filledCount > 0) {
    pushUndoState(undoEntries);
  }

  return {
    success: true,
    filledCount,
    totalFields: elements.length,
    matchedFields: matches.length,
    aiError,
    aiSkippedReason,
    matches: matches.map((m) => ({
      selector: m.selector,
      profileKey: m.profileKey,
      confidence: m.confidence,
      source: m.source,
    })),
  };
}

// ────────────────────────────────────────────────────────────────────
// Auto-fill on Page Load
// ────────────────────────────────────────────────────────────────────

async function checkAutoFill(): Promise<void> {
  try {
    const stored = await chrome.storage.local.get([
      STORAGE_KEYS.SETTINGS,
      STORAGE_KEYS.ACTIVE_PROFILE_ID,
      STORAGE_KEYS.PROFILES,
      STORAGE_KEYS.DOMAIN_MAPPINGS,
    ]);

    const settings = { ...DEFAULT_SETTINGS, ...(stored[STORAGE_KEYS.SETTINGS] || {}) };

    // Only auto-fill if the setting is enabled
    if (!settings.autoFillOnLoad) return;

    const activeProfileId = stored[STORAGE_KEYS.ACTIVE_PROFILE_ID];
    if (!activeProfileId) return;

    const profiles = stored[STORAGE_KEYS.PROFILES] || [];
    const activeProfile = profiles.find(
      (p: { id: string }) => p.id === activeProfileId
    );
    if (!activeProfile || !activeProfile.fields) return;

    const domainMappings: DomainMapping[] =
      stored[STORAGE_KEYS.DOMAIN_MAPPINGS] || [];
    const domain = window.location.hostname;

    const fillPayload: FillPayload = {
      profileFields: activeProfile.fields,
      domainMappings,
      domain,
      settings: {
        fillOnlyEmpty: settings.fillOnlyEmpty ?? true,
        skipHidden: settings.skipHidden ?? true,
        highlightFilled: settings.highlightFilled ?? true,
        confidenceThreshold: settings.confidenceThreshold ?? 0.6,
        enableConfidenceThreshold: settings.enableConfidenceThreshold ?? true,
      },
    };

    // Wait for DOM to be ready
    const fields = getFormFields();
    if (fields.length === 0) return; // No form fields on this page

    await executeFill(fillPayload);
  } catch (err) {
    console.warn('[FormFill:Content] Auto-fill check failed:', err);
  }
}

// ────────────────────────────────────────────────────────────────────
// Initialise on page load
// ────────────────────────────────────────────────────────────────────

/**
 * Run auto-fill check once the DOM is interactive/complete.
 */
function init(): void {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      // Small delay to let SPA frameworks render their forms
      setTimeout(checkAutoFill, 800);
    });
  } else {
    // DOM already loaded
    setTimeout(checkAutoFill, 800);
  }
}

init();

// Clean up on page unload
window.addEventListener('beforeunload', () => {
  clearUndoState();
  stopTeachMode();
});
