/**
 * Fallback for `.reveal` (index.css) in browsers without CSS scroll-driven animations. Elements are
 * only ever hidden by this script, and only while they are still below the screen, so content stays
 * visible without JavaScript, when printing and after a back/forward-cache restore.
 */
const pending = new Set<Element>();
let observer: IntersectionObserver | null = null;

const show = (el: Element) => {
  el.setAttribute("data-reveal", "in");
  observer?.unobserve(el);
  pending.delete(el);
};
const showAll = () => pending.forEach(show);

const needsFallback = () =>
  typeof window !== "undefined" &&
  typeof IntersectionObserver !== "undefined" &&
  typeof window.CSS?.supports === "function" &&
  !window.CSS.supports("animation-timeline: view()") &&
  window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches;

/** Callback ref: `<div ref={revealRef} className="reveal">`. */
export function revealRef(el: HTMLElement | null): void {
  if (!el || el.dataset.reveal || !needsFallback()) return;
  // Already on screen (or above it): leave it alone, so nothing flashes.
  if (el.getBoundingClientRect().top < window.innerHeight) return;
  if (!observer) {
    observer = new IntersectionObserver((entries) => entries.forEach((e) => e.isIntersecting && show(e.target)));
    window.addEventListener("beforeprint", showAll);
    window.addEventListener("pageshow", (e) => e.persisted && showAll());
  }
  // Drop elements that left the page before they were ever seen.
  pending.forEach((old) => {
    if (!old.isConnected) {
      observer?.unobserve(old);
      pending.delete(old);
    }
  });
  el.setAttribute("data-reveal", "wait");
  pending.add(el);
  observer.observe(el);
}
