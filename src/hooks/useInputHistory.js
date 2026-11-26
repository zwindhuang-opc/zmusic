/**
 * useInputHistory — persistent input history for text fields
 *
 * UX rule (RULES.md): every text a user submits MUST be saved as history,
 * even when generation fails or has insufficient credits. Recall is
 * keyboard-driven (Alt+↑/↓, Ctrl+Z/Y) plus a clickable recent list.
 *
 * Storage: localStorage key `zmusic_input_history_<fieldKey>` (max 100 entries).
 *
 * @module hooks/useInputHistory
 * @version 1.0.0
 */
import { useState, useRef, useCallback } from 'react';

const MAX_ENTRIES = 100;

/**
 * @param {string} fieldKey - Stable key per field, e.g. 'music_prompt'
 * @returns {{
 *   entries: Array<{text: string, at: string}>,
 *   save: (text: string) => void,
 *   recallPrev: (currentText?: string) => string|null,
 *   recallNext: () => string|null,
 *   resetNav: () => void,
 *   clear: () => void,
 * }}
 */
export function useInputHistory(fieldKey) {
  const storageKey = `zmusic_input_history_${fieldKey}`;
  const [entries, setEntries] = useState(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  // Navigation pointer: -1 = live draft (not browsing history)
  const navIndexRef = useRef(-1);
  const draftRef = useRef('');

  const persist = useCallback((list) => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(list.slice(0, MAX_ENTRIES)));
    } catch { /* storage full — keep in-memory list */ }
  }, [storageKey]);

  /**
   * Save a submitted text. Consecutive duplicates are collapsed.
   * Called at SUBMIT time so entries survive failed generations.
   */
  const save = useCallback((text) => {
    const trimmed = (text || '').trim();
    if (!trimmed) return;
    setEntries(prev => {
      if (prev[0]?.text === trimmed) return prev; // duplicate of latest
      const next = [{ text: trimmed, at: new Date().toISOString() }, ...prev].slice(0, MAX_ENTRIES);
      persist(next);
      return next;
    });
    navIndexRef.current = -1;
    draftRef.current = '';
  }, [persist]);

  /**
   * Recall the previous (older) entry. On the first call the current field
   * text is remembered as the live draft so recallNext can restore it.
   * @param {string} [currentText] - Current field value (the live draft)
   * @returns {string|null} Entry text, or null when none/oldest reached
   */
  const recallPrev = useCallback((currentText) => {
    if (entries.length === 0) return null;
    if (navIndexRef.current === -1) {
      draftRef.current = typeof currentText === 'string' ? currentText : '';
      navIndexRef.current = 0;
      return entries[0]?.text ?? null;
    }
    if (navIndexRef.current + 1 >= entries.length) return null; // oldest reached
    navIndexRef.current += 1;
    return entries[navIndexRef.current]?.text ?? null;
  }, [entries]);

  /**
   * Recall the next (newer) entry. Returns entry text, the saved draft,
   * or null when already at the newest position.
   */
  const recallNext = useCallback(() => {
    if (entries.length === 0 || navIndexRef.current === -1) return null;
    if (navIndexRef.current === 0) {
      navIndexRef.current = -1;
      return draftRef.current || null;
    }
    navIndexRef.current -= 1;
    return entries[navIndexRef.current]?.text ?? null;
  }, [entries]);

  /** Reset navigation to live-draft mode (call on user typing). */
  const resetNav = useCallback(() => {
    navIndexRef.current = -1;
  }, []);

  /** Clear all saved entries for this field. */
  const clear = useCallback(() => {
    setEntries([]);
    navIndexRef.current = -1;
    draftRef.current = '';
    try { localStorage.removeItem(storageKey); } catch { /* ignore */ }
  }, [storageKey]);

  return { entries, save, recallPrev, recallNext, resetNav, clear };
}

export default useInputHistory;
