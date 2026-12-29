/**
 * Characterisation of what the admin page asks the server to do: every write (method, URL, body)
 * and the reads that follow it, in order. Recorded from the page before it was split into
 * components/admin; the snapshot must only change for a deliberate behaviour change.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/providers/AuthProvider", () => {
  const auth = { user: { id: "u1", email: "admin@example.com" }, profile: { is_admin: true }, isLoading: false };
  return { useAuth: () => auth };
});

import Admin from "../Admin";

const base = { description: "d", location: "Pune", is_published: true, is_bookings_open: true, is_free: false, category: "" };
const events = [
  { ...base, id: "e1", _id: "e1", title: "Empty Night", date: "2027-02-12T13:30:00.000Z", price: 200, total_seats: 0, sold_seats: 0 },
  { ...base, id: "e2", _id: "e2", title: "Full Night", date: "2027-03-12T13:30:00.000Z", price: 300, total_seats: 3, sold_seats: 1, seat_rows: 3, seat_columns: 5, banned_users: ["u2"] },
];
const seats = [
  { _id: "s1", row: "A", number: 1, status: "booked", seat_type: "wheelchair" },
  { _id: "s2", row: "A", number: 2, status: "available", seat_type: "standard" },
];
const booking = { id: "aaaaaaaabbbbbbbbcccccccc", status: "confirmed", total_price: 300, checked_in: false, created_at: "2027-01-01T10:00:00.000Z", events: { title: "Full Night" }, profiles: { email: "guest@example.com" } };
const person = { id: "u2", email: "guest@example.com", created_at: "2027-01-01T10:00:00.000Z", is_admin: false };

let log: string[] = [];
const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } }));

beforeEach(() => {
  log = [];
  localStorage.clear();
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  HTMLAnchorElement.prototype.click = vi.fn();
  vi.stubGlobal("fetch", (input: RequestInfo, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    // The range analytics and per-event analytics are new views; everything else is the old page's traffic.
    if (!url.includes("/api/admin/stats?") && !url.includes("/api/admin/analytics")) log.push(`${method} ${url}${init?.body ? ` ${init.body}` : ""}`);
    if (method === "DELETE") return json({});
    if (url.startsWith("/api/events") && method === "GET") return json(events);
    if (url.startsWith("/api/seats?")) return json(seats);
    if (url.startsWith("/api/bookings/admin")) return json({ data: [booking], pagination: { page: 1, totalPages: 1 } });
    if (url.startsWith("/api/auth/users")) return json({ data: [person], pagination: { page: 1, totalPages: 1 } });
    if (url.startsWith("/api/admin/stats")) return Promise.resolve(new Response("{}", { status: 500 }));
    if (url.startsWith("/api/seats/generate")) return json({ count: 240, rows: 15, columns: 16, cancelledBookings: 0 });
    return json({ seats_booked: 1, modified: 1, cancelledBookings: 0, seatsReset: 3, id: "x" });
  });
});
afterEach(() => vi.unstubAllGlobals());

const settle = () => new Promise((r) => setTimeout(r, 60));
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const dialog = () => screen.findByRole("dialog");
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function open(tab: RegExp) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <Admin />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const t = await screen.findByRole("tab", { name: tab });
  t.focus();
  await waitFor(() => expect(t).toHaveAttribute("data-state", "active"));
  await settle();
  log = [];
}
const record = async () => {
  await settle();
  const out = log;
  log = [];
  return out;
};
async function menu(event: string, item: RegExp) {
  fireEvent.keyDown(screen.getByRole("button", { name: `More actions for ${event}` }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}
const confirm = async (name: string) => fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name }));

describe("admin requests", () => {
  it("first load", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <Admin />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await settle();
    expect([...new Set(log)].sort()).toMatchSnapshot();
  });

  it("create event", async () => {
    await open(/^Events/);
    click("New event");
    await dialog();
    type("Event Title", "New Show");
    type("Description", "About it");
    type("Date", "2027-05-01");
    type("Location", "Delhi");
    type("Category", "Comedy");
    type(/^Price/, "150");
    click("Save event");
    expect(await record()).toMatchSnapshot();
  });

  it("edit event", async () => {
    await open(/^Events/);
    click("Edit Full Night");
    await dialog();
    type("Event Title", "Fuller Night");
    type("Category", "Music");
    click("Save event");
    expect(await record()).toMatchSnapshot();
  });

  it("delete, duplicate, reset and close bookings", async () => {
    await open(/^Events/);
    await menu("Full Night", /Delete event/);
    await confirm("Delete event");
    expect(await record()).toMatchSnapshot("delete");
    await menu("Full Night", /Duplicate/);
    const dup = await record();
    expect(dup.map((l) => l.replace(/"date":"[^"]+"/, '"date":"<in a week>"'))).toMatchSnapshot("duplicate");
    await menu("Full Night", /Free all seats/);
    await confirm("Reset seats");
    expect(await record()).toMatchSnapshot("reset");
    await menu("Full Night", /Close bookings/);
    expect(await record()).toMatchSnapshot("close bookings");
    await menu("Full Night", /Export bookings CSV/);
    expect(await record()).toMatchSnapshot("export bookings");
  });

  it("generates seats directly for a new layout and asks before replacing one", async () => {
    await open(/^Events/);
    fireEvent.click(screen.getByRole("button", { name: "Seats for Empty Night" }));
    await dialog();
    click("Generate Seats");
    expect(await record()).toMatchSnapshot("new");
    await menu("Full Night", /Seat layout/);
    await dialog();
    click("Generate Seats");
    expect(await record()).toEqual([]);
    await confirm("Replace layout");
    expect(await record()).toMatchSnapshot("replace");
  });

  it("seat control: mark, reset and book", async () => {
    await open(/^Events/);
    const run = async (action: string) => {
      const d = await dialog();
      fireEvent.mouseDown(await within(d).findByTitle(/^A1 /));
      fireEvent.mouseUp(document);
      fireEvent.change(within(d).getByRole("combobox"), { target: { value: action } });
      click("Execute Action");
      // Resetting cancels bookings, so it asks first (deliberate change).
      if (action === "available") {
        expect(await record()).toEqual([]);
        expect(screen.getByRole("alertdialog")).toHaveTextContent("1 of the selected seats is booked. Its booking loses that seat, and is cancelled if it has no seats left.");
        await confirm("Reset seats");
      }
      return record();
    };
    click("Seats for Full Night");
    await settle();
    log = [];
    expect(await run("blocked")).toMatchSnapshot("block");
    expect(await run("available")).toMatchSnapshot("reset");
    expect(await run("book")).toMatchSnapshot("book");
    expect(await run("standard")).toMatchSnapshot("standard");
  });

  it("homepage switches", async () => {
    await open(/^Home page/);
    fireEvent.click(screen.getAllByRole("switch")[0]);
    expect(await record()).toMatchSnapshot();
  });

  it("booking status, check-in and search", async () => {
    await open(/^Bookings/);
    const panel = screen.getByRole("tabpanel");
    const status = within(panel).getByRole("combobox");
    const cancel = async () => {
      fireEvent.change(status, { target: { value: "cancelled" } });
      await screen.findByRole("alertdialog");
      expect(await record()).toEqual([]);
    };
    // Cancelling asks first (deliberate change); a "no" sends nothing and leaves the old status.
    await cancel();
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(await record()).toEqual([]);
    expect(status).toHaveValue("confirmed");
    await cancel();
    await confirm("Cancel booking");
    expect(await record()).toMatchSnapshot("status");
    fireEvent.click(within(panel).getByRole("button", { name: "Check In" }));
    expect(await record()).toMatchSnapshot("check in");
    fireEvent.change(within(panel).getByRole("textbox"), { target: { value: "zzz" } });
    await new Promise((r) => setTimeout(r, 400));
    expect(await record()).toMatchSnapshot("search");
  });

  it("role, ban, unban, export and refresh users", async () => {
    await open(/^Users/);
    click("Make Admin: guest@example.com");
    expect(await record()).toMatchSnapshot("role");
    click("Ban from Event: guest@example.com");
    const d = await dialog();
    fireEvent.click(within(d).getByRole("button", { name: "Unban" }));
    expect(await record()).toMatchSnapshot("unban");
    fireEvent.change(within(d).getByRole("combobox"), { target: { value: "e1" } });
    fireEvent.click(within(d).getByRole("button", { name: "Ban User" }));
    expect(await record()).toMatchSnapshot("ban");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    click("Export CSV");
    expect(await record()).toMatchSnapshot("export");
    click("Refresh");
    expect(await record()).toMatchSnapshot("refresh");
  });
});

describe("overview and check-in", () => {
  it("keeps the newest bookings while the Bookings tab is on another page, and can undo a check-in on a cancelled booking", async () => {
    const base = globalThis.fetch;
    const none = { bookings: 0, revenue: 0, seats: 0, cancelled: 0, new_users: 0 };
    const report = {
      events: { total: 2, published: 2, drafts: 0 }, users: { total: 1, admins: 0, newThisMonth: 0 },
      bookings: { total: 2, confirmed: 1, cancelled: 1, pending: 0, refunded: 0, revenue: 300 },
      range: { days: 30, from: "2027-01-01", to: "2027-01-30" }, current: none, previous: none,
      bookingTrend: [], revenueByEvent: [], capacity: { sellable: 0, booked: 0, held: 0, pct: 0 }, topEvents: [],
      checkin: { eligible: 0, checked_in: 0, pct: null }, byHour: [], categoryBreakdown: [],
    };
    vi.stubGlobal("fetch", (input: RequestInfo, init?: RequestInit) => {
      if (String(input).startsWith("/api/admin/stats")) return json(report);
      const page = /^\/api\/bookings\/admin\?page=(\d)/.exec(String(input))?.[1];
      if (!page) return base(input, init);
      const row =
        page === "1"
          ? { ...booking, events: { title: "Newest Show" } }
          : { ...booking, id: "older", status: "cancelled", checked_in: true, events: { title: "Older Show" } };
      return json({ data: [row], pagination: { page: Number(page), totalPages: 2 } });
    });
    await open(/^Bookings/);
    click("Next page");
    const panel = screen.getByRole("tabpanel");
    await within(panel).findByText("Older Show");
    expect(within(panel).getByRole("button", { name: "✓ In" })).toBeEnabled();
    screen.getByRole("tab", { name: "Overview" }).focus();
    expect(await screen.findByText("Newest Show")).toBeInTheDocument();
    expect(screen.queryByText("Older Show")).not.toBeInTheDocument();
  });
});
