import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Profile from "../Profile";

const auth = vi.hoisted(() => ({ user: { id: "u1" }, signOut: vi.fn(), refresh: vi.fn() }));
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }));

const me = { user: { id: "u1", first_name: "Asha", last_name: "Rao", email: "asha@example.com" } };
const booking = (id: string, status: string, title: string) => ({
  _id: id, status, total_price: 500, created_at: "2026-12-01T00:00:00Z",
  event: { _id: `e-${id}`, title, date: "2030-05-10T14:00:00Z", location: "Hall" },
  booking_seats: [{ seat: { row: "A", number: 1 } }],
});

let rows: unknown[] = [];
const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
  const body = url === "/api/auth/me" ? me : url.startsWith("/api/bookings") ? rows : { message: "ok" };
  return new Response(JSON.stringify(body), { status: 200 });
});
beforeEach(() => {
  rows = [booking("1", "confirmed", "Kept show"), booking("2", "cancelled", "Dropped show")];
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const open = async () => {
  render(<MemoryRouter><Profile /></MemoryRouter>);
  await screen.findByRole("heading", { name: "Asha Rao" });
};
const tab = (name: string) => fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });
const sent = (url: string) => fetchMock.mock.calls.filter((c) => c[0] === url).map((c) => JSON.parse(String(c[1]?.body)));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("Profile: existing behaviour", () => {
  it("shows the account and saves only name and avatar", async () => {
    await open();
    expect(screen.getByLabelText("Email")).toHaveValue("asha@example.com");
    type("First Name", "Anu");
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(sent("/api/auth/update-profile")).toEqual([{ first_name: "Anu", last_name: "Rao", avatar_url: "" }]));
  });

  it("changes the password with the same request, and not when the two differ", async () => {
    await open();
    tab("Security");
    type("Current Password", "old-password-1");
    type("New Password", "new-password-123");
    type("Confirm New Password", "different-12345");
    expect(screen.getByRole("button", { name: "Change Password" })).toBeDisabled();
    type("Confirm New Password", "new-password-123");
    fireEvent.click(screen.getByRole("button", { name: "Change Password" }));
    await waitFor(() => expect(sent("/api/auth/change-password"))
      .toEqual([{ currentPassword: "old-password-1", newPassword: "new-password-123" }]));
  });

  it("filters the booking history by status", async () => {
    await open();
    tab("Bookings");
    expect(await screen.findByText("Kept show")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelled (1)" }));
    expect(screen.queryByText("Kept show")).not.toBeInTheDocument();
    expect(screen.getByText("Dropped show")).toBeInTheDocument();
  });

  it("asks for the server's 10-character minimum before sending anything", async () => {
    await open();
    tab("Security");
    expect(screen.getByLabelText("New Password")).toHaveAttribute("placeholder", "At least 10 characters");
    type("Current Password", "old-password-1");
    type("New Password", "eight-ch");
    type("Confirm New Password", "eight-ch");
    fireEvent.click(screen.getByRole("button", { name: "Change Password" }));
    expect(sent("/api/auth/change-password")).toEqual([]);
  });

  it("has a pending filter and says so when a filter matches nothing", async () => {
    rows = [booking("3", "pending", "Waiting show")];
    await open();
    tab("Bookings");
    fireEvent.click(await screen.findByRole("button", { name: "Pending (1)" }));
    expect(screen.getByText("Waiting show")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refunded (0)" }));
    expect(screen.getByText("No refunded bookings.")).toBeInTheDocument();
  });

  it("shows a retry instead of a blank form or an empty history when loading fails", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    render(<MemoryRouter><Profile /></MemoryRouter>);
    expect(await screen.findByText("Couldn't load your profile")).toBeInTheDocument();
    expect(screen.queryByLabelText("First Name")).not.toBeInTheDocument();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(me), { status: 200 }));
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("heading", { name: "Asha Rao" });
    tab("Bookings");
    expect(await screen.findByText("Couldn't load your bookings")).toBeInTheDocument();
    expect(screen.queryByText("No bookings found")).not.toBeInTheDocument();
  });
});
