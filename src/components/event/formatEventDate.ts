/** The long date and time shown on an event's header, in the viewer's time zone. */
export const formatEventDate = (dateString: string) =>
  new Date(dateString).toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Scroll to the seats, then put keyboard focus on the seat map's tab stop so the next key press picks seats. */
export const scrollToSeats = () => {
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  document.getElementById("seat-selection")?.scrollIntoView?.({ behavior: reduce ? "auto" : "smooth", block: "start" });
  window.setTimeout(
    () => document.querySelector<HTMLElement>('[data-seat][tabindex="0"]')?.focus({ preventScroll: true }),
    reduce ? 0 : 450,
  );
};
