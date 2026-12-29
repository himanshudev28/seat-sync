/** Shared rules for the admin figures: India calendar days, holds and percentages. */

export const TIMEZONE = 'Asia/Kolkata';
export const DAY_MS = 86_400_000;
const IST_MS = 330 * 60_000; // UTC+05:30, no daylight saving

/** "YYYY-MM-DD" of the India calendar day containing `at`. */
export const istDate = (at: number | Date) => new Date(Number(at) + IST_MS).toISOString().slice(0, 10);

/** The instant at which that India day began. */
export const istMidnight = (at: number | Date) => new Date(Date.parse(`${istDate(at)}T00:00:00Z`) - IST_MS);

/** Seats someone is holding right now; an expired hold stays "reserved" until the next write. */
export const activeHoldExpr = (now: Date) => ({
  $and: [
    { $eq: ['$status', 'reserved'] },
    { $or: [{ $eq: [{ $ifNull: ['$heldUntil', null] }, null] }, { $gt: ['$heldUntil', now] }] },
  ],
});

export const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
