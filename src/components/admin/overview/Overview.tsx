import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Minus } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SampleBadge } from "@/components/event/SampleBadge";
import { formatPrice } from "@/lib/utils";
import { BOOKING_STATUS, formatDate } from "../common";
import { LoadError, StatusBadge } from "../parts";
import { DataTable } from "../DataTable";
import { RANGES, change, dayLabel, plural, useAdminStats, type Range, type Stats } from "../stats";
import { BarList, ChartCard, ColumnChart, Empty } from "./charts";

const rupees = (n: number) => formatPrice(n, { whole: true });
const count = (n: number) => n.toLocaleString("en-IN");
const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;

const pill = (on: boolean) =>
  `h-9 rounded-full border px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
    on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted"
  }`;

function Kpi({ label, value, current, previous, note }: { label: string; value: string; current?: number; previous?: number; note: string }) {
  const delta = current === undefined ? null : change(current, previous ?? 0);
  const Icon = !delta || delta.direction === "none" ? Minus : delta.direction === "up" ? ArrowUpRight : delta.direction === "down" ? ArrowDownRight : ArrowRight;
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="break-words text-2xl font-bold tabular-nums sm:text-3xl">{value}</p>
        {delta && (
          <p className={`mt-1 flex items-center gap-1 text-xs font-medium ${delta.direction === "up" ? "text-success" : delta.direction === "down" ? "text-warning" : "text-muted-foreground"}`}>
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {delta.text}
          </p>
        )}
        <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>
      </CardContent>
    </Card>
  );
}

type Booking = { id: string; total_price: number; is_free?: boolean; status: string; created_at: string; events?: { title: string } | null; profiles?: { email: string } | null };
type Recent = { data?: Booking[]; isError: boolean; refetch: () => void };

function Report({ s, recent, analyticsHref }: { s: Stats; recent: Recent; analyticsHref: (eventId: string) => string }) {
  const [metric, setMetric] = useState<"revenue" | "count">("revenue");
  const vs = `vs previous ${s.range.days} days`;
  const trend = s.bookingTrend.map((d) => {
    const value = metric === "count" ? d.count : d.revenue ?? 0;
    return { key: d.date, label: dayLabel(d.date, true), tick: dayLabel(d.date), value, display: metric === "count" ? plural(value, "booking") : rupees(value) };
  });
  const hours = s.byHour.map((value, h) => ({ key: String(h), label: `${hourLabel(h)} to ${hourLabel((h + 1) % 24)}`, tick: hourLabel(h), value, display: plural(value, "booking") }));
  const statuses = Object.entries(BOOKING_STATUS) as [keyof typeof BOOKING_STATUS, (typeof BOOKING_STATUS)[keyof typeof BOOKING_STATUS]][];
  const categories = s.categoryBreakdown;
  const name = (title: string, sample: boolean) => (
    <>
      {title} {sample && <SampleBadge />}
    </>
  );

  return (
    <>
      <p className="mb-3 text-xs text-muted-foreground">
        {dayLabel(s.range.from, true)} to {dayLabel(s.range.to, true)}, India time. Confirmed bookings only.
      </p>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Revenue" value={rupees(s.current.revenue)} current={s.current.revenue} previous={s.previous.revenue} note={vs} />
        <Kpi label="Bookings" value={count(s.current.bookings)} current={s.current.bookings} previous={s.previous.bookings} note={vs} />
        <Kpi label="Seats sold" value={count(s.current.seats)} current={s.current.seats} previous={s.previous.seats} note={vs} />
        <Kpi label="New users" value={count(s.current.new_users)} current={s.current.new_users} previous={s.previous.new_users} note={vs} />
        <Kpi label="Upcoming capacity sold" value={s.capacity.sellable ? `${s.capacity.pct}%` : "No seats"} note={`${count(s.capacity.booked)} of ${count(s.capacity.sellable)} seats, ${count(s.capacity.held)} held`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          className="lg:col-span-2"
          title={metric === "count" ? "Bookings per day" : "Revenue per day"}
          action={
            <div role="group" aria-label="Chart shows" className="flex gap-2">
              {(["revenue", "count"] as const).map((m) => (
                <button key={m} type="button" aria-pressed={metric === m} className={pill(metric === m)} onClick={() => setMetric(m)}>
                  {m === "count" ? "Bookings" : "Revenue"}
                </button>
              ))}
            </div>
          }
        >
          {s.current.bookings === 0 ? (
            <Empty>No confirmed bookings in this range.</Empty>
          ) : (
            <div className="pt-6">
              <ColumnChart columns={trend} label={metric === "count" ? "Bookings per day" : "Revenue per day"} unit={metric === "count" ? "Bookings" : "Revenue"} format={metric === "count" ? count : rupees} />
            </div>
          )}
        </ChartCard>

        <ChartCard title="Revenue by event" note="Top 8 in this range">
          {s.revenueByEvent.length === 0 ? (
            <Empty>No revenue in this range.</Empty>
          ) : (
            <BarList items={s.revenueByEvent.map((r, i) => ({ key: r.event_id ?? `gone-${i}`, label: name(r.title, r.is_sample), value: r.revenue, display: rupees(r.revenue) }))} />
          )}
        </ChartCard>

        <ChartCard title="Sell-through" note="Upcoming published events. Open one for its analytics.">
          {s.topEvents.length === 0 ? (
            <Empty>No upcoming events with seats.</Empty>
          ) : (
            <BarList
              max={100}
              items={s.topEvents.map((e) => ({
                key: e.event_id,
                label: (
                  <>
                    {name(e.title, e.is_sample)}
                    <span className="block text-xs text-muted-foreground">
                      {formatDate(e.date)} · {count(e.booked)} of {count(e.sellable)} seats
                    </span>
                  </>
                ),
                value: e.pct,
                display: `${e.pct}%`,
                href: analyticsHref(e.event_id),
              }))}
            />
          )}
        </ChartCard>

        <ChartCard title="Booking status" note="All time">
          <ul className="space-y-3">
            {statuses.map(([key, st]) => {
              const n = s.bookings[key];
              const pct = s.bookings.total ? Math.round((n / s.bookings.total) * 100) : 0;
              return (
                <li key={key}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span className="flex items-center gap-2">
                      <st.Icon className={`h-4 w-4 ${st.tone}`} aria-hidden="true" />
                      {st.label}
                    </span>
                    <span className="font-semibold tabular-nums">{count(n)} ({pct}%)</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-r bg-muted" aria-hidden="true">
                    <div className={`h-full rounded-r ${st.bar}`} style={{ width: `${pct}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </ChartCard>

        <ChartCard title="Check-in rate" note="Bookings for events that have started">
          {s.checkin.pct === null ? (
            <Empty>No started events with bookings yet.</Empty>
          ) : (
            <>
              <p className="text-4xl font-bold tabular-nums">{s.checkin.pct}%</p>
              <p className="mb-3 text-sm text-muted-foreground">
                {count(s.checkin.checked_in)} of {plural(s.checkin.eligible, "booking")} checked in
              </p>
              <div className="h-2 overflow-hidden rounded-r bg-muted" aria-hidden="true">
                <div className="h-full rounded-r bg-[hsl(var(--data))]" style={{ width: `${s.checkin.pct}%` }} />
              </div>
            </>
          )}
        </ChartCard>

        <ChartCard title="Revenue by category">
          {categories.length === 0 ? (
            <Empty>No events yet.</Empty>
          ) : (
            <BarList items={[...categories].sort((a, b) => b.revenue - a.revenue).map((c) => ({ key: c.category, label: c.category, value: c.revenue, display: rupees(c.revenue) }))} />
          )}
        </ChartCard>
        <ChartCard title="Seats sold by category">
          {categories.length === 0 ? (
            <Empty>No events yet.</Empty>
          ) : (
            <BarList items={[...categories].sort((a, b) => b.seats - a.seats).map((c) => ({ key: c.category, label: c.category, value: c.seats, display: count(c.seats) }))} />
          )}
        </ChartCard>

        <ChartCard className="lg:col-span-2" title="Bookings by hour" note="India time">
          {s.current.bookings === 0 ? (
            <Empty>No confirmed bookings in this range.</Empty>
          ) : (
            <div className="pt-6">
              <ColumnChart columns={hours} label="Bookings by hour of day" unit="Bookings" format={count} />
            </div>
          )}
        </ChartCard>

        <ChartCard className="lg:col-span-2" title="Recent bookings" note="Latest 8, any date">
          {recent.isError ? (
            <LoadError what="recent bookings" onRetry={recent.refetch} />
          ) : !recent.data ? (
            <Empty>Loading…</Empty>
          ) : recent.data.length === 0 ? (
            <Empty>No bookings yet.</Empty>
          ) : (
            <DataTable
              caption="Recent bookings"
              rows={recent.data.slice(0, 8)}
              rowKey={(b) => b.id}
              columns={[
                { header: "Event", cell: (b) => b.events?.title ?? "Deleted event" },
                { header: "User", cell: (b) => <span className="break-all">{b.profiles?.email ?? "Unknown"}</span> },
                { header: "Amount", cell: (b) => (b.is_free ? "Free" : formatPrice(b.total_price ?? 0)) },
                { header: "Status", cell: (b) => <StatusBadge status={b.status} /> },
                { header: "Booked", cell: (b) => <span className="text-muted-foreground">{formatDate(b.created_at)}</span> },
              ]}
            />
          )}
        </ChartCard>
      </div>
    </>
  );
}

export default function Overview({ recent }: { recent: Recent }) {
  const [params, setParams] = useSearchParams();
  const days: Range = RANGES.find((r) => String(r) === params.get("days")) ?? 30;
  const samples = params.get("samples") !== "0";
  const stats = useAdminStats(days, samples);
  const set = (key: string, value: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value === null) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Date range" className="flex gap-2">
          {RANGES.map((r) => (
            <button key={r} type="button" aria-pressed={days === r} className={pill(days === r)} onClick={() => set("days", r === 30 ? null : String(r))}>
              {r} days
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <Switch id="samples" checked={samples} onCheckedChange={(on) => set("samples", on ? null : "0")} />
          <Label htmlFor="samples">Include sample events</Label>
        </div>
      </div>
      {stats.isError ? (
        <LoadError what="analytics" onRetry={() => void stats.refetch()} />
      ) : !stats.data ? (
        <div role="status" aria-label="Loading analytics" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-muted" />
          ))}
        </div>
      ) : (
        <Report
          s={stats.data}
          recent={recent}
          analyticsHref={(id) => {
            const next = new URLSearchParams(params);
            next.set("analytics", id);
            return `?${next}`;
          }}
        />
      )}
    </div>
  );
}
