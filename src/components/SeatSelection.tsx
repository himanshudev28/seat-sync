import { useState, useEffect, useRef, useMemo, memo } from "react";
import { toast } from "@/components/ui/use-toast";
import { useAuth } from "@/providers/AuthProvider";
import SeatMap, { type SeatMapSeat } from "@/components/SeatMap";

const HOLD_DURATION_MS = 10 * 60 * 1_000;
const POLL_INTERVAL_MS = 5_000;

type Seat = SeatMapSeat & {
  event_id: string;
  created_at: string;
  updated_at: string;
  label?: string | null;
};

type SeatSelectionProps = {
  eventId: string;
  onSeatSelect: (selectedSeats: string[], totalPrice: number) => void;
  /** Seats this user may still pick (event limit minus seats already booked). Sizes "best available"; the
   *  server's hold cap and the booking check remain the enforcement. */
  maxSelectable?: number;
  /** The cheapest seat a buyer can actually get (blocked seats left out), whenever the seat prices change. */
  onMinPrice?: (min: number | null) => void;
};


const SeatSelection = ({ eventId, onSeatSelect, maxSelectable, onMinPrice }: SeatSelectionProps) => {
  const { user } = useAuth();
  const [seats, setSeats] = useState<Seat[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSeatIds, setSelectedSeatIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [userBookedSeats, setUserBookedSeats] = useState<string[]>([]);
  // seatId → hold-expiry timestamp (ms)
  const [holdExpiries, setHoldExpiries] = useState<Map<string, number>>(new Map());
  const [countdown, setCountdown] = useState<string | null>(null);

  // Stable refs so interval/beforeunload closures always read the latest values
  const selectedSeatIdsRef = useRef<string[]>([]);
  const seatsRef = useRef<Seat[]>([]);
  const onSeatSelectRef = useRef(onSeatSelect);
  const lastServerEtag = useRef<string | null>(null);
  const isVisibleRef = useRef(true);
  const pollAbortRef = useRef<AbortController | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const userBookedAbortRef = useRef<AbortController | null>(null);
  const prevEventIdRef = useRef(eventId);
  // Per-seat requests in flight. A seat shows as selected the moment it's clicked, while its HOLD is still in
  // flight, so a second click in that window means "deselect" and runs once the hold settles. A click while a
  // RELEASE is in flight is queued behind it too (re-selecting a seat you just dropped). This replaces the old
  // 100 ms global throttle, which dropped the 2nd+ seat when the map adds "best available" seats together.
  const pendingHolds = useRef<Map<string, Promise<void>>>(new Map());
  const pendingReleases = useRef<Map<string, Promise<void>>>(new Map());
  // Bumped when the map is torn down (event switch, sign-out, unmount) so late hold answers know they're stale.
  const sessionRef = useRef(0);
  selectedSeatIdsRef.current = selectedSeatIds;
  seatsRef.current = seats;
  // keep onSeatSelectRef current every render
  useEffect(() => { onSeatSelectRef.current = onSeatSelect; });

  // Auth rides on the HttpOnly session cookie; only the content type is needed.
  const JSON_HEADERS: Record<string, string> = { "Content-Type": "application/json" };

  // ── normalise MongoDB _id → id ────────────────────────────────────────────────
  const applySeats = (raw: any[]) => {
    const list: Seat[] = raw.map((s) => ({ ...s, id: String(s._id ?? s.id) }));
    // Only update React state if something actually changed — avoids full seat-grid re-render
    // on every poll when seats are idle (common case: no bookings happening)
    const prev = seatsRef.current;
    const hasChanges =
      list.length !== prev.length ||
      list.some((s) => {
        const old = prev.find((p) => p.id === s.id);
        return !old || old.status !== s.status;
      });
    if (hasChanges) {
      setSeats(list);
    }
    return list;
  };

  // ── release specific holds via API ────────────────────────────────────────────
  const releaseHolds = async (seatIds: string[]) => {
    if (!seatIds.length) return;
    try {
      await fetch("/api/seats/release", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ seatIds }),
      });
    } catch (err) {
      console.error("Error releasing holds:", err);
    }
  };

  // ── event switch: drop everything that belonged to the previous event ───────
  useEffect(() => {
    if (prevEventIdRef.current === eventId) return;
    prevEventIdRef.current = eventId;
    // The previous effect's cleanup already aborted its requests and released its holds.
    lastServerEtag.current = null;
    seatsRef.current = [];
    selectedSeatIdsRef.current = [];
    setSeats([]);
    setSelectedSeatIds([]);
    setHoldExpiries(new Map());
    setUserBookedSeats([]);
    setCountdown(null);
    setError(null);
    setLoading(true);
    onSeatSelectRef.current([], 0);
  }, [eventId]);

  // ── mount effect: initial load, polling, page-unload cleanup ─────────────────
  useEffect(() => {
    lastServerEtag.current = null;
    fetchSeats();
    if (user) fetchUserBookedSeats();

    const pollId = setInterval(() => {
      if (isVisibleRef.current) pollSeats();
    }, POLL_INTERVAL_MS);

    // Pause polling when tab is hidden (saves requests + battery)
    const handleVis = () => {
      isVisibleRef.current = !document.hidden;
      // When coming back to tab, do an immediate refresh
      if (!document.hidden) pollSeats();
    };
    document.addEventListener("visibilitychange", handleVis);

    // Use keepalive fetch on tab close so the hold is released even if the
    // component unmounts after the page starts unloading
    const handleUnload = () => {
      const ids = selectedSeatIdsRef.current;
      if (!ids.length) return;
      fetch("/api/seats/release", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ seatIds: ids }),
        keepalive: true,
      }).catch(() => {});
    };
    window.addEventListener("beforeunload", handleUnload);

    return () => {
      sessionRef.current += 1;
      clearInterval(pollId);
      pollAbortRef.current?.abort();
      fetchAbortRef.current?.abort();
      userBookedAbortRef.current?.abort();
      document.removeEventListener("visibilitychange", handleVis);
      window.removeEventListener("beforeunload", handleUnload);
      // Release on SPA navigation away
      releaseHolds(selectedSeatIdsRef.current);
    };
  }, [eventId, user]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── countdown tick + auto-expire held seats ───────────────────────────────────
  useEffect(() => {
    if (holdExpiries.size === 0) {
      setCountdown(null);
      return;
    }
    const tick = () => {
      const earliest = Math.min(...Array.from(holdExpiries.values()));
      const remaining = Math.max(0, earliest - Date.now());
      const mins = Math.floor(remaining / 60_000);
      const secs = Math.floor((remaining % 60_000) / 1_000);
      setCountdown(`${mins}:${secs.toString().padStart(2, "0")}`);

      // Auto-remove expired holds from the selection
      const now = Date.now();
      const expired: string[] = [];
      holdExpiries.forEach((exp, id) => { if (exp <= now) expired.push(id); });
      if (expired.length) {
        setSelectedSeatIds((prev) => {
          const kept = prev.filter((id) => !expired.includes(id));
          const total = seatsRef.current
            .filter((s) => kept.includes(s.id))
            .reduce((sum, s) => sum + s.price, 0);
          onSeatSelectRef.current(kept, total);
          return kept;
        });
        setHoldExpiries((prev) => {
          const next = new Map(prev);
          expired.forEach((id) => next.delete(id));
          return next;
        });
        toast({
          title: "Hold expired",
          description: "Your seat hold has expired. Please re-select your seats.",
          variant: "destructive",
        });
      }
    };
    tick();
    const id = setInterval(tick, 1_000);
    return () => clearInterval(id);
  }, [holdExpiries]);

  const fetchUserBookedSeats = async () => {
    if (!user) return;
    userBookedAbortRef.current?.abort();
    const ctrl = new AbortController();
    userBookedAbortRef.current = ctrl;
    try {
      const res = await fetch(`/api/bookings?userId=${user.id}`, { signal: ctrl.signal });
      if (!res.ok) return;
      const bookings: any[] = await res.json();
      if (ctrl.signal.aborted) return;
      // Cancelled / refunded bookings no longer own their seats.
      const eventBookings = bookings.filter(
        (b) => b.status === "confirmed" && String(b.event?._id ?? b.event_id ?? "") === eventId
      );
      const seatIds = eventBookings
        .flatMap((b) =>
          (b.booking_seats ?? []).map(
            (bs: any) => String(bs.seat?._id ?? bs.seat?.id ?? "")
          )
        )
        .filter(Boolean);
      setUserBookedSeats(seatIds);
    } catch (err) {
      if (ctrl.signal.aborted) return;
      console.error("Error fetching user booked seats:", err);
    }
  };

  // ── poll every 5 s; detect seats stolen from our hold ────────────────────────
  const pollSeats = async () => {
    // Cancel any previous in-flight poll to prevent response pile-up on slow networks
    pollAbortRef.current?.abort();
    const ctrl = new AbortController();
    pollAbortRef.current = ctrl;
    try {
      const res = await fetch(`/api/seats?eventId=${eventId}`, { signal: ctrl.signal });
      if (!res.ok) return;
      // Skip state update if server data hasn't changed
      const etag = res.headers.get('x-seats-etag') || res.headers.get('last-modified');
      if (etag && etag === lastServerEtag.current) return;
      if (etag) lastServerEtag.current = etag;

      const body = await res.json();
      if (ctrl.signal.aborted) return; // event changed or unmounted while reading
      const normalised = applySeats(body);

      const stolen = selectedSeatIdsRef.current.filter((id) => {
        const s = normalised.find((x) => x.id === id);
        return s && s.status === "booked";
      });
      if (stolen.length) {
        setSelectedSeatIds((prev) => {
          const kept = prev.filter((id) => !stolen.includes(id));
          const total = normalised
            .filter((s) => kept.includes(s.id))
            .reduce((sum, s) => sum + s.price, 0);
          onSeatSelectRef.current(kept, total);
          return kept;
        });
        setHoldExpiries((prev) => {
          const next = new Map(prev);
          stolen.forEach((id) => next.delete(id));
          return next;
        });
        toast({
          title: "Seat taken",
          description: `${stolen.length} seat(s) were booked by someone else and removed from your selection.`,
          variant: "destructive",
        });
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return; // expected — previous poll cancelled
      // silent – transient poll failures should not disrupt UX
    }
  };

  const fetchSeats = async () => {
    fetchAbortRef.current?.abort();
    const ctrl = new AbortController();
    fetchAbortRef.current = ctrl;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/seats?eventId=${eventId}`, { signal: ctrl.signal });
      if (!res.ok) throw new Error("Failed to fetch seats");
      const raw: any[] = await res.json();
      if (ctrl.signal.aborted) return;
      applySeats(raw);
    } catch (err: any) {
      if (ctrl.signal.aborted) return; // superseded by another event / unmounted
      console.error("Error fetching seats:", err);
      setError(err.message || "Failed to load seats");
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  };

  // Price of a selection, always from the server's own per-seat prices.
  const totalOf = (ids: string[]) =>
    seatsRef.current.filter((s) => ids.includes(s.id)).reduce((sum, s) => sum + s.price, 0);
  // Several holds can resolve in any order: always build on the latest selection, not this render's copy.
  const commitSelection = (ids: string[]) => {
    selectedSeatIdsRef.current = ids;
    setSelectedSeatIds(ids);
    onSeatSelectRef.current(ids, totalOf(ids));
  };

  // Ask the server to hold a seat that already shows as selected. If it says no, undo the selection.
  const requestHold = async (seat: Seat): Promise<void> => {
    const session = sessionRef.current;
    const stale = () => sessionRef.current !== session;
    const undo = () => commitSelection(selectedSeatIdsRef.current.filter((id) => id !== seat.id));
    try {
      const res = await fetch("/api/seats/hold", {
        method: "POST",
        headers: JSON_HEADERS,
        // The server validates the seats against this event (and rejects past or closed events).
        body: JSON.stringify({ eventId, seatIds: [seat.id] }),
      });
      const data = res.ok ? null : await res.json().catch(() => ({}));
      if (stale()) {
        // The map was torn down meanwhile and released its selection, possibly before this hold landed.
        if (res.ok) void releaseHolds([seat.id]);
        return;
      }

      if (!res.ok) {
        // Already dropped (a poll saw it booked and said so): nothing left to undo or announce.
        if (!selectedSeatIdsRef.current.includes(seat.id)) return;
        undo();
        const message: string = typeof data?.error === "string" ? data.error : "";
        if (res.status === 409 && /at most \d+ seats/i.test(message)) {
          // Hold cap reached: the seat itself is still free, so leave it as it is.
          toast({ title: "Seat limit reached", description: message, variant: "destructive" });
        } else if (res.status === 409) {
          toast({ title: "Seat just taken", description: message || "This seat was just reserved by someone else.", variant: "destructive" });
          // Reflect the new status locally so the seat turns yellow immediately
          setSeats((prev) => prev.map((s) => s.id === seat.id ? { ...s, status: "reserved" } : s));
        } else {
          toast({ title: "Could not hold seat", description: message || "Please try again.", variant: "destructive" });
        }
        return;
      }

      // Hold confirmed: start the countdown.
      setHoldExpiries((prev) => new Map(prev).set(seat.id, Date.now() + HOLD_DURATION_MS));
    } catch (err: any) {
      if (stale() || !selectedSeatIdsRef.current.includes(seat.id)) return;
      undo();
      toast({ title: "Error", description: err.message || "Failed to hold seat", variant: "destructive" });
    }
  };

  const handleSeatClick = async (seat: Seat): Promise<void> => {
    const holding = pendingHolds.current.get(seat.id);
    if (holding) {
      await holding;
      // The hold failed (already undone) or an earlier queued click already dropped the seat.
      if (!selectedSeatIdsRef.current.includes(seat.id)) return;
      const fresh = seatsRef.current.find((s) => s.id === seat.id) ?? seat;
      return handleSeatClick(fresh);
    }
    const releasing = pendingReleases.current.get(seat.id);
    if (releasing) {
      await releasing;
      const fresh = seatsRef.current.find((s) => s.id === seat.id) ?? seat;
      return handleSeatClick(fresh);
    }
    if (userBookedSeats.includes(seat.id)) {
      toast({ title: "Already booked", description: "You've already booked this seat." });
      return;
    }

    const isSelected = selectedSeatIdsRef.current.includes(seat.id);

    if (isSelected) {
      // Deselect → release hold immediately
      commitSelection(selectedSeatIdsRef.current.filter((id) => id !== seat.id));
      setHoldExpiries((prev) => { const n = new Map(prev); n.delete(seat.id); return n; });
      const done = releaseHolds([seat.id]).finally(() => pendingReleases.current.delete(seat.id));
      pendingReleases.current.set(seat.id, done);
      await done;
      // The seat is free again (our hold is gone), whatever the last poll said.
      setSeats((prev) => prev.map((s) => (s.id === seat.id && s.status === "reserved" ? { ...s, status: "available", held_by_me: false } : s)));
      return;
    }

    const mine = seat.status === "reserved" && seat.held_by_me;
    if ((seat.status !== "available" && !mine) || seat.seat_type === "blocked") return;

    if (!user) {
      toast({ title: "Sign in required", description: "Please sign in to select seats.", variant: "destructive" });
      return;
    }

    // Show it as selected now; the server's hold is confirmed in the background (~0.5 s) and undone if refused.
    // Safe: "Book" holds every selected seat again on the server before it books.
    commitSelection([...selectedSeatIdsRef.current, seat.id]);
    const hold = requestHold(seat).finally(() => pendingHolds.current.delete(seat.id));
    pendingHolds.current.set(seat.id, hold);
    await hold;
  };

  const minPrice = useMemo(() => {
    const prices = seats.filter((s) => s.seat_type !== "blocked").map((s) => s.price);
    return prices.length ? Math.min(...prices) : null;
  }, [seats]);
  const onMinPriceRef = useRef(onMinPrice);
  onMinPriceRef.current = onMinPrice;
  useEffect(() => {
    if (!loading) onMinPriceRef.current?.(minPrice);
  }, [minPrice, loading]);

  const onSeatActivate = (seat: Seat, state: "available" | "selected") => {
    if (state === "available" && maxSelectable != null && selectedSeatIdsRef.current.length >= maxSelectable) {
      toast({
        title: "Seat limit reached",
        description: maxSelectable > 0 ? `You can pick up to ${maxSelectable} seat${maxSelectable === 1 ? "" : "s"} for this event.` : "You can't book more seats for this event.",
        variant: "destructive",
      });
      return;
    }
    void handleSeatClick(seat);
  };

  if (loading) {
    return (
      <div role="status" aria-busy="true" className="mx-auto mb-12 w-full max-w-5xl rounded-3xl border border-border bg-card p-6 md:p-10">
        <div className="mx-auto mb-10 h-3 w-2/3 max-w-[600px] animate-pulse rounded-full bg-surface-elevated motion-reduce:animate-none" />
        <div className="mx-auto grid max-w-md grid-cols-10 gap-2" aria-hidden="true">
          {Array.from({ length: 60 }, (_, i) => (
            <div key={i} className="aspect-square animate-pulse rounded-md bg-surface-elevated motion-reduce:animate-none" />
          ))}
        </div>
        <span className="sr-only">Loading seating plan…</span>
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="mx-auto mb-12 max-w-md rounded-3xl border border-destructive/30 bg-card p-8 text-center">
        <p className="font-display text-lg font-semibold text-foreground">We couldn't load the seats</p>
        <p className="mt-1 text-sm text-muted-foreground">{error}</p>
        <button
          onClick={fetchSeats}
          className="mt-5 inline-flex h-11 items-center justify-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          Try again
        </button>
      </div>
    );
  }

  // Seating is the organiser's call. This used to silently POST a 10×9 grid
  // whenever the map came back empty, so the first admin to open the event
  // page created a layout nobody asked for — and the admin's own "Manage
  // Seats" dialog then disagreed with what was in the database.
  if (seats.length === 0) {
    return (
      <div className="text-center py-12 rounded-3xl border border-border bg-card">
        <p className="font-display text-lg font-semibold text-foreground">Seating isn't published for this event yet.</p>
        <p className="text-sm text-muted-foreground mt-1">
          The organiser hasn't set up the seat map. Please check back soon.
        </p>
      </div>
    );
  }

  return (
    <SeatMap
      key={eventId}
      seats={seats}
      selectedSeatIds={selectedSeatIds}
      bookedSeatIds={userBookedSeats}
      maxSelectable={maxSelectable}
      countdown={countdown}
      onActivate={onSeatActivate}
    />
  );
};

export default memo(SeatSelection);
