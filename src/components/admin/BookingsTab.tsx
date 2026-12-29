import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatPrice } from "@/lib/utils";
import { formatDate } from "./common";
import { LoadError, Pager, StatusBadge } from "./parts";
import { DataTable } from "./DataTable";
import type { Stats } from "./stats";

export type BookingRow = {
  id: string;
  status: string;
  total_price: number;
  is_free?: boolean;
  checked_in?: boolean;
  created_at: string;
  events?: { title: string; is_free?: boolean } | null;
  profiles?: { first_name?: string | null; last_name?: string | null; email: string } | null;
};

type Props = {
  /** Undefined while a search is still on its way. */
  rows?: BookingRow[];
  onRetry: () => void;
  failed: boolean;
  search: string;
  onSearch: (text: string) => void;
  page: number;
  totalPages: number;
  onPage: (page: number) => void;
  totals?: Stats["bookings"];
  pendingId: string | null;
  checkInId: string | null;
  onStatus: (id: string, status: string) => void;
  onCheckIn: (id: string, current: boolean) => void;
};

export function BookingsTab({ rows, failed, search, onSearch, page, totalPages, onPage, onRetry, totals, pendingId, checkInId, onStatus, onCheckIn }: Props) {
  const tiles = [
    { label: "Total", value: totals?.total.toLocaleString("en-IN") },
    { label: "Confirmed", value: totals?.confirmed.toLocaleString("en-IN") },
    { label: "Cancelled", value: totals?.cancelled.toLocaleString("en-IN") },
    { label: "Revenue", value: totals && formatPrice(totals.revenue) },
  ];
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-card-title">Bookings Overview</h2>
        <Button size="sm" asChild>
          <Link to="/admin/bookings">Open Full Management →</Link>
        </Button>
      </div>
      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        {tiles.map((t) => (
          <Card key={t.label}>
            <CardContent className="p-4">
              <p className="text-sm text-muted-foreground">{t.label}</p>
              <p className="text-data text-2xl font-bold break-words">{t.value ?? "—"}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader className="p-4 sm:p-6">
          <CardTitle>Bookings</CardTitle>
          <CardDescription>View all bookings across events</CardDescription>
        </CardHeader>
        <CardContent className="p-4 pt-0 sm:p-6 sm:pt-0">
          <Input
            placeholder="Search name, email, event or booking ID"
            aria-label="Search all bookings"
            maxLength={100}
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            className="mb-4 max-w-sm"
          />
          {failed ? (
            <LoadError what="bookings" onRetry={onRetry} />
          ) : !rows ? (
            <p role="status" className="py-12 text-center text-muted-foreground">{search.trim() ? "Searching…" : "Loading bookings…"}</p>
          ) : rows.length === 0 ? (
            <p className="py-12 text-center">{search.trim() ? "No bookings match your search." : "No bookings yet."}</p>
          ) : (
            <DataTable
              caption="Bookings"
              rows={rows}
              rowKey={(b) => b.id}
              columns={[
                // The last 8 characters match the ticket's "No."; the first 8 are a timestamp shared by a batch.
                { header: "Ticket No.", cell: (b) => <span className="font-mono text-xs font-semibold" title={b.id}>{b.id.slice(-8).toUpperCase()}</span> },
                { header: "Event", cell: (b) => b.events?.title || "Deleted event" },
                {
                  header: "Customer",
                  cell: (b) => (
                    <>
                      <div>{[b.profiles?.first_name, b.profiles?.last_name].filter(Boolean).join(" ") || "Unknown"}</div>
                      <div className="break-all text-xs text-muted-foreground">{b.profiles?.email}</div>
                    </>
                  ),
                },
                {
                  header: "Booked",
                  cell: (b) => (
                    <>
                      <div>{formatDate(b.created_at)}</div>
                      <div className="font-semibold">{b.events?.is_free || b.is_free ? "Free" : formatPrice(b.total_price)}</div>
                    </>
                  ),
                },
                { header: "Status", cell: (b) => <StatusBadge status={b.status} /> },
                {
                  header: "Check-in",
                  cell: (b) => (
                    <Button
                      size="sm"
                      variant={b.checked_in ? "secondary" : "outline"}
                      onClick={() => onCheckIn(b.id, !!b.checked_in)}
                      disabled={checkInId === b.id || (!b.checked_in && b.status !== "confirmed")}
                    >
                      {checkInId === b.id ? "…" : b.checked_in ? "✓ In" : "Check In"}
                    </Button>
                  ),
                },
                {
                  header: "Change status",
                  cell: (b) => (
                    <select
                      aria-label={`Status of booking ${b.id.slice(-8).toUpperCase()}`}
                      value={b.status}
                      onChange={(e) => onStatus(b.id, e.target.value)}
                      disabled={pendingId === b.id}
                      className="h-9 rounded-md border bg-background px-2 text-sm"
                    >
                      <option value="confirmed">Confirmed</option>
                      <option value="pending">Pending</option>
                      <option value="cancelled">Cancelled</option>
                      <option value="refunded">Refunded</option>
                    </select>
                  ),
                },
              ]}
            />
          )}
          <Pager page={page} total={totalPages} onPage={onPage} />
        </CardContent>
      </Card>
    </>
  );
}
