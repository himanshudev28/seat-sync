import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MyTickets from "../MyTickets";

const auth = vi.hoisted(() => ({ user: { id: "u1" } }));
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }));

const booking = (id: string, status: string, date: string, title: string) => ({
  _id: id, status, total_price: 500, created_at: "2026-12-01T00:00:00Z",
  event: { _id: `e-${id}`, title, date, location: "Hall" },
  booking_seats: [{ seat: { row: "A", number: 1 } }],
});
const FUTURE = "2030-05-10T14:00:00Z";
const PAST = "2020-05-10T14:00:00Z";

let rows: unknown[] = [];
const fetchMock = vi.fn(async (url: string) =>
  new Response(JSON.stringify(url.startsWith("/api/bookings?") ? rows : { message: "ok" }), { status: 200 }));
beforeEach(() => {
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const open = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter><MyTickets /></MemoryRouter>
    </QueryClientProvider>,
  );
const section = (name: RegExp) => screen.getByRole("heading", { name }).closest("div")!.parentElement!;

describe("MyTickets: existing behaviour", () => {
  it("puts future confirmed bookings under Upcoming and the rest under Past", async () => {
    rows = [
      booking("1", "confirmed", FUTURE, "Next show"),
      booking("2", "confirmed", PAST, "Old show"),
      booking("3", "cancelled", FUTURE, "Dropped show"),
    ];
    open();
    await screen.findByRole("heading", { name: /upcoming · 1/i });
    expect(within(section(/upcoming/i)).getByRole("link", { name: /open ticket: next show/i })).toHaveAttribute("href", "/tickets/1");
    const past = within(section(/past · 2/i));
    expect(past.getByRole("link", { name: /old show/i })).toBeInTheDocument();
    expect(past.getByRole("link", { name: /dropped show/i })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /cancel booking for/i })).toHaveLength(1);
    expect(screen.getByText(/3 bookings/)).toBeInTheDocument();
  });

  it("cancels only after the confirmation, with the booking id", async () => {
    rows = [booking("1", "confirmed", FUTURE, "Next show")];
    open();
    fireEvent.click(await screen.findByRole("button", { name: /cancel booking for next show/i }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/bookings/cancel", expect.objectContaining({
      method: "POST", body: JSON.stringify({ bookingId: "1" }),
    })));
  });

  it("offers a retry when loading fails, and an invitation when there is nothing", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    rows = [];
    open();
    fireEvent.click(await screen.findByRole("button", { name: /retry/i }));
    expect(await screen.findByText("No tickets yet")).toBeInTheDocument();
  });

  it("lists a future pending booking under Upcoming, labelled, and not as an entry ticket", async () => {
    rows = [booking("9", "pending", FUTURE, "Waiting show")];
    open();
    await screen.findByRole("heading", { name: /upcoming · 1/i });
    const upcoming = within(section(/upcoming/i));
    expect(upcoming.getByText("Pending")).toBeInTheDocument();
    expect(upcoming.getByText(/can't be used for entry/i)).toBeInTheDocument();
    expect(upcoming.getByText(/2030/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /open ticket/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/view ticket|add to calendar/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /past/i })).not.toBeInTheDocument();
  });
});
