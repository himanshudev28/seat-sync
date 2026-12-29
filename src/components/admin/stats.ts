import { useQuery } from "@tanstack/react-query";
import { api } from "./common";

export const RANGES = [7, 30, 90] as const;
export type Range = (typeof RANGES)[number];

type Period = { bookings: number; revenue: number; seats: number; cancelled: number; new_users: number };
export type DayPoint = { date: string; count: number; revenue?: number };

export type Stats = {
  events: { total: number; published: number; drafts: number };
  users: { total: number; admins: number; newThisMonth: number };
  bookings: { total: number; confirmed: number; cancelled: number; pending: number; refunded: number; revenue: number };
  range: { days: number; from: string; to: string; timezone: string };
  current: Period;
  previous: Period;
  bookingTrend: DayPoint[];
  revenueByEvent: Array<{ event_id: string | null; title: string; revenue: number; seats: number; is_sample: boolean }>;
  capacity: { sellable: number; booked: number; held: number; pct: number };
  topEvents: Array<{ event_id: string; title: string; date: string; sellable: number; booked: number; pct: number; is_sample: boolean }>;
  checkin: { eligible: number; checked_in: number; pct: number | null };
  byHour: number[];
  categoryBreakdown: Array<{ category: string; count: number; revenue: number; seats: number }>;
};

/** Keyed by range and sample switch, so a slow answer for an old choice can't overwrite the new one. */
export function useAdminStats(days: Range, samples: boolean) {
  return useQuery({
    queryKey: ["admin-stats", days, samples],
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const data = await api<Stats>(`/api/admin/stats?days=${days}&samples=${samples ? 1 : 0}`, { signal });
      if (!data.current || !data.previous) throw new Error("Unexpected stats response");
      return data;
    },
  });
}

/** Change against the previous period. Nothing to compare with is said, never shown as infinity. */
export function change(current: number, previous: number): { direction: "up" | "down" | "flat" | "none"; text: string } {
  if (!previous) return { direction: "none", text: "No earlier data" };
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return { direction: "flat", text: "No change" };
  return pct > 0 ? { direction: "up", text: `Up ${pct}%` } : { direction: "down", text: `Down ${-pct}%` };
}

export const plural = (n: number, word: string) => `${n.toLocaleString("en-IN")} ${word}${n === 1 ? "" : "s"}`;

/** "2027-02-12" is already an IST calendar day: format it without shifting. */
export const dayLabel = (iso: string, withYear = false) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: withYear ? "numeric" : undefined, timeZone: "UTC" }).format(
    new Date(`${iso}T00:00:00Z`),
  );

/** Smallest 1/2/4/5 x 10^n at or above max, so the middle tick is a clean number too. */
export function niceMax(max: number): number {
  if (max <= 2) return 2;
  const pow = 10 ** Math.floor(Math.log10(max));
  return ([1, 2, 4, 5, 10].find((m) => m * pow >= max) ?? 10) * pow;
}
