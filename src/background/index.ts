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
    handleBackgroundMessage(message, sender, sendResponse);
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
