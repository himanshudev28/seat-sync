import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import TicketGenerator from "./TicketGenerator";

const ID = "0123456789abcdef01234567";
const auth = vi.hoisted(() => ({ user: { id: "u1", email: "asha@example.com" }, profile: { first_name: "Asha", last_name: "Rao" } }));
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => auth }));
vi.mock("qrcode", () => ({ default: { toDataURL: () => Promise.resolve("data:image/png;base64,AAAA") } }));

afterEach(() => vi.unstubAllGlobals());

describe("real ticket page", () => {
  it("shows a booking with no demo marks", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          _id: ID,
          status: "confirmed",
          total_price: 500,
          created_at: "2026-12-01T10:00:00Z",
          event: { _id: "e1", title: "Real Night", category: "Concert", date: "2027-03-20T19:30:00+05:30", location: "Hall, Pune" },
          booking_seats: [{ seat: { row: "A", number: 1 } }],
        }),
      })),
    );
    render(
      <MemoryRouter initialEntries={[`/tickets/${ID}?new=1`]}>
        <Routes>
          <Route path="/tickets/:id" element={<TicketGenerator />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: /you're in/i })).toBeInTheDocument();
    const front = screen.getByRole("region", { name: "Ticket for Real Night" });
    expect(front).toHaveTextContent("Scan at entry");
    expect(front).toHaveTextContent("INVERTIS UNIVERSITY");
    expect(front).toHaveTextContent("Confirmed");
    expect(front).toHaveTextContent("Asha Rao");
    expect(front).toHaveTextContent("Paid");
    expect(document.querySelector(".tk-demo")).toBeNull();
    expect(document.body).not.toHaveTextContent(/demo/i);
    expect(screen.getByRole("link", { name: "My tickets" })).toHaveAttribute("href", "/tickets");
    expect(screen.getByRole("heading", { name: "At the door" })).toBeInTheDocument();
  });
});
