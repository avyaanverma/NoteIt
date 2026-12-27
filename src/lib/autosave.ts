export type Draft = { title: string; html: string; plain: string };

// A session owns one immutable ID. Writes are synchronous so an older write
// cannot finish after a newer one. A failed write keeps the latest draft dirty.
export function autosave(
  initial: Draft,
  write: (draft: Draft) => void,
  failed: (error: unknown) => void,
) {
  let draft = initial;
  let dirty = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retries = 0;
  let since = 0;
  function flush() {
    clearTimeout(timer);
    if (!dirty) return true;
    try {
      write(draft);
      dirty = false;
      since = 0;
      retries = 0;
      return true;
    } catch (error) {
      if (retries++ < 3) timer = setTimeout(flush, 1000 * retries);
      if (retries === 1) failed(error);
      return false;
    }
  }
  return {
    current: () => draft,
    update(change: Partial<Draft>) {
      if (Object.entries(change).every(([key, value]) => draft[key as keyof Draft] === value)) return;
      draft = { ...draft, ...change };
      if (!dirty) since = Date.now();
      dirty = true;
      clearTimeout(timer);
      timer = setTimeout(flush, Math.max(0, Math.min(350, 2000 - (Date.now() - since))));
    },
    flush,
    dispose() {
      flush();
      clearTimeout(timer);
    },
  };
}
