import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Armchair, BarChart3, Copy, Download, Edit, ExternalLink, LayoutGrid, Loader2, Lock, MoreHorizontal, Plus, RotateCcw, Ticket, Trash2, Unlock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { SampleBadge } from "@/components/event/SampleBadge";
import { formatPrice } from "@/lib/utils";
import { formatDate, type AdminEvent } from "./common";

const isPastEvent = (e: AdminEvent) => new Date(e.date).getTime() < Date.now();

export type EventFilter = "all" | "upcoming" | "past" | "drafts";
type Action = (event: AdminEvent) => void;
type Props = {
  events: AdminEvent[];
  filter: EventFilter;
  onFilter: (filter: EventFilter) => void;
  search: string;
  onSearch: (text: string) => void;
  /** Per-row progress: which action is running on which event. */
  actionLoading: string | null;
  bookingToggleLoading: string | null;
  exportLoading: string | null;
  onCreate: () => void;
  onEdit: Action;
  onSeats: Action;
  onLayout: Action;
  onAnalytics: Action;
  onExport: Action;
  onToggleBookings: Action;
  onDuplicate: Action;
  onReset: Action;
  onDelete: Action;
};

export function EventsTab({ events, filter: eventFilter, onFilter: setEventFilter, search: eventSearch, onSearch: setEventSearch, actionLoading, bookingToggleLoading, exportLoading, onCreate, onEdit, onSeats, onLayout, onAnalytics, onExport, onToggleBookings, onDuplicate, onReset, onDelete }: Props) {
  const navigate = useNavigate();

  const eventCounts = useMemo(
    () => ({
      all: events.length,
      upcoming: events.filter((e) => e.is_published && !isPastEvent(e)).length,
      past: events.filter((e) => isPastEvent(e)).length,
      drafts: events.filter((e) => !e.is_published).length,
    }),
    [events],
  );

  // Upcoming first (soonest at the top), then past events (most recent first).
  const filteredEvents = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    const inFilter = (e: AdminEvent) =>
      eventFilter === "all" ||
      (eventFilter === "upcoming" && e.is_published && !isPastEvent(e)) ||
      (eventFilter === "past" && isPastEvent(e)) ||
      (eventFilter === "drafts" && !e.is_published);
    const matches = (e: AdminEvent) =>
      !q ||
      e.title.toLowerCase().includes(q) ||
      (e.location || "").toLowerCase().includes(q) ||
      (e.category || "").toLowerCase().includes(q);
    const t = (e: AdminEvent) => new Date(e.date).getTime();
    return events
      .filter((e) => inFilter(e) && matches(e))
      .sort((a, b) => {
        const pa = isPastEvent(a);
        const pb = isPastEvent(b);
        if (pa !== pb) return pa ? 1 : -1;
        return pa ? t(b) - t(a) : t(a) - t(b);
      });
  }, [events, eventSearch, eventFilter]);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div role="group" aria-label="Show events" className="flex flex-wrap gap-2">
            {(
              [
                ["all", "All"],
                ["upcoming", "Upcoming"],
                ["past", "Past"],
                ["drafts", "Drafts"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setEventFilter(key)}
                aria-pressed={eventFilter === key}
                className={`inline-flex h-9 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  eventFilter === key
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-muted"
                }`}
              >
                {label}
                <span className="tabular-nums opacity-70">{eventCounts[key]}</span>
              </button>
            ))}
          </div>
          <Input
            placeholder="Search title, place or category"
            aria-label="Search events"
            value={eventSearch}
            onChange={(e) => setEventSearch(e.target.value)}
            className="lg:max-w-xs"
          />
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {filteredEvents.length === 0 ? (
          <div className="border-t border-border px-6 py-14 text-center">
            <p className="font-display text-2xl font-extrabold uppercase">
              {events.length === 0 ? "No events yet" : "Nothing matches"}
            </p>
            <p className="mt-1 text-muted-foreground">
              {events.length === 0 ? "Create your first event to start selling seats." : "Try another filter or search."}
            </p>
            {events.length === 0 && (
              <Button onClick={onCreate} className="mt-6 gap-2">
                <Plus className="h-4 w-4" aria-hidden="true" />
                New event
              </Button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {filteredEvents.map((event) => {
              const when = new Date(event.date);
              const past = isPastEvent(event);
              const total = event.total_seats || 0;
              const sold = event.sold_seats || 0;
              const pct = total ? Math.round((sold / total) * 100) : 0;
              const open = event.is_bookings_open !== false;
              const busy =
                (!!actionLoading && actionLoading.startsWith(event.id)) ||
                bookingToggleLoading === event.id ||
                exportLoading === event.id;
              return (
                <li key={event.id} className="flex flex-col gap-4 px-6 py-4 md:flex-row md:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-4">
                    <div
                      className={`flex h-16 w-14 shrink-0 flex-col items-center justify-center rounded-xl ${
                        past ? "bg-muted text-muted-foreground" : "bg-accent text-accent-foreground"
                      }`}
                      aria-hidden="true"
                    >
                      <span className="font-display text-2xl font-extrabold leading-none">{when.getDate()}</span>
                      <span className="text-[10px] font-bold uppercase tracking-wider">
                        {when.toLocaleString("en-US", { month: "short" })}
                      </span>
                          <span className="text-[10px] font-semibold tabular-nums">{when.getFullYear()}</span>
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="min-w-0 break-words font-semibold text-foreground">{event.title}</p>
                        {event.is_sample && <SampleBadge />}
                        {!event.is_published ? (
                          <Badge variant="outline" className="border-warning/40 text-warning">Draft</Badge>
                        ) : past ? (
                          <Badge variant="outline" className="text-muted-foreground">Past</Badge>
                        ) : (
                          <Badge className="bg-success/10 text-success hover:bg-success/10">Live</Badge>
                        )}
                        {!open && !past && (
                          <Badge variant="outline" className="gap-1 border-destructive/30 text-destructive">
                            <Lock className="h-3 w-3" aria-hidden="true" />
                            Bookings closed
                          </Badge>
                        )}
                        {event.is_spotlight && <Badge variant="outline" className="border-primary/30 text-primary">Spotlight</Badge>}
                        {event.is_featured && <Badge variant="outline">Featured</Badge>}
                      </div>
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        {[formatDate(event.date), event.category, event.location].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                  </div>

                  <div className="w-full md:w-48">
                    {total > 0 ? (
                      <>
                        <div className="mb-1 flex justify-between text-xs">
                          <span className="text-muted-foreground">Sold, of all seats</span>
                          <span className="font-mono font-semibold">
                            {sold}/{total}
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                          <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                        </div>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onLayout(event)}
                        className="text-sm font-medium text-primary underline-offset-4 hover:underline"
                      >
                        No seats yet · generate
                      </button>
                    )}
                  </div>

                  <div className="w-20 font-mono text-sm font-semibold md:text-right">
                    {event.is_free ? "Free" : formatPrice(event.price, { whole: true })}
                  </div>

                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" className="gap-1.5" onClick={() => onEdit(event)} aria-label={`Edit ${event.title}`}>
                      <Edit className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      onClick={() => (total > 0 ? onSeats(event) : onLayout(event))}
                      aria-label={`Seats for ${event.title}`}
                    >
                      <Armchair className="h-3.5 w-3.5" aria-hidden="true" />
                      Seats
                    </Button>
                    {/* modal={false}: menu items open dialogs, and a modal menu would leave the page unclickable. */}
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <Button size="sm" variant="ghost" className="h-9 w-9 p-0" aria-label={`More actions for ${event.title}`}>
                          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-56">
                        <DropdownMenuItem onSelect={() => navigate(`/admin/bookings?eventId=${event.id}`)}>
                          <Ticket className="mr-2 h-4 w-4" aria-hidden="true" />
                          View bookings
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => onAnalytics(event)}>
                          <BarChart3 className="mr-2 h-4 w-4" aria-hidden="true" />
                          Analytics
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => onExport(event)} disabled={exportLoading === event.id}>
                          <Download className="mr-2 h-4 w-4" aria-hidden="true" />
                          Export bookings CSV
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild>
                          <Link to={`/events/${event.id}`}>
                            <ExternalLink className="mr-2 h-4 w-4" aria-hidden="true" />
                            Open event page
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => onLayout(event)}>
                          <LayoutGrid className="mr-2 h-4 w-4" aria-hidden="true" />
                          Seat layout…
                        </DropdownMenuItem>
                        {!past && (
                          <DropdownMenuItem onSelect={() => onToggleBookings(event)} disabled={bookingToggleLoading === event.id}>
                            {open ? <Lock className="mr-2 h-4 w-4" aria-hidden="true" /> : <Unlock className="mr-2 h-4 w-4" aria-hidden="true" />}
                            {open ? "Close bookings" : "Open bookings"}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem onSelect={() => onDuplicate(event)}>
                          <Copy className="mr-2 h-4 w-4" aria-hidden="true" />
                          Duplicate as draft
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => onReset(event)} disabled={total === 0}>
                          <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />
                          Free all seats…
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => onDelete(event)} className="text-destructive focus:text-destructive">
                          <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                          Delete event…
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
