/** " 2028" for a date outside the current year, "" otherwise. Listings run years ahead. */
export const yearSuffix = (d: Date, now = new Date()): string =>
  Number.isNaN(d.getTime()) || d.getFullYear() === now.getFullYear() ? "" : ` ${d.getFullYear()}`;
