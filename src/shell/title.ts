import { useEffect, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import { HOME_TITLE, SITE_NAME, SITE_ORIGIN, headTags, routeMeta, routeName } from "../../shared/seo";
import { useCurrentPageMeta } from "./meta";

export { HOME_TITLE, SITE_NAME };

/** `["Coldplay Live", "Seats"]` → "Coldplay Live · Seats · SeatSync"; nothing → the home title. */
export function formatTitle(parts: readonly (string | null | undefined)[]): string {
  const kept = parts.filter((p): p is string => Boolean(p && p.trim()));
  return kept.length ? [...kept, SITE_NAME].join(" · ") : HOME_TITLE;
}

export const routeTitle = routeName;

// Title parts set by the current page; null when the page sets none (the route default applies).
let pageParts: string[] | null = null;
const listeners = new Set<() => void>();
function setPageParts(next: string[] | null) {
  pageParts = next;
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/**
 * Sets the document title for the current page, e.g. `usePageTitle(event?.title)`. Empty parts are
 * skipped, so it's safe to call before data has loaded. Pages that don't call it get their route's
 * default. A page that also calls usePageMeta with a value gets that title instead.
 */
export function usePageTitle(...parts: (string | null | undefined)[]): void {
  const key = parts.filter(Boolean).join("\u0000");
  useEffect(() => {
    setPageParts(key ? key.split("\u0000") : null);
    return () => setPageParts(null);
  }, [key]);
}

const MANAGED =
  'meta[name="description"], meta[name="robots"], link[rel="canonical"], meta[property^="og:"], meta[name^="twitter:"], script[data-seo]';

// True until the client first rewrites the head.
let serverHead = true;

/**
 * The server renders an event's own head (api/seo.ts). Keep it while that event is still loading,
 * instead of flashing the generic one over it.
 */
function keepServerHead(path: string): boolean {
  if (!serverHead || !/^\/events\/[^/]+$/.test(path)) return false;
  const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute("href");
  return canonical !== `${SITE_ORIGIN}/`;
}

/** Keeps `document.title` and the head tags in sync. Rendered once, inside the router. */
export function DocumentTitle(): null {
  const parts = useSyncExternalStore(subscribe, () => pageParts);
  const meta = useCurrentPageMeta();
  const { pathname } = useLocation();

  useEffect(() => {
    if (!meta && keepServerHead(pathname)) {
      if (parts) document.title = formatTitle(parts);
      return;
    }
    serverHead = false;
    const current = meta ?? routeMeta(pathname);
    document.title = meta ? meta.title : parts ? formatTitle(parts) : current.title;
    document.head.querySelectorAll(MANAGED).forEach((el) => el.remove());
    for (const { tag, attrs, text } of headTags(current)) {
      if (tag === "title") continue;
      const el = document.createElement(tag);
      for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
      if (text) el.textContent = text;
      document.head.appendChild(el);
    }
  }, [meta, parts, pathname]);
  return null;
}
