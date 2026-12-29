import { useEffect, useSyncExternalStore } from "react";
import type { PageMeta } from "../../shared/seo";

export type { PageMeta, SeoEvent } from "../../shared/seo";
export { eventMeta, routeMeta } from "../../shared/seo";

// Metadata set by the current page; null when the page sets none (the route default applies).
let pageMeta: PageMeta | null = null;
const listeners = new Set<() => void>();
function set(next: PageMeta | null) {
  pageMeta = next;
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/**
 * Sets the head (title, description, canonical, robots, Open Graph, JSON-LD) for the current page,
 * e.g. `usePageMeta(event ? eventMeta(event) : null)`. null keeps the route default. While set, it
 * wins over usePageTitle. The route default comes back when the page unmounts.
 */
export function usePageMeta(meta: PageMeta | null | undefined): void {
  const key = meta ? JSON.stringify(meta) : "";
  useEffect(() => {
    if (!key) return;
    set(JSON.parse(key) as PageMeta);
    return () => set(null);
  }, [key]);
}

/** The metadata the current page set, for DocumentTitle. */
export function useCurrentPageMeta(): PageMeta | null {
  return useSyncExternalStore(subscribe, () => pageMeta);
}
