import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, ScanLine, Ticket } from "lucide-react";
import { BookingsTab, type BookingRow } from "@/components/admin/BookingsTab";
import type { AdminEvent } from "@/components/admin/common";
import { LoadError } from "@/components/admin/parts";
import { EventsTab, type EventFilter } from "@/components/admin/EventsTab";
import { HomepageCuration } from "@/components/admin/HomepageCuration";
import type { ConfirmRequest, SeatFormMemory } from "@/components/admin/SeatLayoutDialog";
import { useServerSearch } from "@/components/admin/search";
import type { Stats } from "@/components/admin/stats";
import { UsersTab, type UserRow } from "@/components/admin/UsersTab";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/components/ui/use-toast";
import { useAuth } from "@/providers/AuthProvider";

// Charts and the heavy dialogs load when first needed.
const Overview = lazy(() => import("@/components/admin/overview/Overview"));
const EventFormDialog = lazy(() => import("@/components/admin/EventFormDialog"));
const SeatLayoutDialog = lazy(() => import("@/components/admin/SeatLayoutDialog"));
const SeatControlDialog = lazy(() => import("@/components/admin/SeatControlDialog"));
const AnalyticsDialog = lazy(() => import("@/components/admin/AnalyticsDialog"));
const BanDialog = lazy(() => import("@/components/admin/UserDialogs").then((m) => ({ default: m.BanDialog })));
const UserDialog = lazy(() => import("@/components/admin/UserDialogs").then((m) => ({ default: m.UserDialog })));

/**
 * A dialog that stays mounted while it animates shut, and starts afresh on every open
 * (`key` changes, so the dialog's own state is rebuilt from `value`).
 */
function useDialog<T>() {
  const [state, setState] = useState<{ value: T; open: boolean; key: number } | null>(null);
  return {
    state,
    show: (value: T) => setState((s) => ({ value, open: true, key: (s?.key ?? 0) + 1 })),
    close: () => setState((s) => s && { ...s, open: false }),
  };
}

export default function AdminDashboard() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  // Dashboard-wide stats (true totals, not paginated)
  const [stats, setStats] = useState<Stats | null>(null);
  const [exportLoading, setExportLoading] = useState<string | null>(null);
  const [exportUsersLoading, setExportUsersLoading] = useState(false);
  const [homepageToggleLoading, setHomepageToggleLoading] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [bookingToggleLoading, setBookingToggleLoading] = useState<string | null>(null);
  const [checkInLoading, setCheckInLoading] = useState<string | null>(null);
  const [bookingsPage, setBookingsPage] = useState(1);
  const [bookingsTotalPages, setBookingsTotalPages] = useState(1);
  // Newest first page, for the overview: stays put while the Bookings tab pages or searches.
  const [latestBookings, setLatestBookings] = useState<BookingRow[]>();
  const [usersPage, setUsersPage] = useState(1);
  const [usersTotalPages, setUsersTotalPages] = useState(1);
  // Tab filters live here so they survive switching tabs.
  const [eventFilter, setEventFilter] = useState<EventFilter>("all");
  const [eventSearch, setEventSearch] = useState("");
  const [bookingSearch, setBookingSearch] = useState("");
  const [userSearch, setUserSearch] = useState("");
  // For display only: the lists stay as they were when a fetch fails, but the screen says so.
  const [eventsState, setEventsState] = useState<"loading" | "ready" | "error">("loading");
  const [bookingsError, setBookingsError] = useState(false);
  const [usersError, setUsersError] = useState(false);

  const eventForm = useDialog<AdminEvent | null>();
  const seatLayout = useDialog<AdminEvent>();
  const seatControl = useDialog<AdminEvent>();
  const banDialog = useDialog<UserRow>();
  const userDialog = useDialog<UserRow>();
  // The non-theatre seat form keeps what was typed between openings.
  const [seatFormMemory] = useState<SeatFormMemory>(() => ({ rows: ["A", "B", "C"], seatsPerRow: 15, previewVisible: true }));

  // Analytics is in the URL, so the Overview's sell-through rows can link to it.
  const analyticsId = params.get("analytics");
  const setAnalytics = (id: string | null) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (id) next.set("analytics", id);
      else next.delete("analytics");
      return next;
    }, { replace: true });

  // One confirm dialog for every destructive action (replaces window.confirm).
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  // The last request stays on screen while the dialog animates closed (no empty flash).
  const [shownConfirm, setShownConfirm] = useState<ConfirmRequest | null>(null);
  useEffect(() => {
    if (confirmRequest) setShownConfirm(confirmRequest);
  }, [confirmRequest]);

  // <RequireAdmin> (App.tsx) only renders this page for a signed-in admin, using the session from
  // useAuth(). The page used to re-check /api/auth/me itself and read `data.is_admin`, which broke when /me
  // started answering { user: {...} } and bounced every admin to "/".
  useEffect(() => {
    if (!user) return;
    // Fire all four initial requests in parallel.
    void Promise.allSettled([fetchEvents(), fetchBookings(), fetchUsers(), fetchStats()]);
  }, [user]);

  const fetchStats = async () => {
    try {
      const res = await fetch("/api/admin/stats", {
      });
      // Swallowing this silently is how the whole dashboard sat at zero for so
      // long — /api/admin/stats 404'd because the route was never registered
      // in api/index.ts, and every tile just rendered its `?? 0` fallback.
      if (!res.ok) {
        console.error("Error fetching stats:", res.status, await res.text().catch(() => ""));
        return;
      }
      setStats(await res.json());
    } catch (err) {
      console.error("Error fetching stats:", err);
    }
  };

  const fetchEvents = async () => {
    try {
      console.log("Fetching events for admin dashboard");
      // ?fresh=true opts out of the 60s public Cache-Control. The browser
      // cache keys on the URL alone, so without it a re-fetch right after
      // generating seats replayed the pre-generation seat counts.
      const response = await fetch("/api/events?fresh=true&include=past", {
      });
      if (!response.ok) {
        console.error("Error fetching events:", response.status);
        setEventsState("error");
        toast({
          title: "Error",
          description: "Failed to load events",
          variant: "destructive",
        });
        return;
      }
      const data = await response.json();
      console.log("Events fetched:", data);
      // Normalise _id → id for all JSX references to event.id
      setEvents(data.map((e: AdminEvent) => ({ ...e, id: e._id ?? e.id })));
      setEventsState("ready");
    } catch (err) {
      console.error("Exception in fetchEvents:", err);
      setEventsState("error");
    }
  };

  /** Re-reads the newest bookings without moving the Bookings tab off its page. */
  const fetchLatestBookings = async () => {
    const response = await fetch("/api/bookings/admin?page=1").catch(() => null);
    const result = response?.ok ? await response.json().catch(() => null) : null;
    if (result) setLatestBookings(result.data || result);
  };

  const fetchBookings = async (page = 1) => {
    try {
      const response = await fetch(`/api/bookings/admin?page=${page}`, {
      });
      if (!response.ok) {
        console.error("Error fetching bookings:", response.status);
        setBookingsError(true);
        return;
      }
      const result = await response.json();
      setBookings(result.data || result);
      if (page === 1) setLatestBookings(result.data || result);
      setBookingsError(false);
      if (result.pagination) {
        setBookingsPage(result.pagination.page);
        setBookingsTotalPages(result.pagination.totalPages);
      }
    } catch (err) {
      console.error("Error fetching bookings:", err);
      setBookingsError(true);
      toast({
        title: "Error",
        description: "Failed to load bookings data",
        variant: "destructive",
      });
    }
  };

  const fetchUsers = async (page = 1) => {
    try {
      const response = await fetch(`/api/auth/users?page=${page}`, {
      });
      if (!response.ok) {
        console.error("Error fetching users:", response.status);
        setUsersError(true);
        return;
      }
      const result = await response.json();
      setUsers(result.data || result);
      setUsersError(false);
      if (result.pagination) {
        setUsersPage(result.pagination.page);
        setUsersTotalPages(result.pagination.totalPages);
      }
    } catch (err) {
      console.error("Error fetching users:", err);
      setUsersError(true);
      toast({
        title: "Error",
        description: "Failed to load users data",
        variant: "destructive",
      });
    }
  };

  // Function to export bookings as CSV
  const exportBookingsCSV = async (eventId: string, eventTitle: string) => {
    if (!user) return;
    
    setExportLoading(eventId);
    
    try {
      const response = await fetch(`/api/bookings/export?eventId=${eventId}`, {
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || "Failed to export bookings");
      }

      // API returns the CSV directly as a blob
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.style.display = "none";
      a.href = url;
      a.download = `${eventTitle}-bookings.csv`;

      document.body.appendChild(a);
      a.click();

      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      toast({
        title: "Success",
        description: "Bookings exported successfully",
      });
    } catch (caught) {
      const error = caught as Error;
      console.error("Error exporting bookings:", error);
      toast({
        title: "Export Failed",
        description: error.message || "Could not export bookings",
        variant: "destructive",
      });
    } finally {
      setExportLoading(null);
    }
  };

  // Confirmation happens in the shared dialog (see askDelete) before this runs.
  const deleteEvent = async (eventId: string) => {
    setActionLoading(eventId);
    try {
      const response = await fetch(`/api/events/${eventId}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Failed to delete event");
      }
      
      toast({
        title: "Success",
        description: "Event deleted successfully",
      });
      
      fetchEvents();
      fetchBookings();
      refreshSearch();
      void fetchStats();
      void queryClient.invalidateQueries({ queryKey: ["events"] });
      void queryClient.invalidateQueries({ queryKey: ["event", eventId] });
    } catch (caught) {
      const error = caught as Error;
      console.error("Error deleting event:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to delete event",
        variant: "destructive",
      });
    } finally {
      setActionLoading(null);
    }
  };

  const updateBookingStatus = async (bookingId: string, status: string) => {
    setActionLoading(bookingId);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      const response = await fetch("/api/bookings/status", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ bookingId, status }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Failed to update booking");
      toast({ title: "Updated", description: `Booking marked as ${status}` });
      fetchBookings(bookingsPage);
      if (bookingsPage !== 1) void fetchLatestBookings();
      refreshSearch();
      void fetchStats();
    } catch (caught) {
      const error = caught as Error;
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setActionLoading(null);
    }
  };

  /** Cancelling and refunding release the seats and cannot be undone, so they ask first. */
  const changeBookingStatus = (bookingId: string, status: string) => {
    if (status !== "cancelled" && status !== "refunded") return void updateBookingStatus(bookingId, status);
    // After this key press: opened during it, the same Enter would press the dialog's "Keep it".
    setTimeout(
      () =>
        setConfirmRequest({
          title: status === "refunded" ? "Mark this booking refunded?" : "Cancel this booking?",
          description:
            "Its seats go back on sale and the ticket stops working. The booking cannot be restored." +
            (status === "refunded" ? " No money is moved; refund the customer separately." : ""),
          confirmLabel: status === "refunded" ? "Mark refunded" : "Cancel booking",
          run: () => updateBookingStatus(bookingId, status),
        }),
      0,
    );
  };

  const toggleAdminRole = async (userId: string, makeAdmin: boolean) => {
    setActionLoading(userId);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      const response = await fetch("/api/auth/update-role", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ userId, is_admin: makeAdmin }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Failed to update role");
      toast({
        title: "Success",
        description: makeAdmin ? "User promoted to admin" : "Admin role removed",
      });
      fetchUsers(usersPage);
      refreshSearch();
    } catch (caught) {
      const error = caught as Error;
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setActionLoading(null);
    }
  };

  const duplicateEvent = async (event: AdminEvent) => {
    setActionLoading(event.id + "-dup");
    try {
      const { id, _id, __v, created_at, updated_at, createdAt, updatedAt, ...eventData } = event;
      const newEvent = {
        ...eventData,
        title: `${event.title} (Copy)`,
        is_published: false,
        // A copy starts off the home page: copying these used to sneak a third spotlight past the cap.
        is_featured: false,
        is_spotlight: false,
        date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        created_by: user?.id,
      };
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      const response = await fetch("/api/events", {
        method: "POST",
        headers,
        body: JSON.stringify(newEvent),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Failed to duplicate event");
      toast({ title: "Duplicated", description: "Event copied as draft" });
      fetchEvents();
    } catch (caught) {
      const error = caught as Error;
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setActionLoading(null);
    }
  };

  const resetEventSeats = async (eventId: string, eventTitle: string) => {
    // Confirmed in the shared dialog before this runs.
    setActionLoading(eventId + "-reset");
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      const response = await fetch("/api/seats/reset", {
        method: "POST",
        headers,
        body: JSON.stringify({ eventId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Failed to reset seats");
      toast({ title: "Reset", description: `${result.seatsReset} seats for "${eventTitle}" are available again` });
      fetchBookings();
      refreshSearch();
      void fetchEvents();
      void fetchStats();
    } catch (caught) {
      const error = caught as Error;
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setActionLoading(null);
    }
  };

  const toggleCheckIn = async (bookingId: string, currentVal: boolean) => {
    setCheckInLoading(bookingId);
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    try {
      const res = await fetch("/api/admin/checkin", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ bookingId, checked_in: !currentVal }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update check-in");
      toast({ title: !currentVal ? "Checked In ✓" : "Check-in Removed", description: `Booking ${bookingId.slice(-8).toUpperCase()} updated.` });
      setBookings((prev) =>
        prev.map((b) => (b.id === bookingId ? { ...b, checked_in: !currentVal } : b))
      );
      refreshSearch();
    } catch (caught) {
      const err = caught as Error;
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setCheckInLoading(null);
    }
  };

  const exportUsersCSV = async () => {
    setExportUsersLoading(true);
    try {
      const res = await fetch("/api/admin/export-users", {
      });
      if (!res.ok) throw new Error("Export failed");
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "users-export.csv";
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      toast({ title: "Exported!", description: "User database downloaded as CSV." });
    } catch (caught) {
      const err = caught as Error;
      toast({ title: "Export Failed", description: err.message, variant: "destructive" });
    } finally {
      setExportUsersLoading(false);
    }
  };

  const banUserFromEvent = async (eventId: string, userId: string) => {
    try {
      const res = await fetch("/api/admin/event-control", {
        method: "PATCH",
        headers: { "Content-Type": "application/json",  },
        body: JSON.stringify({ eventId, action: "ban_user", userId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to ban user");
      toast({ title: "Banned", description: "User banned from this event" });
      fetchEvents();
      return true;
    } catch (caught) {
      const err = caught as Error;
      toast({ title: "Error", description: err.message, variant: "destructive" });
      return false;
    }
  };

  const unbanUserFromEvent = async (eventId: string, userId: string) => {
    try {
      const res = await fetch("/api/admin/event-control", {
        method: "PATCH",
        headers: { "Content-Type": "application/json",  },
        body: JSON.stringify({ eventId, action: "unban_user", userId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to unban user");
      toast({ title: "Unbanned", description: "User unbanned from this event" });
      fetchEvents();
    } catch (caught) {
      const err = caught as Error;
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
  };

  const toggleBookings = async (event: AdminEvent) => {
    setBookingToggleLoading(event.id);
    try {
      const res = await fetch("/api/admin/event-control", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId: event.id, action: "toggle_bookings" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to toggle bookings");
      setEvents((prev) => prev.map((e) => (e.id === event.id ? { ...e, is_bookings_open: data.is_bookings_open } : e)));
      toast({
        title: data.is_bookings_open ? "Bookings opened" : "Bookings closed",
        description: data.is_bookings_open ? "People can book seats again." : "No new bookings until you reopen.",
      });
    } catch (caught) {
      const err = caught as Error;
      toast({ title: "Error", description: err.message, variant: "destructive" });
      fetchEvents();
    } finally {
      setBookingToggleLoading(null);
    }
  };

  const askDelete = (event: AdminEvent) =>
    setConfirmRequest({
      title: `Delete "${event.title}"?`,
      description: "Its seats and every booking for it are deleted too. This can't be undone.",
      confirmLabel: "Delete event",
      run: () => deleteEvent(event.id),
    });

  const askReset = (event: AdminEvent) =>
    setConfirmRequest({
      title: `Free every seat for "${event.title}"?`,
      description: "All seats become available and all bookings for this event are cancelled. This can't be undone.",
      confirmLabel: "Reset seats",
      run: () => resetEventSeats(event.id, event.title),
    });

  /**
   * Toggle whether an event appears in the home page's featured grid or as one
   * of the two hero spotlight cards. The server owns the 2-card spotlight cap
   * and returns 409 when it's reached, so the message comes straight from it.
   */
  const toggleHomepageFlag = async (eventId: string, flag: "featured" | "spotlight") => {
    setHomepageToggleLoading(`${eventId}:${flag}`);
    try {
      const res = await fetch("/api/admin/event-control", {
        method: "PATCH",
        headers: { "Content-Type": "application/json",  },
        body: JSON.stringify({ eventId, action: flag === "featured" ? "toggle_featured" : "toggle_spotlight" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update the home page");
      setEvents((prev) =>
        prev.map((e) =>
          e.id === eventId
            ? { ...e, is_featured: data.is_featured, is_spotlight: data.is_spotlight }
            : e
        )
      );
    } catch (caught) {
      const err = caught as Error;
      toast({ title: "Home page not updated", description: err.message, variant: "destructive" });
    } finally {
      setHomepageToggleLoading(null);
    }
  };

  const bookingResults = useServerSearch<BookingRow>("bookings", "/api/bookings/admin", bookingSearch);
  const userResults = useServerSearch<UserRow>("users", "/api/auth/users", userSearch);
  /** Search results are their own lists: re-read them after a change. */
  const refreshSearch = () => void queryClient.invalidateQueries({ queryKey: ["admin-search"] });

  const counter = (n: number | undefined) => (
    <span aria-hidden="true" className="ml-1.5 tabular-nums opacity-70">{n}</span>
  );
  const whenEventsLoaded = (node: ReactNode) =>
    eventsState === "error" && !events.length ? (
      <LoadError what="events" onRetry={() => void fetchEvents()} />
    ) : eventsState === "loading" ? (
      <p role="status" className="py-12 text-center text-muted-foreground">Loading events…</p>
    ) : (
      node
    );

  return (
    <div className="container mx-auto max-w-7xl px-4 py-8">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="font-display text-[clamp(2.75rem,6vw,4.25rem)] font-extrabold uppercase leading-[0.85]">
            Admin <span className="text-primary">dashboard</span>
          </h1>
          <p className="mt-3 text-muted-foreground">Events, seats, bookings and people in one place.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" className="gap-2">
            <Link to="/scan">
              <ScanLine className="h-4 w-4" aria-hidden="true" />
              Scan tickets
            </Link>
          </Button>
          <Button asChild variant="outline" className="gap-2">
            <Link to="/admin/bookings">
              <Ticket className="h-4 w-4" aria-hidden="true" />
              Manage bookings
            </Link>
          </Button>
          <Button onClick={() => eventForm.show(null)} className="gap-2">
            <Plus className="h-4 w-4" aria-hidden="true" />
            New event
          </Button>
        </div>
      </div>

      <Tabs defaultValue="overview" className="w-full">
        <TabsList className="mb-6 h-auto max-w-full flex-wrap justify-start rounded-[1.375rem]">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="events">Events {counter(stats?.events.total ?? (eventsState === "ready" ? events.length : undefined))}</TabsTrigger>
          <TabsTrigger value="homepage">Home page</TabsTrigger>
          <TabsTrigger value="bookings">Bookings {counter(stats?.bookings.total)}</TabsTrigger>
          <TabsTrigger value="users">Users {counter(stats?.users.total)}</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <Suspense fallback={<p role="status" className="py-12 text-center text-muted-foreground">Loading analytics…</p>}>
            {/* The page of bookings the Bookings tab currently holds, as before. */}
            <Overview recent={{ data: latestBookings, isError: bookingsError && !latestBookings, refetch: () => void fetchBookings() }} />
          </Suspense>
        </TabsContent>

        <TabsContent value="events">
          {whenEventsLoaded(
            <EventsTab
              events={events}
              filter={eventFilter}
              onFilter={setEventFilter}
              search={eventSearch}
              onSearch={setEventSearch}
              actionLoading={actionLoading}
              bookingToggleLoading={bookingToggleLoading}
              exportLoading={exportLoading}
              onCreate={() => eventForm.show(null)}
              onEdit={eventForm.show}
              onSeats={(e) => ((e.total_seats || 0) > 0 ? seatControl.show(e) : seatLayout.show(e))}
              onLayout={seatLayout.show}
              onAnalytics={(e) => setAnalytics(e.id)}
              onExport={(e) => void exportBookingsCSV(e.id, e.title)}
              onToggleBookings={(e) => void toggleBookings(e)}
              onDuplicate={(e) => void duplicateEvent(e)}
              onReset={askReset}
              onDelete={askDelete}
            />,
          )}
        </TabsContent>

        <TabsContent value="homepage">
          {whenEventsLoaded(<HomepageCuration events={events} onToggle={toggleHomepageFlag} pendingId={homepageToggleLoading} />)}
        </TabsContent>

        <TabsContent value="bookings">
          <BookingsTab
            {...(bookingResults.active
              ? { rows: bookingResults.rows, failed: bookingResults.failed, page: bookingResults.page, totalPages: bookingResults.totalPages, onPage: bookingResults.setPage, onRetry: bookingResults.retry }
              : { rows: bookings, failed: bookingsError && !bookings.length, page: bookingsPage, totalPages: bookingsTotalPages, onPage: (p: number) => void fetchBookings(p), onRetry: () => void fetchBookings(bookingsPage) })}
            search={bookingSearch}
            onSearch={setBookingSearch}
            totals={stats?.bookings}
            pendingId={actionLoading}
            checkInId={checkInLoading}
            onStatus={changeBookingStatus}
            onCheckIn={toggleCheckIn}
          />
        </TabsContent>

        <TabsContent value="users">
          <UsersTab
            {...(userResults.active
              ? { rows: userResults.rows, failed: userResults.failed, page: userResults.page, totalPages: userResults.totalPages, onPage: userResults.setPage, onRetry: userResults.retry }
              : { rows: users, failed: usersError && !users.length, page: usersPage, totalPages: usersTotalPages, onPage: (p: number) => void fetchUsers(p), onRetry: () => void fetchUsers() })}
            search={userSearch}
            onSearch={setUserSearch}
            onRefresh={() => {
              void fetchUsers();
              refreshSearch();
            }}
            totals={stats?.users}
            currentUserId={user?.id}
            pendingId={actionLoading}
            exporting={exportUsersLoading}
            onExport={() => void exportUsersCSV()}
            onBans={banDialog.show}
            onRole={toggleAdminRole}
            onView={userDialog.show}
          />
        </TabsContent>
      </Tabs>

      <Suspense fallback={null}>
        {eventForm.state && (
          <EventFormDialog
            key={`eventForm-${eventForm.state.key}`}
            open={eventForm.state.open}
            event={eventForm.state.value}
            events={events}
            onClose={eventForm.close}
            onSaved={() => {
              void fetchEvents();
              void fetchStats();
            }}
          />
        )}
        {seatLayout.state && (
          <SeatLayoutDialog
            key={`seatLayout-${seatLayout.state.key}`}
            open={seatLayout.state.open}
            event={seatLayout.state.value}
            onClose={seatLayout.close}
            memory={seatFormMemory}
            onSaved={async () => {
              // Without this the events table kept the seat counts from before the regeneration.
              await fetchEvents();
              void fetchStats();
            }}
            onConfirm={setConfirmRequest}
          />
        )}
        {seatControl.state && (
          <SeatControlDialog key={`seatControl-${seatControl.state.key}`} open={seatControl.state.open} event={seatControl.state.value} onClose={seatControl.close} onConfirm={setConfirmRequest}
          onChanged={() => {
            refreshSearch();
            void fetchBookings();
            // Booking or blocking seats moves the "Sold" tally behind the dialog.
            void fetchEvents();
            void fetchStats();
          }} />
        )}
        {analyticsId && (
          <AnalyticsDialog eventId={analyticsId} title={events.find((e) => e.id === analyticsId)?.title ?? ""} onClose={() => setAnalytics(null)} />
        )}
        {banDialog.state && (
          <BanDialog
            key={`banDialog-${banDialog.state.key}`}
            open={banDialog.state.open}
            user={banDialog.state.value}
            events={events}
            onClose={banDialog.close}
            onBan={banUserFromEvent}
            onUnban={unbanUserFromEvent}
          />
        )}
        {userDialog.state && <UserDialog key={`userDialog-${userDialog.state.key}`} open={userDialog.state.open} user={userDialog.state.value} onClose={userDialog.close} />}
      </Suspense>

      {/* Shared confirmation for destructive actions */}
      <AlertDialog
        open={!!confirmRequest}
        onOpenChange={(open) => {
          if (!open && !confirmBusy) setConfirmRequest(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{shownConfirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{shownConfirm?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={confirmBusy}>Keep it</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={confirmBusy}
              onClick={async (e) => {
                e.preventDefault(); // stay open (and busy) until the action finishes
                if (!confirmRequest) return;
                setConfirmBusy(true);
                try {
                  await confirmRequest.run();
                } catch (err) {
                  toast({ title: "Error", description: (err as Error)?.message || "Something went wrong", variant: "destructive" });
                } finally {
                  setConfirmBusy(false);
                  setConfirmRequest(null);
                }
              }}
            >
              {confirmBusy ? "Working…" : shownConfirm?.confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
