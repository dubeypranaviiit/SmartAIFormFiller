/**
 * Smart Heuristics Engine
 *
 * Provides confidence-scored field matching using Levenshtein distance,
 * token overlap, attribute extraction, and weighted keyword matching.
 *
 * Supports standard form elements, contenteditable divs, role="textbox",
 * and complex form structures (Google Forms, LinkedIn, etc.).
 */

import { FIELD_KEYWORDS, type MatchSource } from '../types';

// ────────────────────────────────────────────────────────────────────
// 1. Levenshtein Distance
// ────────────────────────────────────────────────────────────────────

/**
 * Classic dynamic-programming Levenshtein distance between two strings.
 */
export function levenshteinDistance(a: string, b: string): number {
  const la = a.length;
  const lb = b.length;

  if (la === 0) return lb;
  if (lb === 0) return la;

  // Use two-row optimisation to reduce memory from O(n*m) → O(min(n,m))
  let prev = new Array<number>(lb + 1);
  let curr = new Array<number>(lb + 1);

  for (let j = 0; j <= lb; j++) prev[j] = j;

  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,       // deletion
        curr[j - 1] + 1,   // insertion
        prev[j - 1] + cost  // substitution
      );
    }
    [prev, curr] = [curr, prev];
  }

  return prev[lb];
}

// ────────────────────────────────────────────────────────────────────
// 2. Normalised Similarity (0.0 – 1.0)
// ────────────────────────────────────────────────────────────────────

/**
 * Returns a 0.0–1.0 similarity score derived from the Levenshtein distance
 * between two strings.  1.0 means identical, 0.0 means completely different.
 */
export function normalizedSimilarity(a: string, b: string): number {
  if (a === b) return 1.0;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1.0;
  return 1.0 - levenshteinDistance(a, b) / maxLen;
}

// ────────────────────────────────────────────────────────────────────
// 3. Token Overlap
// ────────────────────────────────────────────────────────────────────

/**
 * Returns a 0.0–1.0 score based on how many keyword tokens appear in the
 * input text.  Each keyword can be multi-word; we check for substring
 * presence and also token-level containment.
 */
export function tokenOverlap(text: string, keywords: string[]): number {
  if (!text || keywords.length === 0) return 0;

  const lowerText = text.toLowerCase().trim();
  if (lowerText.length === 0) return 0;

  const textTokens = lowerText.split(/[\s_\-.:]+/).filter(Boolean);
  let matches = 0;

  for (const keyword of keywords) {
    const lowerKeyword = keyword.toLowerCase().trim();
    if (lowerKeyword.length === 0) continue;

    // Direct substring match (handles multi-word keywords like "email address")
    if (lowerText.includes(lowerKeyword)) {
      matches++;
      continue;
    }

    // Token-level containment: every token in the keyword appears in the text
    const keywordTokens = lowerKeyword.split(/[\s_\-.:]+/).filter(Boolean);
    if (keywordTokens.length > 0 && keywordTokens.every(kt => textTokens.includes(kt))) {
      matches++;
    }
  }

  return matches / keywords.length;
}

// ────────────────────────────────────────────────────────────────────
// 4. Field Info Extraction
// ────────────────────────────────────────────────────────────────────

export interface FieldInfo {
  id: string;
  name: string;
  placeholder: string;
  ariaLabel: string;
  type: string;
  labelText: string;
  surroundingText: string;
}

/**
 * Extracts all heuristically-relevant attributes from a form element.
 * Handles standard inputs, contenteditable divs, and role-based elements.
 */
export function extractFieldInfo(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLElement
): FieldInfo {
  const id = (element.id || '').trim();
  const name = (element.getAttribute('name') || '').trim();
  const placeholder = (element.getAttribute('placeholder') ||
                       element.getAttribute('data-placeholder') || '').trim();
  const ariaLabel = (element.getAttribute('aria-label') || '').trim();

  // Determine type: check attribute first, then tag, then role
  let type = (element.getAttribute('type') || '').trim();
  if (!type) {
    const tagName = element.tagName.toLowerCase();
    if (tagName === 'textarea') type = 'textarea';
    else if (tagName === 'select') type = 'select';
    else if (element.getAttribute('role') === 'textbox') type = 'textbox';
    else if (element.getAttribute('role') === 'combobox') type = 'combobox';
    else if (element.isContentEditable) type = 'contenteditable';
    else type = tagName;
  }

  const labelText = findLabelText(element);
  const surroundingText = extractSurroundingText(element);

  return { id, name, placeholder, ariaLabel, type, labelText, surroundingText };
}

/**
 * Find the <label> text associated with this element.
 * Tries: <label for="id">, wrapping <label>, preceding sibling label,
 * aria-labelledby, aria-label, Google Forms titles, LinkedIn labels,
 * generic heading/label classes, and bold text patterns.
 */
function findLabelText(element: HTMLElement): string {
  // 1. <label for="id">
  if (element.id) {
    const label = document.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(element.id)}"]`);
    if (label) return (label.textContent || '').trim();
  }

  // 2. Closest ancestor <label>
  const parentLabel = element.closest('label');
  if (parentLabel) {
    // Get label text excluding the input element's own content
    const clone = parentLabel.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('input, select, textarea').forEach(el => el.remove());
    const text = (clone.textContent || '').trim();
    if (text) return text;
  }

  // 3. Preceding sibling label
  let sibling = element.previousElementSibling;
  while (sibling) {
    if (sibling.tagName === 'LABEL') {
      return (sibling.textContent || '').trim();
    }
    sibling = sibling.previousElementSibling;
  }

  // 4. Check aria-labelledby
  const labelledBy = element.getAttribute('aria-labelledby');
  if (labelledBy) {
    const ids = labelledBy.split(/\s+/);
    const parts: string[] = [];
    for (const refId of ids) {
      const refEl = document.getElementById(refId);
      if (refEl) parts.push((refEl.textContent || '').trim());
    }
    if (parts.length) return parts.join(' ');
  }

  // 5. Check aria-label directly on the element
  const ariaLabel = element.getAttribute('aria-label');
  if (ariaLabel && ariaLabel.trim()) return ariaLabel.trim();

  // 6. Walk up parents to extract question/header text
  //    Traversal depth = 10 for deeply nested forms (Google Forms, LinkedIn)
  let curr: HTMLElement | null = element;
  for (let i = 0; i < 10; i++) {
    if (!curr) break;

    // Google Forms question title classes (multiple versions)
    const googleFormSelectors = [
      '.M7eMe',          // Question title text
      '.Qr7Oae',         // Question container title
      '.M4DNQ',          // Another question title variant
      '.freebirdFormviewerComponentsQuestionBaseTitle',
      '.freebirdFormviewerComponentsQuestionBaseHeader',
    ];

    for (const selector of googleFormSelectors) {
      const titleEl = curr.querySelector(selector);
      if (titleEl && titleEl.textContent) {
        // Also grab description if present
        const desc = curr.querySelector('.Ho3o1e, .M4DNQ ~ .bAXJCe, .freebirdFormviewerComponentsQuestionBaseDescription');
        const descText = desc && desc.textContent ? ` (${desc.textContent.trim()})` : '';
        return (titleEl.textContent.trim() + descText).substring(0, 500);
      }
    }

    // LinkedIn form labels
    const linkedInLabel = curr.querySelector(
      '.fb-dash-form-element__label, .artdeco-text-input--label, .t-14.t-bold, ' +
      '.jobs-easy-apply-form-section__group-title'
    );
    if (linkedInLabel && linkedInLabel.textContent) {
      return linkedInLabel.textContent.trim().substring(0, 500);
    }

    // Generic question/label/heading patterns
    const genericSelectors = [
      '[role="heading"]',
      'h1', 'h2', 'h3', 'h4',
      '.question-title',
      '.form-label',
      '.field-label',
      '.label',
      '.form-group > label',
      '.form__label',
      '.input-label',
      'legend',
      '.MuiFormLabel-root',     // Material UI
      '.MuiInputLabel-root',    // Material UI v5
      '.ant-form-item-label',   // Ant Design
      '.chakra-form__label',    // Chakra UI
      '.el-form-item__label',   // Element UI
    ];

    const questionText = curr.querySelector(genericSelectors.join(', '));
    if (questionText && questionText.textContent) {
      return questionText.textContent.trim().substring(0, 500);
    }

    // Check for bold text or strong elements that might serve as labels
    const boldText = curr.querySelector(
      ':scope > strong, :scope > b, :scope > .bold, :scope > .font-bold, :scope > .fw-bold'
    );
    if (boldText && boldText.textContent && boldText.textContent.trim().length < 200) {
      return boldText.textContent.trim();
    }

    // Check for any direct text content in the parent that looks like a label
    if (curr !== element) {
      const directText = getDirectTextContent(curr);
      if (directText && directText.length > 2 && directText.length < 200) {
        return directText;
      }
    }

    curr = curr.parentElement;
  }

  return '';
}

/**
 * Get the direct text content of an element (excluding child element text).
 */
function getDirectTextContent(element: HTMLElement): string {
  const parts: string[] = [];
  for (const node of Array.from(element.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      const t = (node.textContent || '').trim();
      if (t) parts.push(t);
    }
  }
  return parts.join(' ').trim();
}

/**
 * Extract text from parent and sibling elements to provide
 * additional context for heuristic matching.
 * Walks up multiple parent levels for comprehensive context.
 */
function extractSurroundingText(element: HTMLElement): string {
  const parts: string[] = [];

  // Walk up multiple parent levels to gather context (3 levels)
  let current: HTMLElement | null = element;
  for (let depth = 0; depth < 3; depth++) {
    const parent = current?.parentElement;
    if (!parent) break;

    // Parent's direct text (not from child elements)
    for (const node of Array.from(parent.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) {
        const t = (node.textContent || '').trim();
        if (t && t.length < 200) parts.push(t);
      }
    }

    current = parent;
  }

  // Previous sibling text (look back up to 3 siblings)
  let prevSibling = element.previousElementSibling;
  let siblingCount = 0;
  while (prevSibling && siblingCount < 3) {
    if (!['INPUT', 'SELECT', 'TEXTAREA'].includes(prevSibling.tagName)) {
      const t = (prevSibling.textContent || '').trim();
      if (t && t.length < 200) {
        parts.push(t);
        break; // Take the closest relevant sibling
      }
    }
    prevSibling = prevSibling.previousElementSibling;
    siblingCount++;
  }

  // Next sibling text (sometimes labels come after)
  const next = element.nextElementSibling;
  if (next && !['INPUT', 'SELECT', 'TEXTAREA'].includes(next.tagName)) {
    const t = (next.textContent || '').trim();
    if (t && t.length < 200) parts.push(t);
  }

  // Check for data attributes that might contain label info
  const dataLabel = element.getAttribute('data-label') ||
                    element.getAttribute('data-field-label') ||
                    element.getAttribute('data-question');
  if (dataLabel) parts.push(dataLabel.trim());

  return parts.join(' ').substring(0, 500);
}

// ────────────────────────────────────────────────────────────────────
// 5. Unique CSS Selector Builder
// ────────────────────────────────────────────────────────────────────

/**
 * Builds a CSS selector that uniquely identifies the given element within
 * the current document.
 *
 * Priority: id → name attribute → path-based selector.
 */
export function buildUniqueSelector(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLElement
): string {
  // 1. ID-based selector
  if (element.id) {
    const selector = `#${CSS.escape(element.id)}`;
    if (isUnique(selector)) return selector;
  }

  // 2. Name-based selector
  const name = element.getAttribute('name');
  if (name) {
    const tag = element.tagName.toLowerCase();
    const selector = `${tag}[name="${CSS.escape(name)}"]`;
    if (isUnique(selector)) return selector;
  }

  // 3. Path-based selector – walk up until we hit an element with an id
  const pathParts: string[] = [];
  let current: Element | null = element;

  while (current && current !== document.documentElement) {
    let part = current.tagName.toLowerCase();

    if (current.id) {
      part = `#${CSS.escape(current.id)}`;
      pathParts.unshift(part);
      break;
    }

    // Add nth-of-type for disambiguation
    const parent = current.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter(
        c => c.tagName === current!.tagName
      );
      if (siblings.length > 1) {
        const index = siblings.indexOf(current) + 1;
        part += `:nth-of-type(${index})`;
      }
    }

    pathParts.unshift(part);
    current = current.parentElement;
  }

  return pathParts.join(' > ');
}

function isUnique(selector: string): boolean {
  try {
    return document.querySelectorAll(selector).length === 1;
  } catch {
    return false;
  }
}

// ────────────────────────────────────────────────────────────────────
// 6. Confidence Calculation
// ────────────────────────────────────────────────────────────────────

/**
 * Attribute weights used when calculating confidence.
 * Higher-signal attributes receive higher weight.
 */
const ATTRIBUTE_WEIGHTS: Record<keyof Omit<FieldInfo, 'type'>, number> = {
  id: 0.95,
  name: 0.92,
  labelText: 0.80,
  placeholder: 0.75,
  ariaLabel: 0.70,
  surroundingText: 0.55,
};

/**
 * Given extracted field info and a profile key (e.g. "email"), calculate
 * a confidence score (0.0 – 1.0) by comparing each attribute against
 * the corresponding FIELD_KEYWORDS entries.
 *
 * Returns the highest confidence found across all attributes.
 */
export function calculateConfidence(fieldInfo: FieldInfo, profileKey: string): number {
  const keywords = FIELD_KEYWORDS[profileKey];
  if (!keywords || keywords.length === 0) return 0;

  let maxConfidence = 0;

  const attributes: (keyof Omit<FieldInfo, 'type'>)[] = [
    'id', 'name', 'labelText', 'placeholder', 'ariaLabel', 'surroundingText',
  ];

  for (const attr of attributes) {
    const value = fieldInfo[attr];
    if (!value) continue;

    const weight = ATTRIBUTE_WEIGHTS[attr];
    const lowerValue = value.toLowerCase();

    // --- Exact match against any keyword ---
    for (const keyword of keywords) {
      const lowerKw = keyword.toLowerCase();

      // Exact equality
      if (lowerValue === lowerKw) {
        const score = weight;
        maxConfidence = Math.max(maxConfidence, score);
        continue;
      }

      // Exact containment (keyword appears in the attribute value)
      if (lowerValue.includes(lowerKw)) {
        const score = weight * 0.92;
        maxConfidence = Math.max(maxConfidence, score);
        continue;
      }

      // Attribute value appears in the keyword
      if (lowerKw.includes(lowerValue) && lowerValue.length >= 3) {
        const score = weight * 0.85;
        maxConfidence = Math.max(maxConfidence, score);
        continue;
      }
    }

    // --- Token overlap ---
    const overlap = tokenOverlap(lowerValue, keywords);
    if (overlap > 0) {
      const score = weight * overlap * 0.88;
      maxConfidence = Math.max(maxConfidence, score);
    }

    // --- Fuzzy matching via Levenshtein ---
    for (const keyword of keywords) {
      const lowerKw = keyword.toLowerCase();
      const sim = normalizedSimilarity(lowerValue, lowerKw);
      if (sim >= 0.75) {
        const score = weight * sim * 0.85;
        maxConfidence = Math.max(maxConfidence, score);
      }
    }
  }

  return Math.min(maxConfidence, 1.0);
}

// ────────────────────────────────────────────────────────────────────
// 7. Find Best Match
// ────────────────────────────────────────────────────────────────────

export interface BestMatchResult {
  profileKey: string;
  confidence: number;
  source: MatchSource;
}

/**
 * Given an element and all profile field keys, find the best matching
 * profile key using the heuristics engine.
 *
 * Returns the match with the highest confidence, or null if nothing
 * scored above a minimum threshold (0.3).
 */
export function findBestMatch(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLElement,
  profileFields: Record<string, string>
): BestMatchResult | null {
  const fieldInfo = extractFieldInfo(element);
  let best: BestMatchResult | null = null;

  for (const profileKey of Object.keys(profileFields)) {
    const confidence = calculateConfidence(fieldInfo, profileKey);

    if (confidence > (best?.confidence ?? 0)) {
      best = { profileKey, confidence, source: 'heuristic' };
    }
  }

  // Minimum viable confidence to report a match
  if (best && best.confidence < 0.3) {
    return null;
  }

  return best;
}
