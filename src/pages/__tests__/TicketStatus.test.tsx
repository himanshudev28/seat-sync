import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TicketGenerator from "../TicketGenerator";

const ID = "0123456789abcdef01234567";
const auth = vi.hoisted(() => ({ user: { id: "u1", email: "asha@example.com" }, profile: { first_name: "Asha", last_name: "Rao" } }));
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }));
const toDataURL = vi.hoisted(() => vi.fn(() => Promise.resolve("data:image/png;base64,AAAA")));
vi.mock("qrcode", () => ({ default: { toDataURL } }));
const download = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/components/ticket/downloadTicket", () => ({ downloadTicket: download }));

beforeEach(() => {
  toDataURL.mockClear();
  download.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

const open = (status: string, query = "") => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
    _id: ID, status, total_price: 500, created_at: "2026-12-01T10:00:00Z", ticket_token: "tok",
    event: { _id: "e1", title: "Real Night", category: "Concert", date: "2027-03-20T19:30:00+05:30", location: "Hall, Pune" },
    booking_seats: [{ seat: { row: "A", number: 1 } }],
  }), { status: 200 })));
  render(
    <MemoryRouter initialEntries={[`/tickets/${ID}${query}`]}>
      <Routes><Route path="/tickets/:id" element={<TicketGenerator />} /></Routes>
    </MemoryRouter>,
  );
};

describe("ticket page by status", () => {
  it.each([
    ["confirmed", "Show the QR code at the door. Tilt it, flip it, save it.", true],
    ["cancelled", "This booking was cancelled, so the ticket is void.", false],
    ["refunded", "This booking was cancelled, so the ticket is void.", false],
  ])("%s: QR, copy and downloads", async (status, copy, showsQrButton) => {
    open(status);
    expect(await screen.findByText(copy)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "PNG" })).toBeEnabled());
    expect(toDataURL).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Show QR at the door" }) !== null).toBe(showsQrButton);
    for (const format of ["PNG", "PDF"]) {
      fireEvent.click(screen.getByRole("button", { name: format }));
      await waitFor(() => expect(screen.getByRole("button", { name: format })).toBeEnabled());
    }
    expect(download.mock.calls.map((c) => [(c as unknown[])[1], (c as unknown[])[2]]))
      .toEqual([["data:image/png;base64,AAAA", "png"], ["data:image/png;base64,AAAA", "pdf"]]);
    expect((download.mock.calls[0] as unknown[])[0]).toMatchObject({ status, title: "Real Night", holder: "Asha Rao", total: 500 });
  });

  it.each(["", "?new=1"])("pending%s: waiting for confirmation, with no QR and nothing to download", async (query) => {
    open("pending", query);
    expect(await screen.findByRole("heading", { name: "Waiting for confirmation" })).toBeInTheDocument();
    expect(screen.getByText("Real Night")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /show qr|png|pdf|flip/i })).not.toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
    expect(document.body).not.toHaveTextContent(/ticket is ready|you're in|booking confirmed|show the qr/i);
    expect(toDataURL).not.toHaveBeenCalled();
  });
});
