import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminBookings from "../AdminBookings";

vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ user: { id: "a" }, profile: null, isLoading: false }) }));

const row = (over: Record<string, unknown> = {}) => ({
  id: "b1", status: "confirmed", total_price: 500, checked_in: false, checked_in_at: null, booking_note: null,
  created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z", seat_count: 1,
  seats: [{ seat_id: "s1", row: "A", number: 1, label: "A1", seat_type: "standard", price: 500, status: "booked" }],
  event: { id: "e1", title: "Next show", date: "2030-05-10T14:00:00Z", location: "Hall", price: 500, category: "Concert", image_url: null, is_free: false },
  user: { id: "u1", name: "Asha Rao", email: "asha@example.com", phone: null, student_id: null, avatar_url: null },
  ...over,
});

let rows = [row()];
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn(async (_url: string, init?: RequestInit): Promise<Response> => {
  if (init?.method === "PATCH") return reply({ success: true, booking: { status: "confirmed", checked_in: true, checked_in_at: null } });
  if (init?.method === "DELETE") return reply({ success: true });
  return reply({ data: rows, pagination: { total: rows.length, page: 1, limit: 20, totalPages: 1 } });
});
beforeEach(() => {
  rows = [row()];
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const open = async () => {
  render(<MemoryRouter><AdminBookings /></MemoryRouter>);
  await screen.findByText("Next show");
};
const sent = (method: string) => fetchMock.mock.calls.filter((c) => c[1]?.method === method).map((c) => JSON.parse(String(c[1]?.body)));
const details = () => {
  fireEvent.click(screen.getByRole("button", { name: "View booking details" }));
  return within(screen.getByRole("dialog"));
};

describe("AdminBookings", () => {
  it("toggles check-in with the same request as before", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: /not checked in: asha rao/i }));
    await waitFor(() => expect(sent("PATCH")).toEqual([{ id: "b1", checked_in: true }]));
  });

  it.each([["Pending", "pending"], ["Checked-in", "checked-in"]])("sends %s straight away", async (label, status) => {
    await open();
    fireEvent.click(details().getByRole("button", { name: label }));
    await waitFor(() => expect(sent("PATCH")).toEqual([{ id: "b1", status }]));
  });

  it("can still re-stamp a booking that is already checked in", async () => {
    rows = [row({ checked_in: true })];
    await open();
    expect(details().getByRole("button", { name: "Checked-in" })).toBeEnabled();
  });

  it.each([["Cancelled", "cancelled", "Cancel booking"], ["Refunded", "refunded", "Mark refunded"]])(
    "asks before sending %s", async (label, status, confirm) => {
      await open();
      fireEvent.click(details().getByRole("button", { name: label }));
      const ask = within(await screen.findByRole("alertdialog"));
      expect(sent("PATCH")).toEqual([]);
      fireEvent.click(ask.getByRole("button", { name: confirm }));
      await waitFor(() => expect(sent("PATCH")).toEqual([{ id: "b1", status }]));
    });

  it("offers only what the server would accept for a cancelled booking", async () => {
    rows = [row({ status: "cancelled", seats: [], seat_count: 0 })];
    await open();
    const d = details();
    for (const name of ["Confirmed", "Pending", "Cancelled", "Checked-in"]) expect(d.getByRole("button", { name })).toBeDisabled();
    fireEvent.click(d.getByRole("button", { name: "Refunded" }));
    await waitFor(() => expect(sent("PATCH")).toEqual([{ id: "b1", status: "refunded" }]));
  });

  it("keeps the delete dialog open with the reason when deleting fails", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Delete booking" }));
    fetchMock.mockResolvedValueOnce(reply({ error: "Database is busy" }, 500));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await within(screen.getByRole("alertdialog")).findByText("Database is busy")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(sent("DELETE")).toEqual([{ id: "b1" }, { id: "b1" }]);
  });

  it("says the load failed, not that there are no bookings, and retries", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<html>502</html>", { status: 502 }));
    render(<MemoryRouter><AdminBookings /></MemoryRouter>);
    expect(await screen.findByText("Couldn't load bookings")).toBeInTheDocument();
    expect(screen.queryByText("No bookings found")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Next show")).toBeInTheDocument();
  });
});
