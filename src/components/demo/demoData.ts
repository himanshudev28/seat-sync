import type { SeatMapSeat } from "@/components/SeatMap";
import { timeOf, type TicketData } from "@/components/ticket/ticketData";
import { compareRows } from "@/lib/utils";

/** Everything the demo sells is made up. It never leaves the browser. */
export const DEMO_EVENT = {
  title: "The Last Lighthouse of Kutch",
  category: "Movie",
  date: "2027-02-12T19:00:00+05:30",
  location: "Marigold Screens, Ahmedabad",
  imageUrl: "https://images.unsplash.com/photo-1586712762548-9fa10a195532?w=1200&h=675&fit=crop&q=80&auto=format",
  // Same synopsis as the sample listing of this film on /events.
  description:
    "A retired keeper refuses to leave his lighthouse. Then his granddaughter arrives with a storm close behind. A quiet family drama by the sea.",
};

export const SEAT_LIMIT = 6;
export const HOLD_MS = 10 * 60 * 1000;
export const DEFAULT_NAME = "Demo Guest";
const STORAGE_KEY = "ss_demo_v1";

const BOOKED = ["A4", "A5", "B7", "B8", "C2", "D6", "D7", "E10", "E11", "F1", "G3", "H5", "H6"];
const ON_HOLD = ["B3", "E4", "F9", "H10"];
const VIP = ["G6", "G7"];
const WHEELCHAIR = ["A1", "A12"];

export const DEMO_SEATS: SeatMapSeat[] = ["A", "B", "C", "D", "E", "F", "G", "H"].flatMap((row, r) =>
  Array.from({ length: 12 }, (_, i): SeatMapSeat => {
    const label = `${row}${i + 1}`;
    return {
      id: label,
      row,
      number: i + 1,
      // Front rows are the cheapest, as on real events.
      price: r < 3 ? 220 : r < 6 ? 280 : 340,
      status: BOOKED.includes(label) ? "booked" : ON_HOLD.includes(label) ? "reserved" : "available",
      seat_type: VIP.includes(label) ? "vip" : WHEELCHAIR.includes(label) ? "wheelchair" : "standard",
    };
  }),
);

const byId = new Map(DEMO_SEATS.map((s) => [s.id, s]));
const bookable = (id: unknown): id is string => typeof id === "string" && byId.get(id)?.status === "available";

export const seatsOf = (ids: readonly string[]) =>
  ids
    .map((id) => byId.get(id))
    .filter((s): s is SeatMapSeat => !!s)
    .sort((a, b) => compareRows(a.row, b.row) || a.number - b.number);

export const totalOf = (ids: readonly string[]) => seatsOf(ids).reduce((sum, s) => sum + s.price, 0);

export type DemoTicket = { ref: string; seats: string[]; bookedAt: string; name: string };
/** `holds` is seat id → expiry time (ms). */
export type DemoState = { holds: Record<string, number>; ticket: DemoTicket | null };

export const EMPTY_STATE: DemoState = { holds: {}, ticket: null };

export function newRef(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `DEMO-${Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("")}`;
}

function parseTicket(value: unknown): DemoTicket | null {
  if (!value || typeof value !== "object") return null;
  const { ref, seats, bookedAt, name } = value as Record<string, unknown>;
  if (typeof ref !== "string" || !/^DEMO-[A-Z0-9]{6}$/.test(ref)) return null;
  if (!Array.isArray(seats) || seats.length < 1 || seats.length > SEAT_LIMIT) return null;
  if (!seats.every(bookable) || new Set(seats).size !== seats.length) return null;
  if (typeof bookedAt !== "string" || Number.isNaN(Date.parse(bookedAt))) return null;
  return { ref, seats, bookedAt, name: typeof name === "string" ? name.slice(0, 40) : "" };
}

/** What a reload keeps. Anything malformed or expired is dropped. */
export function loadDemo(now = Date.now()): DemoState {
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null");
    if (!raw || typeof raw !== "object") return EMPTY_STATE;
    const holds: Record<string, number> = {};
    if (raw.holds && typeof raw.holds === "object") {
      for (const [id, expires] of Object.entries(raw.holds)) {
        if (Object.keys(holds).length >= SEAT_LIMIT) break;
        if (bookable(id) && typeof expires === "number" && expires > now && expires <= now + HOLD_MS) holds[id] = expires;
      }
    }
    return { holds, ticket: parseTicket(raw.ticket) };
  } catch {
    return EMPTY_STATE; // storage blocked or not JSON
  }
}

export function saveDemo(state: DemoState): void {
  try {
    if (!state.ticket && Object.keys(state.holds).length === 0) sessionStorage.removeItem(STORAGE_KEY);
    else sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage blocked: the demo still works, a reload just starts it again.
  }
}

export function demoTicketData(t: DemoTicket): TicketData {
  return {
    bookingId: t.ref,
    ref: t.ref,
    status: "confirmed",
    checkedIn: false,
    title: DEMO_EVENT.title,
    category: DEMO_EVENT.category,
    date: DEMO_EVENT.date,
    time: timeOf(DEMO_EVENT.date),
    venue: DEMO_EVENT.location,
    imageUrl: DEMO_EVENT.imageUrl,
    isFree: false,
    total: totalOf(t.seats),
    seats: seatsOf(t.seats).map((s) => ({ row: s.row, number: s.number, type: s.seat_type })),
    bookedAt: t.bookedAt,
    holder: t.name.trim() || DEFAULT_NAME,
    studentId: "",
    course: "",
    issuer: "",
    studentIdLabel: "",
    courseLabel: "",
    note: "Sample ticket. Not valid for entry.",
    demo: true,
  };
}
