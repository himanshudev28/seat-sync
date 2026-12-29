/** The reported admin faults and their fixes. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SeatControlDialog from "./SeatControlDialog";
import { BanDialog } from "./UserDialogs";
import { useServerSearch } from "./search";
import { displayOrder } from "./seatOrder";

afterEach(() => vi.unstubAllGlobals());

const seats = ["A", "B"].flatMap((row) => [1, 2, 3].map((number) => ({ _id: `${row}${number}`, row, number, status: "available", seat_type: "standard" })));
const picked = () => screen.queryAllByRole("button", { pressed: true }).map((b) => b.getAttribute("aria-label")!.split(",")[0].slice(5));

async function hall() {
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(seats)));
  render(<SeatControlDialog open event={{ id: "e", title: "T" }} onClose={() => {}} onChanged={() => {}} onConfirm={() => {}} />);
  await screen.findByRole("button", { name: /^Seat A1,/ });
  return (name: string) => screen.getByRole("button", { name: new RegExp(`^Seat ${name},`) });
}
/** The events a real mouse click or a tap produces. */
const press = (el: HTMLElement) => {
  fireEvent.mouseEnter(el);
  fireEvent.mouseDown(el);
  fireEvent.mouseUp(el);
  fireEvent.click(el, { detail: 1 });
};

describe("seat control selection", () => {
  it("a click or tap toggles once, not once on mousedown and again on click", async () => {
    const seat = await hall();
    press(seat("A1"));
    expect(picked()).toEqual(["A1"]);
    press(seat("A1"));
    expect(picked()).toEqual([]);
  });
  it("mouse drag selects the run, across rows", async () => {
    const seat = await hall();
    fireEvent.mouseDown(seat("A2"));
    fireEvent.mouseEnter(seat("B1"));
    fireEvent.mouseUp(seat("B1"));
    expect(picked()).toEqual(["A2", "A3", "B1"]);
  });
  it("Enter and Space (a click with no mouse button) toggle", async () => {
    const seat = await hall();
    fireEvent.click(seat("B2"));
    expect(picked()).toEqual(["B2"]);
    fireEvent.click(seat("B2"));
    expect(picked()).toEqual([]);
  });
});

describe("drag order", () => {
  const server = <T extends { row: string; number: number }>(list: T[]) =>
    [...list].sort((a, b) => (a.row < b.row ? -1 : a.row > b.row ? 1 : a.number - b.number));
  const make = (rows: string[]) => rows.flatMap((row) => [2, 10, 1].map((number) => ({ row, number })));
  const letters = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));

  it("is exactly the server's order up to 26 rows", () => {
    for (let n = 1; n <= 26; n++) {
      const list = make(letters.slice(0, n));
      expect(displayOrder(list)).toEqual(server(list));
    }
  });
  it("puts AA after Z, where the server's text sort does not", () => {
    const list = make(["A", "AA", "B", "Z"]);
    expect([...new Set(displayOrder(list).map((s) => s.row))]).toEqual(["A", "B", "Z", "AA"]);
  });
});

describe("ban dialog", () => {
  it("is disabled while pending, stays open when refused, closes on success", async () => {
    let answer: (ok: boolean) => void = () => {};
    const onClose = vi.fn();
    render(
      <BanDialog
        open
        user={{ id: "u", email: "g@example.com", created_at: "2027-01-01T00:00:00Z" }}
        events={[{ id: "e1", title: "Show" }]}
        onClose={onClose}
        onBan={() => new Promise<boolean>((r) => (answer = r))}
        onUnban={async () => {}}
      />,
    );
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "e1" } });
    fireEvent.click(screen.getByRole("button", { name: "Ban User" }));
    expect(screen.getByRole("button", { name: "Banning…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    answer(false);
    await waitFor(() => expect(screen.getByRole("button", { name: "Ban User" })).toBeEnabled());
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Ban User" }));
    answer(true);
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });
});

describe("server search", () => {
  function Probe({ text }: { text: string }) {
    const r = useServerSearch<{ name: string }>("users", "/api/auth/users", text);
    return <p>{r.active ? (r.rows ? r.rows.map((x) => x.name).join() || "none" : "searching") : "off"}</p>;
  }
  const out = () => within(document.body);

  it("asks nothing when empty, debounces, and ignores a late answer for an older term", async () => {
    const waiting = new Map<string, (name: string) => void>();
    const fetchSpy = vi.fn(
      (url: string) =>
        new Promise<Response>((r) => waiting.set(url, (name) => r(new Response(JSON.stringify({ data: [{ name }] }))))),
    );
    vi.stubGlobal("fetch", fetchSpy);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ui = (text: string) => (
      <QueryClientProvider client={client}>
        <Probe text={text} />
      </QueryClientProvider>
    );
    const { rerender } = render(ui(""));
    rerender(ui("a"));
    rerender(ui("as"));
    await waitFor(() => expect(waiting.has("/api/auth/users?page=1&q=as")).toBe(true));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    rerender(ui("ash"));
    await waitFor(() => expect(waiting.has("/api/auth/users?page=1&q=ash")).toBe(true));
    waiting.get("/api/auth/users?page=1&q=ash")!("Asha");
    await out().findByText("Asha");
    waiting.get("/api/auth/users?page=1&q=as")!("stale");
    await new Promise((r) => setTimeout(r, 30));
    expect(out().getByText("Asha")).toBeInTheDocument();
    rerender(ui(""));
    expect(out().getByText("off")).toBeInTheDocument();
  });
});
