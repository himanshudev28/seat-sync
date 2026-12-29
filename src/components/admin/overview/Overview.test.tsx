import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataTable } from "../DataTable";
import { change, niceMax, plural } from "../stats";
import Overview from "./Overview";

afterEach(() => vi.unstubAllGlobals());

const period = { bookings: 1, revenue: 500, seats: 2, cancelled: 0, new_users: 3 };
const stats = {
  events: { total: 1, published: 1, drafts: 0 },
  users: { total: 1, admins: 1, newThisMonth: 1 },
  bookings: { total: 4, confirmed: 1, cancelled: 1, pending: 1, refunded: 1, revenue: 500 },
  range: { days: 30, from: "2027-01-01", to: "2027-01-30", timezone: "Asia/Kolkata" },
  current: period,
  previous: { ...period, revenue: 400, new_users: 0 },
  bookingTrend: [{ date: "2027-01-30", count: 1, revenue: 500 }],
  revenueByEvent: [{ event_id: "e1", title: "A Very Long Event Name That Must Not Be Cut", revenue: 500, seats: 2, is_sample: true }],
  capacity: { sellable: 10, booked: 2, held: 1, pct: 20 },
  topEvents: [],
  checkin: { eligible: 0, checked_in: 0, pct: null },
  byHour: Array.from({ length: 24 }, (_, h) => (h === 0 ? 1 : 0)),
  categoryBreakdown: [],
};

function show(respond: () => Response) {
  const fetchSpy = vi.fn(async () => respond());
  vi.stubGlobal("fetch", fetchSpy);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <Overview recent={{ data: [], isError: false, refetch: () => {} }} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return () => fetchSpy.mock.calls.map((c) => String((c as unknown[])[0]));
}

describe("KPI maths", () => {
  it("never divides by an empty previous period", () => {
    expect(change(5, 0)).toEqual({ direction: "none", text: "No earlier data" });
    expect(change(0, 0).text).toBe("No earlier data");
    expect(change(150, 100).text).toBe("Up 50%");
    expect(change(50, 100).text).toBe("Down 50%");
    expect(change(100, 100).text).toBe("No change");
  });
  it("picks clean axis maxima and plurals", () => {
    expect([niceMax(0), niceMax(3), niceMax(7), niceMax(130), niceMax(4100)]).toEqual([2, 4, 10, 200, 5000]);
    expect([plural(1, "admin"), plural(2, "booking")]).toEqual(["1 admin", "2 bookings"]);
  });
});

describe("Overview", () => {
  it("shows changes, every status and full event names; range and sample switch re-ask the server", async () => {
    const urls = show(() => new Response(JSON.stringify(stats)));
    expect(await screen.findByText("Up 25%")).toBeInTheDocument();
    expect(screen.getByText("No earlier data")).toBeInTheDocument();
    for (const s of ["Confirmed", "Pending", "Cancelled", "Refunded"]) expect(screen.getAllByText(s).length).toBeGreaterThan(0);
    expect(screen.getByText("A Very Long Event Name That Must Not Be Cut", { exact: false })).toBeInTheDocument();
    expect(urls()).toContain("/api/admin/stats?days=30&samples=1");

    fireEvent.click(screen.getByRole("button", { name: "7 days" }));
    await screen.findByText("Up 25%");
    expect(screen.getByRole("button", { name: "7 days" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("switch", { name: "Include sample events" }));
    await screen.findByText("Up 25%");
    expect(urls()).toContain("/api/admin/stats?days=7&samples=0");
  });

  it("on failure says so and offers Retry, with no zero totals", async () => {
    let ok = false;
    show(() => (ok ? new Response(JSON.stringify(stats)) : new Response("boom", { status: 500 })));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load analytics");
    expect(screen.queryByText(/₹/)).not.toBeInTheDocument();
    ok = true;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Up 25%")).toBeInTheDocument();
  });
});

describe("DataTable on phones", () => {
  it("labels every value with its column, so a stacked card still reads", () => {
    render(<DataTable caption="People" rows={[{ n: "Asha" }]} rowKey={(r) => r.n} columns={[{ header: "Name", cell: (r) => r.n }]} />);
    expect(screen.getByRole("table", { name: "People" })).toHaveClass("rtable");
    expect(screen.getByRole("cell")).toHaveAttribute("data-label", "Name");
  });
});
