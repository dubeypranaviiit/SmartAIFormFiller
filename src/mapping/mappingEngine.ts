/**
 * Mapping Engine
 *
 * Implements the multi-tiered priority matching system that maps form
 * elements to profile field keys.  Handles form scanning, matching,
 * and value filling with React/Vue/Angular event compatibility.
 *
 * Supports standard inputs, contenteditable divs, role="textbox" elements,
 * and Google Forms / LinkedIn specific selectors.
 */

import type {
  DomainMapping,
  FieldMatchResult,
  MatchSource,
} from '../types';

import {
  extractFieldInfo,
  buildUniqueSelector,
  calculateConfidence,
  findBestMatch,
} from '../heuristics/heuristicsEngine';

// ────────────────────────────────────────────────────────────────────
// Types used internally for settings shape
// ────────────────────────────────────────────────────────────────────

interface FillSettings {
  fillOnlyEmpty: boolean;
  skipHidden: boolean;
  highlightFilled: boolean;
  confidenceThreshold: number;
  enableConfidenceThreshold: boolean;
}

export type FormElement = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLElement;

// ────────────────────────────────────────────────────────────────────
// 1. Get Form Fields
// ────────────────────────────────────────────────────────────────────

/** Input types that should NOT be filled */
const EXCLUDED_INPUT_TYPES = new Set([
  'submit', 'button', 'reset', 'image', 'file', 'hidden',
]);

/**
 * Scans the current page for all fillable form elements.
 * Detects standard input/textarea/select AND non-standard elements:
 * - [contenteditable] divs (Google Docs, modern SPAs)
 * - [role="textbox"] elements (Google Forms, LinkedIn, etc.)
 * - [role="combobox"] elements
 * - Google Forms specific selectors
 */
export function getFormFields(): FormElement[] {
  const seen = new WeakSet<Element>();
  const elements: FormElement[] = [];

  // 1. Standard form elements
  const standardFields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
    'input, textarea, select'
  );
  for (const el of Array.from(standardFields)) {
    if (el instanceof HTMLInputElement) {
      const type = (el.type || 'text').toLowerCase();
      if (EXCLUDED_INPUT_TYPES.has(type)) continue;
    }
    seen.add(el);
    elements.push(el);
  }

  // 2. Contenteditable elements (Google Docs, Notion, modern editors)
  const editableElements = document.querySelectorAll<HTMLElement>(
    '[contenteditable="true"], [contenteditable=""]'
  );
  for (const el of Array.from(editableElements)) {
    if (seen.has(el)) continue;
    // Skip very large contenteditable regions (likely the entire page editor)
    if (el === document.body) continue;
    if (el.tagName === 'BODY' || el.tagName === 'HTML') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    seen.add(el);
    elements.push(el);
  }

  // 3. ARIA role-based inputs (Google Forms, LinkedIn, etc.)
  const ariaInputs = document.querySelectorAll<HTMLElement>(
    '[role="textbox"], [role="combobox"], [role="spinbutton"]'
  );
  for (const el of Array.from(ariaInputs)) {
    if (seen.has(el)) continue;
    // Don't add if this element already contains a standard input we've captured
    const standardChild = el.querySelector('input, textarea, select');
    if (standardChild && seen.has(standardChild)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    seen.add(el);
    elements.push(el);
  }

  // 4. Google Forms specific: custom input classes that might be missed
  const gFormInputs = document.querySelectorAll<HTMLElement>(
    '.quantumWizTextinputPaperinputInput, .quantumWizTextinputPapertextareaInput, ' +
    '.whsOnd, .KHxj8b, .zHQkBf'
  );
  for (const el of Array.from(gFormInputs)) {
    if (seen.has(el)) continue;
    seen.add(el);
    elements.push(el);
  }

  return elements;
}

// ────────────────────────────────────────────────────────────────────
// 2. Match Fields to Profile
// ────────────────────────────────────────────────────────────────────

/**
 * Multi-tiered priority matching.
 *
 * For every form element, walk down the priority ladder until a match
 * is found:
 *
 *   1. Saved domain mapping   (confidence 1.00, source "saved")
 *   2. Exact id match         (confidence 0.95, source "id")
 *   3. Exact name match       (confidence 0.90, source "name")
 *   4. Label text match       (confidence 0.85, source "label")
 *   5. Placeholder match      (confidence 0.80, source "placeholder")
 *   6. Aria-label match       (confidence 0.75, source "aria")
 *   7. Heuristic fuzzy match  (variable,       source "heuristic")
 */
export function matchFieldsToProfile(
  elements: FormElement[],
  profileFields: Record<string, string>,
  domainMappings: DomainMapping[],
  domain: string,
  settings: FillSettings
): FieldMatchResult[] {
  const results: FieldMatchResult[] = [];
  const profileKeys = Object.keys(profileFields);

  for (const element of elements) {
    // --- Filters -------------------------------------------------
    if (settings.skipHidden && isElementHidden(element)) continue;
    if (settings.fillOnlyEmpty && getElementValue(element).trim() !== '') continue;

    const selector = buildUniqueSelector(element);
    const fieldInfo = extractFieldInfo(element);

    let match: { profileKey: string; confidence: number; source: MatchSource } | null = null;

    // Priority 1 – Saved domain mapping
    match = checkSavedMapping(element, selector, domainMappings, domain, profileFields);

    // Priority 2 – Exact ID match
    if (!match && fieldInfo.id) {
      match = checkExactMatchAgainstKeys(fieldInfo.id, profileKeys, 0.95, 'id');
    }

    // Priority 3 – Exact name match
    if (!match && fieldInfo.name) {
      match = checkExactMatchAgainstKeys(fieldInfo.name, profileKeys, 0.90, 'name');
    }

    // Priority 4 – Label text match
    if (!match && fieldInfo.labelText) {
      match = checkExactMatchAgainstKeys(fieldInfo.labelText, profileKeys, 0.85, 'label');
    }

    // Priority 5 – Placeholder match
    if (!match && fieldInfo.placeholder) {
      match = checkExactMatchAgainstKeys(fieldInfo.placeholder, profileKeys, 0.80, 'placeholder');
    }

    // Priority 6 – Aria-label match
    if (!match && fieldInfo.ariaLabel) {
      match = checkExactMatchAgainstKeys(fieldInfo.ariaLabel, profileKeys, 0.75, 'aria');
    }

    // Priority 7 – Heuristic fuzzy match
    if (!match) {
      const heuristicResult = findBestMatch(element, profileFields);
      if (heuristicResult) {
        match = heuristicResult;
      }
    }

    // Apply confidence threshold
    if (match) {
      if (
        settings.enableConfidenceThreshold &&
        match.confidence < settings.confidenceThreshold
      ) {
        continue;
      }

      results.push({
        element,
        selector,
        profileKey: match.profileKey,
        value: profileFields[match.profileKey] ?? '',
        confidence: match.confidence,
        source: match.source,
      });
    }
  }

  return results;
}

// ────────────────────────────────────────────────────────────────────
// 3. Fill Form Fields
// ────────────────────────────────────────────────────────────────────

/** Filled-field highlight style */
const HIGHLIGHT_STYLE = 'box-shadow: 0 0 0 2px rgba(99, 102, 241, 0.45); transition: box-shadow 0.3s ease;';

/**
 * Sets the value on each matched element and dispatches framework-
 * compatible events so React, Vue, Angular, and other SPA frameworks
 * detect the change.
 */
export function fillFormFields(
  matches: FieldMatchResult[],
  settings: Pick<FillSettings, 'highlightFilled'>
): number {
  let filledCount = 0;

  for (const match of matches) {
    const { element, value } = match;
    if (!value) continue;

    try {
      if (element instanceof HTMLSelectElement) {
        fillSelect(element, value);
      } else {
        setNativeValue(element, value);
      }

      dispatchEvents(element);

      if (settings.highlightFilled) {
        const prevStyle = element.getAttribute('style') || '';
        element.setAttribute(
          'style',
          `${prevStyle}; ${HIGHLIGHT_STYLE}`
        );
        element.dataset.formfillHighlighted = 'true';
      }

      filledCount++;
    } catch (err) {
      console.warn('[FormFill] Failed to fill element:', element, err);
    }
  }

  return filledCount;
}

// ────────────────────────────────────────────────────────────────────
// 4. Dispatch Events (framework compat)
// ────────────────────────────────────────────────────────────────────

/**
 * Dispatches comprehensive events on the element for maximum
 * framework compatibility (React, Vue, Angular, Google Forms, LinkedIn).
 * Fires: focus, input (InputEvent), change, blur, and keyboard events.
 */
export function dispatchEvents(element: FormElement): void {
  // Focus the element first
  element.focus();
  element.dispatchEvent(new FocusEvent('focus', { bubbles: true }));

  // Use InputEvent for better framework compatibility (React, Angular, Google Forms)
  try {
    element.dispatchEvent(new InputEvent('input', {
      bubbles: true,
      cancelable: true,
      inputType: 'insertText',
      data: getElementValue(element),
    }));
  } catch {
    // Fallback for environments that don't support InputEvent well
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }

  element.dispatchEvent(new Event('change', { bubbles: true }));
  element.dispatchEvent(new Event('blur', { bubbles: true }));

  // Fire keyboard events for frameworks that listen to keystrokes (Google Forms, LinkedIn)
  const keyEvents: Array<'keydown' | 'keypress' | 'keyup'> = ['keydown', 'keypress', 'keyup'];
  for (const eventType of keyEvents) {
    element.dispatchEvent(new KeyboardEvent(eventType, {
      bubbles: true,
      cancelable: true,
      key: ' ',
      code: 'Space',
    }));
  }
}

// ────────────────────────────────────────────────────────────────────
// 5. Set Native Value (React / contenteditable compatibility)
// ────────────────────────────────────────────────────────────────────

/**
 * Sets the value on a form element, handling:
 * - Standard inputs/textareas via native descriptor (React compat)
 * - Contenteditable divs via execCommand + textContent fallback
 * - role="textbox" elements
 */
export function setNativeValue(
  element: FormElement,
  value: string
): void {
  // Handle contenteditable / role=textbox elements
  if (isContentEditable(element)) {
    // Focus first to activate the element
    element.focus();

    // Clear existing content
    element.textContent = '';

    // Use execCommand for best framework compatibility (works with Google Forms)
    const success = document.execCommand('insertText', false, value);

    if (!success) {
      // Fallback: direct text assignment
      element.textContent = value;
    }
    return;
  }

  // Standard input/textarea elements
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    // Attempt native setter (works in Chrome/Firefox)
    const inputDescriptor = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value'
    );
    const textareaDescriptor = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value'
    );

    const descriptor =
      element instanceof HTMLTextAreaElement
        ? textareaDescriptor
        : inputDescriptor;

    if (descriptor && descriptor.set) {
      descriptor.set.call(element, value);
    } else {
      // Fallback – direct assignment
      element.value = value;
    }
  }
}

/**
 * Check if an element is a contenteditable element (not a standard form input).
 */
export function isContentEditable(element: FormElement): boolean {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
    return false;
  }
  return element.isContentEditable ||
         element.getAttribute('contenteditable') === 'true' ||
         element.getAttribute('contenteditable') === '' ||
         element.getAttribute('role') === 'textbox';
}

// ────────────────────────────────────────────────────────────────────
// 6. Check Exact Match
// ────────────────────────────────────────────────────────────────────

/**
 * Strips special characters and checks for a case-insensitive exact
 * match between a value and any of the profile field keys.
 */
export function checkExactMatch(
  value: string,
  profileFields: Record<string, string>
): string | null {
  const normalized = normalizeKey(value);
  if (!normalized) return null;

  for (const key of Object.keys(profileFields)) {
    if (normalizeKey(key) === normalized) return key;
  }

  return null;
}

// ────────────────────────────────────────────────────────────────────
// Internal helpers
// ────────────────────────────────────────────────────────────────────

/**
 * Normalise a string for comparison: lowercase, strip special chars.
 */
function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Check if a value exactly matches any profile key (case-insensitive,
 * special-char-stripped) and return the match descriptor.
 */
function checkExactMatchAgainstKeys(
  value: string,
  profileKeys: string[],
  confidence: number,
  source: MatchSource
): { profileKey: string; confidence: number; source: MatchSource } | null {
  const normalized = normalizeKey(value);
  if (!normalized) return null;

  for (const key of profileKeys) {
    if (normalizeKey(key) === normalized) {
      return { profileKey: key, confidence, source };
    }
  }

  return null;
}

/**
 * Check saved domain mappings for this element.
 */
function checkSavedMapping(
  element: FormElement,
  selector: string,
  domainMappings: DomainMapping[],
  domain: string,
  profileFields: Record<string, string>
): { profileKey: string; confidence: number; source: MatchSource } | null {
  if (!domainMappings || domainMappings.length === 0) return null;

  for (const mapping of domainMappings) {
    if (mapping.domain !== domain) continue;

    // Match by selector
    if (mapping.selector === selector) {
      const profileKey = mapping.mapsTo;
      if (profileKey in profileFields) {
        return { profileKey, confidence: 1.0, source: 'saved' };
      }
    }

    // Match by field attribute (name or id)
    if (mapping.fieldAttribute) {
      const elName = element.getAttribute('name') || '';
      const elId = element.id || '';
      if (
        (elName && elName === mapping.fieldAttribute) ||
        (elId && elId === mapping.fieldAttribute)
      ) {
        const profileKey = mapping.mapsTo;
        if (profileKey in profileFields) {
          return { profileKey, confidence: 1.0, source: 'saved' };
        }
      }
    }
  }

  return null;
}

/**
 * Check if a form element is visually hidden.
 * Checks the element itself plus parent chain for hidden ancestors.
 */
export function isElementHidden(element: FormElement): boolean {
  if (element instanceof HTMLInputElement && element.type === 'hidden') return true;

  const style = window.getComputedStyle(element);
  if (style.display === 'none') return true;
  if (style.visibility === 'hidden') return true;
  if (style.opacity === '0') return true;

  // Zero-dimension check
  const rect = element.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return true;

  // Check parent chain for hidden ancestors (important for contenteditable in complex DOMs)
  let parent = element.parentElement;
  let depth = 0;
  while (parent && depth < 5) {
    const parentStyle = window.getComputedStyle(parent);
    if (parentStyle.display === 'none' || parentStyle.visibility === 'hidden') {
      return true;
    }
    parent = parent.parentElement;
    depth++;
  }

  return false;
}

/**
 * Get the current value of a form element.
 * Handles standard inputs, selects, and contenteditable elements.
 */
export function getElementValue(element: FormElement): string {
  if (element instanceof HTMLSelectElement) {
    return element.value;
  }
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    return element.value || '';
  }
  // Contenteditable / role=textbox elements
  return (element.textContent || element.innerText || '').trim();
}

/**
 * Fill a <select> element by matching option values or text content.
 */
function fillSelect(select: HTMLSelectElement, value: string): void {
  const lowerValue = value.toLowerCase();

  for (const option of Array.from(select.options)) {
    if (
      option.value.toLowerCase() === lowerValue ||
      (option.textContent || '').trim().toLowerCase() === lowerValue
    ) {
      select.value = option.value;
      return;
    }
  }

  // Partial / fuzzy fallback
  for (const option of Array.from(select.options)) {
    if (
      option.value.toLowerCase().includes(lowerValue) ||
      (option.textContent || '').trim().toLowerCase().includes(lowerValue)
    ) {
      select.value = option.value;
      return;
    }
  }
}
