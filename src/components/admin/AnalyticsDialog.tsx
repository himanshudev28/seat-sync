import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatPrice } from "@/lib/utils";
import { BOOKING_STATUS, api } from "./common";
import { LoadError } from "./parts";
import { DataTable } from "./DataTable";
import { ColumnChart, Empty } from "./overview/charts";
import { dayLabel, plural } from "./stats";

type Attendee = { name: string; email: string; student_id: string | null; bookings: number };
type Analytics = {
  total_seats: number;
  available_seats: number;
  booked_seats: number;
  held_seats: number;
  vip_seats: number;
  wheelchair_seats: number;
  blocked_seats: number;
  occupancy_pct: number;
  total_bookings: number;
  confirmed_bookings: number;
  pending_bookings: number;
  cancelled_bookings: number;
  refunded_bookings: number;
  revenue: number;
  checked_in: number;
  checked_in_seats: number;
  tiers: Array<{ label: string; sellable: number; booked: number; revenue: number }>;
  booking_trend: Array<{ date_iso: string; count: number }>;
  most_active_users: Attendee[];
};

const Heading = ({ children }: { children: string }) => <h3 className="mb-2 text-sm font-semibold">{children}</h3>;

export default function AnalyticsDialog({ eventId, title, onClose }: { eventId: string | null; title: string; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["admin-event-analytics", eventId],
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const data = await api<Analytics>(`/api/admin/analytics?eventId=${eventId}`, { signal }, "Failed to load analytics");
      if (!data.tiers) throw new Error("Unexpected analytics response");
      return data;
    },
    enabled: !!eventId,
  });
  const d = q.data;
  return (
    <Dialog open={!!eventId} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl grid-cols-[minmax(0,1fr)] overflow-y-auto">
        <DialogHeader className="px-8 sm:pl-0">
          <DialogTitle>Analytics — {title}</DialogTitle>
          <DialogDescription>All bookings for this event, India time</DialogDescription>
        </DialogHeader>
        {q.isError ? (
          <LoadError what="this event's analytics" onRetry={() => void q.refetch()} />
        ) : !d ? (
          <p role="status" className="py-12 text-center text-muted-foreground">Loading analytics…</p>
        ) : (
          <div className="space-y-6">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["Revenue", formatPrice(d.revenue)],
                ["Seats sold", `${d.occupancy_pct}%`],
                ["Booked", `${d.booked_seats} of ${d.total_seats - d.blocked_seats}`],
                ["Available", d.available_seats],
                ["Held now", d.held_seats],
                ["Checked-in seats", `${d.checked_in_seats} of ${d.booked_seats}`],
                ["Checked-in bookings", `${d.checked_in} of ${d.confirmed_bookings}`],
                ["Total seats", d.total_seats],
                ["VIP seats", d.vip_seats],
                ["Wheelchair", d.wheelchair_seats],
                ["Blocked", d.blocked_seats],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg border p-3 text-center">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="text-lg font-bold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>

            <section>
              <Heading>Bookings by status</Heading>
              <ul className="space-y-2">
                {(
                  [
                    ["confirmed", d.confirmed_bookings],
                    ["pending", d.pending_bookings],
                    ["cancelled", d.cancelled_bookings],
                    ["refunded", d.refunded_bookings],
                  ] as const
                ).map(([key, n]) => {
                  const s = BOOKING_STATUS[key];
                  const pct = d.total_bookings ? Math.round((n / d.total_bookings) * 100) : 0;
                  return (
                    <li key={key}>
                      <div className="mb-1 flex justify-between text-sm">
                        <span className="flex items-center gap-2">
                          <s.Icon className={`h-4 w-4 ${s.tone}`} aria-hidden="true" />
                          {s.label}
                        </span>
                        <span className="font-semibold tabular-nums">{n} ({pct}%)</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-r bg-muted" aria-hidden="true">
                        <div className={`h-full rounded-r ${s.bar}`} style={{ width: `${pct}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section>
              <Heading>Seat tiers</Heading>
              <DataTable
                caption="Seat tiers"
                rows={d.tiers}
                rowKey={(t) => t.label}
                columns={[
                  { header: "Tier", cell: (t) => t.label },
                  { header: "Booked", cell: (t) => `${t.booked} of ${t.sellable}` },
                  { header: "Sold", cell: (t) => (t.sellable ? `${Math.round((t.booked / t.sellable) * 100)}%` : "—") },
                  { header: "Seat value", cell: (t) => formatPrice(t.revenue) },
                ]}
              />
            </section>

            <section>
              <Heading>Confirmed bookings, last 14 days</Heading>
              {d.booking_trend.every((p) => !p.count) ? (
                <Empty>No confirmed bookings in the last 14 days.</Empty>
              ) : (
                <div className="pt-6">
                  <ColumnChart
                    label="Bookings per day"
                    unit="Bookings"
                    format={(n) => String(n)}
                    columns={d.booking_trend.map((p) => ({ key: p.date_iso, label: dayLabel(p.date_iso, true), tick: dayLabel(p.date_iso), value: p.count, display: plural(p.count, "booking") }))}
                  />
                </div>
              )}
            </section>

            {d.most_active_users.length > 0 && (
              <section>
                <Heading>Most active attendees</Heading>
                <DataTable
                  caption="Most active attendees"
                  rows={d.most_active_users}
                  rowKey={(u, i) => `${u.email}-${i}`}
                  columns={[
                    { header: "Name", cell: (u) => u.name },
                    { header: "Student ID", cell: (u) => u.student_id || "—" },
                    { header: "Email", cell: (u) => <span className="break-all">{u.email}</span> },
                    { header: "Bookings", cell: (u) => <Badge variant="outline">{u.bookings}</Badge> },
                  ]}
                />
              </section>
            )}
          </div>
        )}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
