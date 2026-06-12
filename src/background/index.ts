/**
 * Background Service Worker
 *
 * Handles extension lifecycle events, keyboard shortcut commands,
 * and message routing between content scripts and the popup.
 */

import type { DomainMapping, ExtensionMessage } from '../types';
import { STORAGE_KEYS, DEFAULT_SETTINGS, DEFAULT_PROFILES } from '../types';

// ────────────────────────────────────────────────────────────────────
// 1. Extension Install / Update
// ────────────────────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') {
    console.log('[FormFill:BG] Extension installed – setting defaults');

    // Set default settings
    const existing = await chrome.storage.local.get([
      STORAGE_KEYS.SETTINGS,
      STORAGE_KEYS.PROFILES,
      STORAGE_KEYS.ACTIVE_PROFILE_ID,
      STORAGE_KEYS.DOMAIN_MAPPINGS,
    ]);

    const updates: Record<string, unknown> = {};

    if (!existing[STORAGE_KEYS.SETTINGS]) {
      updates[STORAGE_KEYS.SETTINGS] = DEFAULT_SETTINGS;
    }

    if (!existing[STORAGE_KEYS.PROFILES]) {
      updates[STORAGE_KEYS.PROFILES] = DEFAULT_PROFILES;
    }

    if (!existing[STORAGE_KEYS.ACTIVE_PROFILE_ID] && DEFAULT_PROFILES.length > 0) {
      updates[STORAGE_KEYS.ACTIVE_PROFILE_ID] = DEFAULT_PROFILES[0].id;
    }

    if (!existing[STORAGE_KEYS.DOMAIN_MAPPINGS]) {
      updates[STORAGE_KEYS.DOMAIN_MAPPINGS] = [];
    }

    if (Object.keys(updates).length > 0) {
      await chrome.storage.local.set(updates);
    }
  }

  if (details.reason === 'update') {
    console.log('[FormFill:BG] Extension updated');

    // Merge any new default settings keys (non-destructive)
    const stored = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
    const currentSettings = stored[STORAGE_KEYS.SETTINGS] || {};
    const merged = { ...DEFAULT_SETTINGS, ...currentSettings };
    await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: merged });
  }
});

// ────────────────────────────────────────────────────────────────────
// 2. Keyboard Shortcut Commands
// ────────────────────────────────────────────────────────────────────

if (typeof chrome !== 'undefined' && chrome.commands) {
  chrome.commands.onCommand.addListener(async (command: string) => {
    switch (command) {
      case 'fill-form':
        await handleFillFormCommand();
        break;

      case 'undo-fill':
        await sendMessageToActiveTab({ type: 'UNDO_FILL' });
        break;

      case 'toggle-teach-mode':
        await sendMessageToActiveTab({ type: 'START_TEACH_MODE' });
        break;

      default:
        console.log(`[FormFill:BG] Unknown command: ${command}`);
    }
  });
}

/**
 * Loads the active profile and settings from storage, then sends a
 * FILL_FORM message to the active tab's content script.
 */
async function handleFillFormCommand(): Promise<void> {
  try {
    const stored = await chrome.storage.local.get([
      STORAGE_KEYS.ACTIVE_PROFILE_ID,
      STORAGE_KEYS.PROFILES,
      STORAGE_KEYS.SETTINGS,
      STORAGE_KEYS.DOMAIN_MAPPINGS,
    ]);

    const settings = { ...DEFAULT_SETTINGS, ...(stored[STORAGE_KEYS.SETTINGS] || {}) };
    const activeProfileId = stored[STORAGE_KEYS.ACTIVE_PROFILE_ID];
    const profiles = stored[STORAGE_KEYS.PROFILES] || [];
    const domainMappings: DomainMapping[] =
      stored[STORAGE_KEYS.DOMAIN_MAPPINGS] || [];

    if (!activeProfileId) {
      console.warn('[FormFill:BG] No active profile set');
      return;
    }

    const activeProfile = profiles.find(
      (p: { id: string }) => p.id === activeProfileId
    );
    if (!activeProfile) {
      console.warn('[FormFill:BG] Active profile not found:', activeProfileId);
      return;
    }

    // Get the active tab's URL for domain matching
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    if (!tab?.id || !tab.url) return;

    let domain = '';
    try {
      domain = new URL(tab.url).hostname;
    } catch {
      domain = '';
    }

    await chrome.tabs.sendMessage(tab.id, {
      type: 'FILL_FORM',
      payload: {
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
        ai: {
          enableGroq: settings.enableGroq ?? false,
          groqApiKey: settings.groqApiKey ?? '',
          groqModel: settings.groqModel ?? 'llama-3.3-70b-versatile',
          resumeText: settings.resumeText ?? '',
        },
      },
    } satisfies ExtensionMessage);
  } catch (err) {
    console.error('[FormFill:BG] Failed to execute fill-form command:', err);
  }
}

// ────────────────────────────────────────────────────────────────────
// 3. Message Routing
// ────────────────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener(
  (
    message: ExtensionMessage,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void
  ) => {
    if (message?.type === 'GENERATE_AI_VALUES') {
      const payload = message.payload || {};
      const { fields = [], resumeText = '', groqApiKey = '', groqModel = '' } = payload;

      if (!groqApiKey) {
        sendResponse({ success: false, error: 'No Groq API key configured' });
        return false;
      }

      chrome.storage.local.set({ 
        lastAiStatus: `Calling Groq API (${fields.length} fields)...`,
        lastAiError: null 
      });

      callGroqAPI(fields, resumeText, groqApiKey, groqModel)
        .then(async (aiValues) => {
          await chrome.storage.local.set({ lastAiStatus: 'Groq API call succeeded!' });
          sendResponse({ success: true, values: aiValues });
        })
        .catch(async (err) => {
          const errMsg = err instanceof Error ? err.message : 'Groq API call failed';
          await chrome.storage.local.set({ 
            lastAiStatus: 'Groq API call failed', 
            lastAiError: errMsg 
          });
          sendResponse({ success: false, error: errMsg });
        });

      return true; // Keep channel open for async response
    }

    handleBackgroundMessage(message, sender, sendResponse).catch((err) => {
      console.error('[FormFill:BG] Error in handleBackgroundMessage:', err);
      try {
        sendResponse({ success: false, error: err instanceof Error ? err.message : 'Internal error' });
      } catch {
        // ignore
      }
    });
    return true; // keep channel open for async response
  }
);

async function handleBackgroundMessage(
  message: ExtensionMessage,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void
): Promise<void> {
  try {
    switch (message.type) {
      // ── Save Mapping (from Teach Mode) ──────────────────────────
      case 'SAVE_MAPPING': {
        const mapping = message.payload as DomainMapping;
        if (!mapping) {
          sendResponse({ success: false, error: 'No mapping payload' });
          return;
        }

        const stored = await chrome.storage.local.get(STORAGE_KEYS.DOMAIN_MAPPINGS);
        const mappings: DomainMapping[] =
          stored[STORAGE_KEYS.DOMAIN_MAPPINGS] || [];

        // Upsert: replace existing mapping for same domain + selector
        const existingIdx = mappings.findIndex(
          (m) =>
            m.domain === mapping.domain && m.selector === mapping.selector
        );

        if (existingIdx >= 0) {
          mappings[existingIdx] = mapping;
        } else {
          mappings.push(mapping);
        }

        await chrome.storage.local.set({
          [STORAGE_KEYS.DOMAIN_MAPPINGS]: mappings,
        });

        console.log('[FormFill:BG] Saved domain mapping:', mapping);
        sendResponse({ success: true, totalMappings: mappings.length });
        break;
      }

      // ── Fill Result (from Content Script) ────────────────────────
      case 'FILL_RESULT': {
        // Forward to popup if it's listening (popup can re-query if needed)
        console.log('[FormFill:BG] Fill result received:', message.payload);
        sendResponse({ success: true });
        break;
      }

      // ── Stop Teach Mode (forwarded from content script banner) ──
      case 'STOP_TEACH_MODE': {
        // The content script already handled stopping locally.
        // If the popup is open it should update its UI.
        console.log('[FormFill:BG] Teach mode stopped');
        sendResponse({ success: true });
        break;
      }

      default:
        // Messages not intended for the background; ignore gracefully.
        sendResponse({ success: true });
    }
  } catch (err) {
    console.error('[FormFill:BG] Error handling message:', err);
    sendResponse({
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    });
  }
}

// ────────────────────────────────────────────────────────────────────
// Utility: Send message to the active tab
// ────────────────────────────────────────────────────────────────────

async function sendMessageToActiveTab(
  message: ExtensionMessage
): Promise<void> {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    if (tab?.id) {
      await chrome.tabs.sendMessage(tab.id, message);
    }
  } catch (err) {
    console.warn('[FormFill:BG] Could not send message to active tab:', err);
  }
}

// ────────────────────────────────────────────────────────────────────
// Groq API Integration
// ────────────────────────────────────────────────────────────────────

interface FieldDescriptor {
  id: string;
  name: string;
  type: string;
  label: string;
  placeholder: string;
  tagName: string;
  options?: string[];
}

/**
 * Calls the Groq API to generate values for unmatched form fields.
 * Uses JSON mode for structured responses.
 */
async function callGroqAPI(
  fields: FieldDescriptor[],
  resumeText: string,
  apiKey: string,
  model: string
): Promise<Record<string, string>> {
  const fieldDescriptions = fields
    .map((f, i) => {
      const parts = [`Field ${i + 1}:`];
      if (f.label) parts.push(`label="${f.label}"`);
      if (f.name) parts.push(`name="${f.name}"`);
      if (f.id) parts.push(`id="${f.id}"`);
      if (f.placeholder) parts.push(`placeholder="${f.placeholder}"`);
      if (f.type) parts.push(`type="${f.type}"`);
      if (f.tagName) parts.push(`tag="${f.tagName}"`);
      if (f.options && f.options.length > 0) {
        parts.push(`options=[${f.options.map(opt => `"${opt}"`).join(', ')}]`);
      }
      return parts.join(' ');
    })
    .join('\n');

  const systemPrompt = `You are a smart form-filling assistant. Given a user's resume/profile and a list of form fields, generate the most appropriate values for each field.

Rules:
- Return a JSON object where each key is the field's "id" (or "name" if id is empty) and the value is the string to fill in.
- For text inputs, provide concise, accurate values extracted or inferred from the resume.
- For textarea fields (essays, cover letters, "why" questions), generate thoughtful, well-written responses based on the resume context and the field's label/placeholder.
- For select/dropdown fields (tag="select"), you MUST select one of the values listed in the "options" array. Choose the most appropriate option based on the user's resume/profile and the field label. Return the exact selected option string.
- If you truly cannot determine a value, omit that field from the response.
- Do NOT include any explanation, only return the JSON object.`;

  const userPrompt = `Here is the user's resume/profile information:

---
${resumeText}
---

Here are the form fields that need values:

${fieldDescriptions}

Return a JSON object mapping each field identifier to its appropriate value.`;

  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.3,
      max_tokens: 4096,
    }),
  });

  if (!response.ok) {
    const errBody = await response.text();
    throw new Error(`Groq API error ${response.status}: ${errBody}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;

  if (!content) {
    throw new Error('Groq API returned empty response');
  }

  try {
    return JSON.parse(content) as Record<string, string>;
  } catch {
    throw new Error('Failed to parse Groq API response as JSON');
  }
}
