import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/components/ui/toaster";
import { parseTicketUrl } from "@/lib/tickets";
import Demo from "./Demo";

const qrTargets = vi.hoisted(() => [] as string[]);
vi.mock("qrcode", () => ({
  default: {
    toDataURL: (url: string) => {
      qrTargets.push(url);
      return Promise.resolve("data:image/png;base64,AAAA");
    },
  },
}));

const network = vi.fn(() => {
  throw new Error("Demo must not call an API");
});
beforeEach(() => {
  sessionStorage.clear();
  qrTargets.length = 0;
  network.mockClear();
  vi.stubGlobal("fetch", network);
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  expect(network).not.toHaveBeenCalled();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const open = (url = "/demo") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Demo />
      <Toaster />
    </MemoryRouter>,
  );
const seat = (label: string) =>
  screen.getByRole("button", { name: new RegExp(`^Row ${label[0]}, seat ${label.slice(1)}, `) });
const bookButton = () => screen.getByRole("button", { name: /^(Book Now|Processing\.\.\.)$/ });
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const stored = () => JSON.parse(sessionStorage.getItem("ss_demo_v1") ?? "null");

async function bookSeats(...labels: string[]) {
  labels.forEach((l) => fireEvent.click(seat(l)));
  fireEvent.click(bookButton());
  await wait(1200);
  await screen.findByRole("button", { name: "Flip ticket" });
}

describe("demo booking", () => {
  it("selects at once, holds for ten minutes and limits the booking to six seats", async () => {
    open();
    expect(bookButton()).toBeDisabled();
    expect(seat("A4")).toHaveAccessibleName(/booked/);
    expect(seat("B3")).toHaveAccessibleName(/on hold/);
    fireEvent.click(seat("A4"));
    expect(bookButton()).toBeDisabled();

    fireEvent.click(seat("A2"));
    expect(seat("A2")).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
    await wait(400);
    expect(screen.getByRole("timer")).toHaveTextContent(/^9:5\d$/);

    ["A3", "C1", "D1", "G1", "H1"].forEach((l) => fireEvent.click(seat(l)));
    fireEvent.click(seat("H2"));
    expect(seat("H2")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("You can pick up to 6 seats for this event.")).toBeInTheDocument();
  });

  it("books once, shows a stamped ticket, takes a name and resets", async () => {
    open();
    fireEvent.click(seat("A2"));
    fireEvent.click(seat("G6"));
    fireEvent.click(bookButton());
    expect(bookButton()).toHaveTextContent("Processing...");
    fireEvent.click(bookButton());
    await wait(1200);

    const heading = await screen.findByRole("heading", { name: /you're in/i });
    expect(heading).toHaveFocus();
    expect(screen.getByText("Booking confirmed")).toBeInTheDocument();
    const ref = stored().ticket.ref as string;
    expect(ref).toMatch(/^DEMO-[A-Z0-9]{6}$/);
    expect(stored().ticket.seats).toEqual(["A2", "G6"]);
    await wait(0);
    expect(new Set(qrTargets)).toEqual(new Set([`${window.location.origin}/demo?ticket=${ref}`]));
    expect(qrTargets).toHaveLength(1);
    expect(parseTicketUrl(qrTargets[0])).toBeNull();

    const front = screen.getByRole("region", { name: /^Ticket for/ });
    const back = document.querySelector(".tk-back")!;
    for (const face of [front, back]) {
      expect(face.querySelector(".tk-main .tk-demo")).toHaveTextContent("DEMO · NOT VALID FOR ENTRY");
      expect(face.querySelector(".tk-stub .tk-demo")).toHaveTextContent("DEMO · NOT VALID FOR ENTRY");
    }
    expect(front).toHaveTextContent("Demo Guest");
    expect(front).toHaveTextContent("₹560");
    expect(front).not.toHaveTextContent(/invertis|student|course/i);

    fireEvent.change(screen.getByLabelText("Name on the ticket"), { target: { value: "Asha" } });
    expect(front).toHaveTextContent("Asha");
    fireEvent.click(screen.getByRole("button", { name: "Show QR at the door" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("NOT VALID FOR ENTRY");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    expect(screen.getByRole("link", { name: "Browse real events" })).toHaveAttribute("href", "/events");
    fireEvent.click(screen.getByRole("button", { name: "Book again" }));
    expect(bookButton()).toBeDisabled();
    expect(seat("A2")).toHaveAccessibleName(/available/);
    expect(stored()).toBeNull();
  });

  it("keeps the ticket and the held seats over a reload", async () => {
    const first = open();
    await bookSeats("A2");
    const { ref } = stored().ticket;
    first.unmount();

    const second = open();
    expect(await screen.findByRole("heading", { name: "Your ticket" })).toBeInTheDocument();
    expect(screen.queryByText("Booking confirmed")).not.toBeInTheDocument();
    expect(screen.getAllByText(`No. ${ref}`).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Book again" }));
    fireEvent.click(seat("C5"));
    second.unmount();

    open();
    expect(seat("C5")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("timer")).toBeInTheDocument();
  });

  it("releases a hold after ten minutes", async () => {
    open();
    fireEvent.click(seat("A2"));
    await wait(10 * 60_000 + 1000);
    expect(seat("A2")).toHaveAttribute("aria-pressed", "false");
    expect(bookButton()).toBeDisabled();
    expect(stored()).toBeNull();
    expect(screen.getAllByText(/hold has expired/).length).toBeGreaterThan(0);
  });

  it.each([
    "not json",
    "42",
    JSON.stringify({ holds: { A2: Date.now() - 1, A4: Date.now() + 1000, Z9: Date.now() + 1000, C1: "soon" } }),
    JSON.stringify({ ticket: { ref: "<img>", seats: ["A2"], bookedAt: "2027-01-01" } }),
    JSON.stringify({ ticket: { ref: "DEMO-ABC234", seats: ["A4"], bookedAt: "2027-01-01" } }),
    JSON.stringify({ ticket: { ref: "DEMO-ABC234", seats: "A2", bookedAt: "2027-01-01" } }),
  ])("ignores bad or expired storage: %s", (raw) => {
    sessionStorage.setItem("ss_demo_v1", raw);
    open();
    expect(bookButton()).toBeDisabled();
    expect(screen.queryByRole("timer")).not.toBeInTheDocument();
  });

  it("says a scanned demo ticket is not valid", () => {
    open("/demo?ticket=DEMO-ABC234");
    expect(screen.getByRole("note")).toHaveTextContent("This is a demo ticket. Not valid for entry.");
  });
});
