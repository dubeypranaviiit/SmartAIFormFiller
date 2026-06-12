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
} from '../mapping/mappingEngine';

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
        const result = executeFill(payload);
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
  matches: Array<{
    selector: string;
    profileKey: string;
    confidence: number;
    source: string;
  }>;
}

function executeFill(payload: FillPayload): FillResult {
  const { profileFields, domainMappings, domain, settings } = payload;

  // 1. Scan for form fields
  const elements = getFormFields();

  // 2. Capture current state for undo
  const undoEntries = captureFormState(elements);

  // 3. Match fields to profile
  const matches: FieldMatchResult[] = matchFieldsToProfile(
    elements,
    profileFields,
    domainMappings,
    domain,
    settings
  );

  // 4. Fill matched fields
  const filledCount = fillFormFields(matches, settings);

  // 5. Save undo state (only if we actually filled something)
  if (filledCount > 0) {
    pushUndoState(undoEntries);
  }

  return {
    success: true,
    filledCount,
    totalFields: elements.length,
    matchedFields: matches.length,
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

    executeFill(fillPayload);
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
