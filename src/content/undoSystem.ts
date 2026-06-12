/**
 * Undo System
 *
 * Captures and restores form state before/after fills.
 * The undo stack is session-scoped (module-level variable) because
 * it is only meaningful for the current page lifecycle.
 */

import { buildUniqueSelector } from '../heuristics/heuristicsEngine';
import type { UndoEntry } from '../types';
import { dispatchEvents } from '../mapping/mappingEngine';

// ────────────────────────────────────────────────────────────────────
// Module-scoped undo stack
// ────────────────────────────────────────────────────────────────────

type FormElement = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** Session-scoped undo stack (LIFO). */
let undoStack: UndoEntry[][] = [];

// ────────────────────────────────────────────────────────────────────
// 1. Capture Form State
// ────────────────────────────────────────────────────────────────────

/**
 * Captures the current value of every element in the provided list
 * before a fill operation takes place.
 */
export function captureFormState(elements: FormElement[]): UndoEntry[] {
  const entries: UndoEntry[] = [];

  for (const element of elements) {
    const selector = buildUniqueSelector(element);
    entries.push({
      selector,
      previousValue: element.value ?? '',
      tagName: element.tagName,
    });
  }

  return entries;
}

// ────────────────────────────────────────────────────────────────────
// 2. Restore Form State
// ────────────────────────────────────────────────────────────────────

/**
 * Restores the form to a previously captured state.
 * For each entry, finds the element by its selector, sets the saved
 * value, and dispatches framework-compatible events.
 */
export function restoreFormState(entries: UndoEntry[]): number {
  let restoredCount = 0;

  for (const entry of entries) {
    try {
      const element = document.querySelector<FormElement>(entry.selector);
      if (!element) {
        console.warn(`[FormFill:Undo] Element not found for selector: ${entry.selector}`);
        continue;
      }

      // Restore value
      if (element instanceof HTMLSelectElement) {
        element.value = entry.previousValue;
      } else {
        // Use native setter for React compatibility
        const proto =
          element instanceof HTMLTextAreaElement
            ? HTMLTextAreaElement.prototype
            : HTMLInputElement.prototype;

        const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
        if (descriptor?.set) {
          descriptor.set.call(element, entry.previousValue);
        } else {
          element.value = entry.previousValue;
        }
      }

      // Dispatch events so frameworks pick up the change
      dispatchEvents(element as FormElement);

      // Remove any highlight styles we may have added
      if ((element as HTMLElement).dataset.formfillHighlighted) {
        const style = element.getAttribute('style') || '';
        element.setAttribute(
          'style',
          style.replace(/box-shadow:\s*0[^;]*;?\s*transition:[^;]*;?/g, '').trim()
        );
        delete (element as HTMLElement).dataset.formfillHighlighted;
      }

      restoredCount++;
    } catch (err) {
      console.warn('[FormFill:Undo] Failed to restore element:', entry.selector, err);
    }
  }

  return restoredCount;
}

// ────────────────────────────────────────────────────────────────────
// 3. Stack Operations
// ────────────────────────────────────────────────────────────────────

/**
 * Push a captured state onto the undo stack.
 */
export function pushUndoState(entries: UndoEntry[]): void {
  undoStack.push(entries);
}

/**
 * Pop the most recent state from the undo stack and restore it.
 * Returns the number of fields restored, or -1 if the stack was empty.
 */
export function popUndoState(): number {
  const entries = undoStack.pop();
  if (!entries || entries.length === 0) return -1;
  return restoreFormState(entries);
}

/**
 * Returns true if there is at least one state in the undo stack.
 */
export function hasUndoState(): boolean {
  return undoStack.length > 0;
}

/**
 * Clears the entire undo stack.
 */
export function clearUndoState(): void {
  undoStack = [];
}
