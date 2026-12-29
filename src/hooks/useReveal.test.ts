import { afterEach, describe, expect, it, vi } from "vitest";
import { revealRef } from "./useReveal";

let notify: (els: Element[]) => void = () => {};
class Observer {
  constructor(cb: IntersectionObserverCallback) {
    notify = (els) => cb(els.map((target) => ({ target, isIntersecting: true }) as IntersectionObserverEntry), this as never);
  }
  observe() {}
  unobserve() {}
}

const element = (top: number) => {
  const el = document.body.appendChild(document.createElement("div"));
  el.getBoundingClientRect = () => ({ top }) as DOMRect;
  return el;
};
const browser = (supportsTimelines: boolean, motion = true) => {
  vi.stubGlobal("IntersectionObserver", Observer);
  vi.stubGlobal("CSS", { supports: () => supportsTimelines });
  vi.stubGlobal("matchMedia", () => ({ matches: motion }));
};

afterEach(() => vi.unstubAllGlobals());

describe("revealRef fallback", () => {
  it("leaves content alone when CSS can animate it, or motion is reduced", () => {
    for (const [css, motion] of [[true, true], [false, false]]) {
      browser(css, motion);
      const el = element(5000);
      revealRef(el);
      expect(el.dataset.reveal).toBeUndefined();
    }
  });

  it("hides only what is below the screen, and shows it when seen or printed", () => {
    browser(false);
    const visible = element(10);
    const below = element(5000);
    const further = element(9000);
    [visible, below, further].forEach(revealRef);
    expect(visible.dataset.reveal).toBeUndefined();
    expect(below.dataset.reveal).toBe("wait");
    notify([below]);
    expect(below.dataset.reveal).toBe("in");
    window.dispatchEvent(new Event("beforeprint"));
    expect(further.dataset.reveal).toBe("in");
  });
});
