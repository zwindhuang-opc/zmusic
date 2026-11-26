/**
 * useKeyboardShortcuts — global keyboard shortcuts for better UX
 *
 * UX rule (RULES.md): user convenience is the first priority — standard
 * editing shortcuts (Ctrl+Z/Y/V/P) and generation shortcuts must always
 * be available.
 *
 * Shortcut map:
 *   Ctrl/Cmd+Enter  → generate (works while typing in fields)
 *   Ctrl+K          → focus the prompt input
 *   Ctrl+P          → toggle recent-inputs picker (replaces browser print)
 *   Ctrl+H          → toggle generation history panel
 *   Ctrl+Z          → recall previous input (outside text fields;
 *                     inside fields the browser's native undo applies)
 *   Ctrl+Y / Ctrl+Shift+Z → recall next input (outside text fields)
 *   Alt+↑ / Alt+↓   → navigate input history (inside text fields)
 *   Escape          → close overlays / panels
 *
 * @module hooks/useKeyboardShortcuts
 * @version 1.0.0
 */
import { useEffect, useRef } from 'react';

/** Check whether the event target is an editable text control. */
function isEditableTarget(e) {
  const t = e.target;
  if (!t) return false;
  const tag = (t.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || t.isContentEditable === true;
}

/**
 * @param {Object} handlers - Shortcut callbacks (latest version always used):
 *   { onGenerate, onFocusPrompt, onToggleRecentInputs,
 *     onToggleHistory, onEscape, onRecallPrev, onRecallNext,
 *     onFieldRecallPrev, onFieldRecallNext }
 */
export function useKeyboardShortcuts(handlers) {
  // Keep a live ref so re-renders never rebind the document listener
  const handlersRef = useRef(handlers);
  useEffect(() => { handlersRef.current = handlers; });

  useEffect(() => {
    const onKeyDown = (e) => {
      const h = handlersRef.current || {};
      const mod = e.ctrlKey || e.metaKey;
      const editable = isEditableTarget(e);

      // --- Ctrl/Cmd+Enter: generate (allowed everywhere) ---
      if (mod && e.key === 'Enter') {
        e.preventDefault();
        h.onGenerate?.();
        return;
      }

      // --- Alt+↑/↓: input-history navigation (inside text fields) ---
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        if (editable) {
          e.preventDefault();
          if (e.key === 'ArrowUp') h.onFieldRecallPrev?.();
          else h.onFieldRecallNext?.();
        }
        return;
      }

      // --- Escape: close overlays ---
      if (e.key === 'Escape') {
        h.onEscape?.();
        return;
      }

      // --- Shortcuts below only fire outside editable fields ---
      if (editable) return;

      if (mod && !e.shiftKey && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        h.onRecallPrev?.();
        return;
      }
      if (mod && ((e.key === 'y' || e.key === 'Y') || (e.shiftKey && (e.key === 'z' || e.key === 'Z')))) {
        e.preventDefault();
        h.onRecallNext?.();
        return;
      }
      if (mod && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        h.onFocusPrompt?.();
        return;
      }
      if (mod && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault(); // intercept browser print
        h.onToggleRecentInputs?.();
        return;
      }
      if (mod && (e.key === 'h' || e.key === 'H')) {
        e.preventDefault();
        h.onToggleHistory?.();
        return;
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
}

export default useKeyboardShortcuts;
