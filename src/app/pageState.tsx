// Page UI state that survives switching pages: the open group, search text, tabs, the selected widget.
// Kept in one ref map in the shell (pages unmount when hidden; their state does not). UI-only: never saved to disk.
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import type { PageId } from "./nav";

type Store = Map<string, unknown>;
const Ctx = createContext<Store | null>(null);

export function PageStateProvider({ children }: { children: ReactNode }) {
  const store = useRef<Store>(new Map());
  return <Ctx.Provider value={store.current}>{children}</Ctx.Provider>;
}

/** Like useState, but the value is kept per page and key while the window is open. */
export function usePageState<T>(page: PageId, key: string, initial: T): [T, (v: T | ((old: T) => T)) => void] {
  const store = useContext(Ctx);
  const id = `${page}:${key}`;
  const [value, setValue] = useState<T>(() => (store?.has(id) ? (store.get(id) as T) : initial));
  const set = useCallback((v: T | ((old: T) => T)) => {
    setValue((old) => {
      const next = typeof v === "function" ? (v as (o: T) => T)(old) : v;
      store?.set(id, next);
      return next;
    });
  }, [store, id]);
  return [value, set];
}

/** Writes a page's state from outside it (e.g. "Add widget" opens the Gallery with its filters cleared). */
export function usePageStateWriter() {
  const store = useContext(Ctx);
  return useCallback((page: PageId, key: string, value: unknown) => { store?.set(`${page}:${key}`, value); }, [store]);
}
