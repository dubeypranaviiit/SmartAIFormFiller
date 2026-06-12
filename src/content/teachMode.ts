/**
 * Teach Mode
 *
 * When activated, overlays the page with interactive UI that lets
 * the user click on form fields and assign them to profile keys.
 * Runs entirely in the content-script context using pure DOM manipulation.
 */

import { buildUniqueSelector } from '../heuristics/heuristicsEngine';
import type { DomainMapping, ExtensionMessage } from '../types';
import { STORAGE_KEYS } from '../types';

// ────────────────────────────────────────────────────────────────────
// State
// ────────────────────────────────────────────────────────────────────

type FormElement = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

let isTeachModeActive = false;
let highlightOverlay: HTMLDivElement | null = null;
let currentModal: HTMLDivElement | null = null;
let currentHighlightedElement: FormElement | null = null;

// Bound listener references so we can remove them later
let boundMouseOver: ((e: MouseEvent) => void) | null = null;
let boundMouseOut: ((e: MouseEvent) => void) | null = null;
let boundClick: ((e: MouseEvent) => void) | null = null;

// ────────────────────────────────────────────────────────────────────
// Common field options offered in the mapping modal
// ────────────────────────────────────────────────────────────────────

const FIELD_OPTIONS: { key: string; label: string; icon: string }[] = [
  { key: 'firstName',  label: 'First Name',  icon: '👤' },
  { key: 'lastName',   label: 'Last Name',   icon: '👤' },
  { key: 'fullName',   label: 'Full Name',   icon: '📛' },
  { key: 'email',      label: 'Email',       icon: '✉️' },
  { key: 'phone',      label: 'Phone',       icon: '📞' },
  { key: 'company',    label: 'Company',     icon: '🏢' },
  { key: 'jobTitle',   label: 'Job Title',   icon: '💼' },
  { key: 'address',    label: 'Address',     icon: '📍' },
  { key: 'city',       label: 'City',        icon: '🏙️' },
  { key: 'state',      label: 'State',       icon: '🗺️' },
  { key: 'zipCode',    label: 'Zip Code',    icon: '📮' },
  { key: 'country',    label: 'Country',     icon: '🌍' },
  { key: 'linkedin',   label: 'LinkedIn',    icon: '🔗' },
  { key: 'github',     label: 'GitHub',      icon: '🐙' },
  { key: 'website',    label: 'Website',     icon: '🌐' },
  { key: 'twitter',    label: 'Twitter / X', icon: '🐦' },
];

// ────────────────────────────────────────────────────────────────────
// 1. Start Teach Mode
// ────────────────────────────────────────────────────────────────────

export function startTeachMode(): void {
  if (isTeachModeActive) return;
  isTeachModeActive = true;

  // Create the highlight overlay element (follows mouse over form fields)
  highlightOverlay = document.createElement('div');
  highlightOverlay.id = 'formfill-teach-overlay';
  Object.assign(highlightOverlay.style, {
    position: 'fixed',
    pointerEvents: 'none',
    border: '2px solid #6366f1',
    borderRadius: '4px',
    backgroundColor: 'rgba(99, 102, 241, 0.08)',
    boxShadow: '0 0 0 4px rgba(99, 102, 241, 0.15)',
    transition: 'all 0.15s ease',
    zIndex: '2147483645',
    display: 'none',
  });
  document.body.appendChild(highlightOverlay);

  // Inject toast banner so the user knows teach mode is active
  injectTeachBanner();

  // Event listeners
  boundMouseOver = handleMouseOver;
  boundMouseOut = handleMouseOut;
  boundClick = handleClick;

  document.addEventListener('mouseover', boundMouseOver, true);
  document.addEventListener('mouseout', boundMouseOut, true);
  document.addEventListener('click', boundClick, true);
}

// ────────────────────────────────────────────────────────────────────
// 2. Stop Teach Mode
// ────────────────────────────────────────────────────────────────────

export function stopTeachMode(): void {
  if (!isTeachModeActive) return;
  isTeachModeActive = false;

  // Remove listeners
  if (boundMouseOver) document.removeEventListener('mouseover', boundMouseOver, true);
  if (boundMouseOut) document.removeEventListener('mouseout', boundMouseOut, true);
  if (boundClick) document.removeEventListener('click', boundClick, true);
  boundMouseOver = null;
  boundMouseOut = null;
  boundClick = null;

  // Remove overlay
  highlightOverlay?.remove();
  highlightOverlay = null;

  // Remove any open modal
  removeModal();

  // Remove banner
  const banner = document.getElementById('formfill-teach-banner');
  banner?.remove();

  // Reset element highlights
  currentHighlightedElement = null;
}

// ────────────────────────────────────────────────────────────────────
// 3. Create Mapping Modal
// ────────────────────────────────────────────────────────────────────

/**
 * Creates a DOM-based modal near the clicked element that shows
 * a dropdown of common field mappings plus a custom text input.
 */
export function createMappingModal(
  element: FormElement,
  onSave: (fieldKey: string) => void,
  onCancel: () => void
): HTMLDivElement {
  removeModal();

  const rect = element.getBoundingClientRect();
  const modal = document.createElement('div');
  modal.id = 'formfill-teach-modal';

  // Position near the element
  const top = Math.min(rect.bottom + 8, window.innerHeight - 420);
  const left = Math.min(rect.left, window.innerWidth - 280);

  Object.assign(modal.style, {
    position: 'fixed',
    top: `${top}px`,
    left: `${left}px`,
    width: '260px',
    maxHeight: '400px',
    overflowY: 'auto',
    backgroundColor: '#1e1e2e',
    color: '#cdd6f4',
    borderRadius: '12px',
    boxShadow: '0 20px 60px rgba(0,0,0,0.5), 0 0 0 1px rgba(99,102,241,0.3)',
    zIndex: '2147483646',
    fontFamily: "'Inter', 'Segoe UI', system-ui, sans-serif",
    fontSize: '13px',
    padding: '0',
    animation: 'formfill-fadeIn 0.15s ease',
  });

  // Inject keyframe animation if not already present
  injectModalStyles();

  // Header
  const header = document.createElement('div');
  Object.assign(header.style, {
    padding: '12px 14px 8px',
    borderBottom: '1px solid rgba(255,255,255,0.08)',
    fontWeight: '600',
    fontSize: '12px',
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
    color: '#a6adc8',
  });
  header.textContent = 'Map this field to:';
  modal.appendChild(header);

  // Field option buttons
  const optionsList = document.createElement('div');
  Object.assign(optionsList.style, {
    padding: '6px',
  });

  for (const opt of FIELD_OPTIONS) {
    const btn = document.createElement('button');
    Object.assign(btn.style, {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      width: '100%',
      padding: '8px 10px',
      border: 'none',
      borderRadius: '8px',
      background: 'transparent',
      color: '#cdd6f4',
      cursor: 'pointer',
      fontSize: '13px',
      fontFamily: 'inherit',
      textAlign: 'left',
      transition: 'background 0.15s ease',
    });
    btn.innerHTML = `<span style="font-size:15px">${opt.icon}</span> ${opt.label}`;

    btn.addEventListener('mouseenter', () => {
      btn.style.backgroundColor = 'rgba(99,102,241,0.15)';
    });
    btn.addEventListener('mouseleave', () => {
      btn.style.backgroundColor = 'transparent';
    });
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      onSave(opt.key);
    });

    optionsList.appendChild(btn);
  }
  modal.appendChild(optionsList);

  // Custom input
  const customSection = document.createElement('div');
  Object.assign(customSection.style, {
    padding: '8px 10px 10px',
    borderTop: '1px solid rgba(255,255,255,0.08)',
  });

  const customLabel = document.createElement('div');
  Object.assign(customLabel.style, {
    fontSize: '11px',
    color: '#a6adc8',
    marginBottom: '6px',
    fontWeight: '500',
  });
  customLabel.textContent = 'Or type a custom field key:';
  customSection.appendChild(customLabel);

  const customRow = document.createElement('div');
  Object.assign(customRow.style, {
    display: 'flex',
    gap: '6px',
  });

  const customInput = document.createElement('input');
  customInput.type = 'text';
  customInput.placeholder = 'e.g. middleName';
  Object.assign(customInput.style, {
    flex: '1',
    padding: '6px 10px',
    border: '1px solid rgba(255,255,255,0.12)',
    borderRadius: '6px',
    background: '#313244',
    color: '#cdd6f4',
    fontSize: '13px',
    fontFamily: 'inherit',
    outline: 'none',
  });
  customInput.addEventListener('focus', () => {
    customInput.style.borderColor = '#6366f1';
  });
  customInput.addEventListener('blur', () => {
    customInput.style.borderColor = 'rgba(255,255,255,0.12)';
  });
  customInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const key = customInput.value.trim();
      if (key) onSave(key);
    }
    if (e.key === 'Escape') {
      onCancel();
    }
  });
  customRow.appendChild(customInput);

  const saveBtn = document.createElement('button');
  Object.assign(saveBtn.style, {
    padding: '6px 12px',
    border: 'none',
    borderRadius: '6px',
    background: '#6366f1',
    color: '#fff',
    fontSize: '12px',
    fontWeight: '600',
    cursor: 'pointer',
    fontFamily: 'inherit',
    transition: 'background 0.15s ease',
  });
  saveBtn.textContent = 'Save';
  saveBtn.addEventListener('mouseenter', () => {
    saveBtn.style.background = '#4f46e5';
  });
  saveBtn.addEventListener('mouseleave', () => {
    saveBtn.style.background = '#6366f1';
  });
  saveBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const key = customInput.value.trim();
    if (key) onSave(key);
  });
  customRow.appendChild(saveBtn);
  customSection.appendChild(customRow);
  modal.appendChild(customSection);

  // Cancel link
  const cancelRow = document.createElement('div');
  Object.assign(cancelRow.style, {
    padding: '6px 10px 10px',
    textAlign: 'center',
  });
  const cancelBtn = document.createElement('button');
  Object.assign(cancelBtn.style, {
    background: 'none',
    border: 'none',
    color: '#a6adc8',
    cursor: 'pointer',
    fontSize: '12px',
    fontFamily: 'inherit',
    textDecoration: 'underline',
  });
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    onCancel();
  });
  cancelRow.appendChild(cancelBtn);
  modal.appendChild(cancelRow);

  document.body.appendChild(modal);
  currentModal = modal;

  // Focus the custom input after a tick (allows animation to start)
  requestAnimationFrame(() => customInput.focus());

  return modal;
}

// ────────────────────────────────────────────────────────────────────
// Internal helpers
// ────────────────────────────────────────────────────────────────────

function isFormElement(el: Element): el is FormElement {
  return (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
  );
}

function handleMouseOver(e: MouseEvent): void {
  const target = e.target as Element;
  if (!target || !isFormElement(target)) return;

  currentHighlightedElement = target;
  if (highlightOverlay) {
    const rect = target.getBoundingClientRect();
    Object.assign(highlightOverlay.style, {
      display: 'block',
      top: `${rect.top - 2}px`,
      left: `${rect.left - 2}px`,
      width: `${rect.width + 4}px`,
      height: `${rect.height + 4}px`,
    });
  }
}

function handleMouseOut(e: MouseEvent): void {
  const target = e.target as Element;
  if (!target || !isFormElement(target)) return;

  if (currentHighlightedElement === target) {
    currentHighlightedElement = null;
    if (highlightOverlay) {
      highlightOverlay.style.display = 'none';
    }
  }
}

function handleClick(e: MouseEvent): void {
  const target = e.target as Element;

  // Ignore clicks inside our own modal
  if (currentModal?.contains(target)) return;

  if (!target || !isFormElement(target)) {
    removeModal();
    return;
  }

  e.preventDefault();
  e.stopPropagation();

  const element = target;
  const selector = buildUniqueSelector(element);
  const domain = window.location.hostname;

  createMappingModal(
    element,
    // onSave
    async (fieldKey: string) => {
      const mapping: DomainMapping = {
        domain,
        selector,
        fieldAttribute: element.getAttribute('name') || element.id || '',
        mapsTo: fieldKey,
      };

      // Persist to chrome.storage.local
      try {
        const stored = await chrome.storage.local.get(STORAGE_KEYS.DOMAIN_MAPPINGS);
        const mappings: DomainMapping[] = stored[STORAGE_KEYS.DOMAIN_MAPPINGS] || [];

        // Replace existing mapping for same domain + selector, or append
        const existingIdx = mappings.findIndex(
          (m) => m.domain === mapping.domain && m.selector === mapping.selector
        );
        if (existingIdx >= 0) {
          mappings[existingIdx] = mapping;
        } else {
          mappings.push(mapping);
        }

        await chrome.storage.local.set({ [STORAGE_KEYS.DOMAIN_MAPPINGS]: mappings });
      } catch (err) {
        console.warn('[FormFill:TeachMode] Failed to save mapping:', err);
      }

      // Notify background / popup
      try {
        chrome.runtime.sendMessage({
          type: 'SAVE_MAPPING',
          payload: mapping,
        } satisfies ExtensionMessage);
      } catch {
        // Content script may not be able to reach background in all states
      }

      // Visual feedback
      element.style.outline = '2px solid #22c55e';
      setTimeout(() => {
        element.style.outline = '';
      }, 1500);

      removeModal();
    },
    // onCancel
    () => {
      removeModal();
    }
  );
}

function removeModal(): void {
  currentModal?.remove();
  currentModal = null;
}

function injectTeachBanner(): void {
  // Remove existing banner if any
  document.getElementById('formfill-teach-banner')?.remove();

  const banner = document.createElement('div');
  banner.id = 'formfill-teach-banner';
  Object.assign(banner.style, {
    position: 'fixed',
    top: '12px',
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: '2147483647',
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '10px 20px',
    backgroundColor: '#1e1e2e',
    color: '#cdd6f4',
    borderRadius: '12px',
    boxShadow: '0 8px 30px rgba(0,0,0,0.4), 0 0 0 1px rgba(99,102,241,0.3)',
    fontFamily: "'Inter', 'Segoe UI', system-ui, sans-serif",
    fontSize: '13px',
    fontWeight: '500',
    animation: 'formfill-fadeIn 0.2s ease',
  });

  banner.innerHTML = `
    <span style="font-size:16px">🎓</span>
    <span><strong>Teach Mode Active</strong> — Click on any form field to map it</span>
  `;

  const closeBtn = document.createElement('button');
  Object.assign(closeBtn.style, {
    marginLeft: '8px',
    padding: '4px 10px',
    border: 'none',
    borderRadius: '6px',
    background: 'rgba(255,255,255,0.1)',
    color: '#cdd6f4',
    cursor: 'pointer',
    fontSize: '12px',
    fontFamily: 'inherit',
  });
  closeBtn.textContent = '✕ Exit';
  closeBtn.addEventListener('click', () => {
    stopTeachMode();
    try {
      chrome.runtime.sendMessage({
        type: 'STOP_TEACH_MODE',
      } satisfies ExtensionMessage);
    } catch {
      // Ignore if background isn't reachable
    }
  });
  banner.appendChild(closeBtn);

  document.body.appendChild(banner);
}

let stylesInjected = false;

function injectModalStyles(): void {
  if (stylesInjected) return;
  stylesInjected = true;

  const style = document.createElement('style');
  style.textContent = `
    @keyframes formfill-fadeIn {
      from { opacity: 0; transform: translateY(-4px); }
      to   { opacity: 1; transform: translateY(0); }
    }

    #formfill-teach-modal::-webkit-scrollbar {
      width: 6px;
    }
    #formfill-teach-modal::-webkit-scrollbar-track {
      background: transparent;
    }
    #formfill-teach-modal::-webkit-scrollbar-thumb {
      background: rgba(255,255,255,0.15);
      border-radius: 3px;
    }
  `;
  document.head.appendChild(style);
}
