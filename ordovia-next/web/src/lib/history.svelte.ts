// Undo and redo for an editor. Give it a way to read the state as text and a way to put a state back.
// Many small changes in a row (typing a label) count as one step; adding or removing something is always its own step.
export function useHistory(read: () => string, restore: (s: string) => void) {
  let past: string[] = [], future: string[] = [], current = read(), lastAt = 0, applying = false;
  let can = $state({ undo: false, redo: false });
  const sync = () => { can = { undo: past.length > 0, redo: future.length > 0 }; };
  $effect(() => {
    const s = read();
    if (applying) { applying = false; current = s; return; }
    if (s === current) return;
    const at = Date.now();
    if (at - lastAt > 700 || Math.abs(s.length - current.length) > 8) { past.push(current); if (past.length > 100) past.shift(); }
    lastAt = at; future = []; current = s; sync();
  });
  return {
    get can() { return can; },
    /** Forget all steps, e.g. after loading a different document. */
    reset() { past = []; future = []; current = read(); lastAt = 0; sync(); },
    undo() { const s = past.pop(); if (s === undefined) return; future.push(current); applying = true; lastAt = 0; restore(s); sync(); },
    redo() { const s = future.pop(); if (s === undefined) return; past.push(current); applying = true; lastAt = 0; restore(s); sync(); },
  };
}
/** True when the key press is meant for a text box (so a shortcut such as Delete must leave it alone). */
export const typing = (e: Event) => { const t = e.target as HTMLElement | null; return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)); };
