import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, RotateCcw, ScanLine, Smartphone, Sparkles, Users } from "lucide-react";
import SeatMap, { type SeatMapSeat } from "@/components/SeatMap";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/use-toast";
import { EventHeader } from "@/components/event/EventHeader";
import { BookingSummary, MobileBookingBar } from "@/components/event/BookingSummary";
import {
  DEFAULT_NAME,
  DEMO_EVENT,
  DEMO_SEATS,
  EMPTY_STATE,
  HOLD_MS,
  SEAT_LIMIT,
  demoTicketData,
  loadDemo,
  newRef,
  saveDemo,
  totalOf,
  type DemoState,
} from "@/components/demo/demoData";
import { formatPrice } from "@/lib/utils";
import { revealRef } from "@/hooks/useReveal";

// The ticket (3D, canvas downloads) is only fetched once something has been booked.
const TicketView = lazy(() => import("@/components/ticket/TicketView"));

/** How long the pretend server takes to confirm a hold, and to book. */
const HOLD_DELAY_MS = 400;
const BOOKING_DELAY_MS = 1200;

/**
 * The real booking flow (event page, seat map, summary, ticket) for a made-up film.
 * Nothing here talks to a server: the state lives in this tab's sessionStorage.
 */
export default function Demo() {
  const [searchParams] = useSearchParams();
  const [state, setState] = useState<DemoState>(() => loadDemo());
  const { holds, ticket } = state;
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const [booking, setBooking] = useState(false);
  const [fresh, setFresh] = useState(false);
  const [message, setMessage] = useState("");
  const [countdown, setCountdown] = useState<string | null>(null);
  const [brokenImage, setBrokenImage] = useState(false);
  const [qr, setQr] = useState("");
  const timers = useRef(new Set<number>());
  const bookingRef = useRef(false);
  const focusConfirmation = useRef(false);

  const selected = useMemo(() => Object.keys(holds), [holds]);

  const later = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.current.delete(id);
      fn();
    }, ms);
    timers.current.add(id);
  }, []);
  const clearTimers = useCallback(() => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current.clear();
  }, []);
  useEffect(() => clearTimers, [clearTimers]);

  useEffect(() => saveDemo(state), [state]);

  // Countdown of the earliest confirmed hold; expired holds leave the selection.
  useEffect(() => {
    const entries = Object.entries(holds);
    if (entries.length === 0) {
      setCountdown(null);
      return;
    }
    const tick = () => {
      const now = Date.now();
      const expired = entries.filter(([, at]) => at <= now).map(([id]) => id);
      if (expired.length) {
        setState((s) => ({ ...s, holds: Object.fromEntries(Object.entries(s.holds).filter(([id]) => !expired.includes(id))) }));
        const text = "Your seat hold has expired. Please re-select your seats.";
        toast({ title: "Hold expired", description: text, variant: "destructive" });
        setMessage(text);
        return;
      }
      const held = entries.filter(([id]) => !pending.has(id)).map(([, at]) => at);
      if (held.length === 0) {
        setCountdown(null);
        return;
      }
      const left = Math.min(...held) - now;
      setCountdown(`${Math.floor(left / 60_000)}:${String(Math.floor((left % 60_000) / 1000)).padStart(2, "0")}`);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [holds, pending]);

  // The QR points back at this page, never at the ticket checker.
  const ref = ticket?.ref;
  useEffect(() => {
    setQr("");
    if (!ref) return;
    let cancelled = false;
    import("qrcode")
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(`${window.location.origin}/demo?ticket=${encodeURIComponent(ref)}`, {
          width: 400,
          margin: 2,
          color: { dark: "#000000", light: "#ffffff" },
        }),
      )
      .then((url) => {
        if (!cancelled) setQr(url);
      })
      .catch((err) => console.error("[Demo] QR error:", err));
    return () => {
      cancelled = true;
    };
  }, [ref]);

  // A booking replaces the page's content, so move to it the way a real navigation would.
  const confirmationRef = useCallback((node: HTMLHeadingElement | null) => {
    if (!node || !focusConfirmation.current) return;
    focusConfirmation.current = false;
    window.scrollTo(0, 0);
    node.focus({ preventScroll: true });
  }, []);

  const onActivate = (seat: SeatMapSeat, seatState: "available" | "selected") => {
    setMessage("");
    if (seatState === "selected") {
      setState((s) => {
        const next = { ...s.holds };
        delete next[seat.id];
        return { ...s, holds: next };
      });
      return;
    }
    if (selected.length >= SEAT_LIMIT) {
      toast({ title: "Seat limit reached", description: `You can pick up to ${SEAT_LIMIT} seats for this event.`, variant: "destructive" });
      return;
    }
    setState((s) => ({ ...s, holds: { ...s.holds, [seat.id]: Date.now() + HOLD_MS } }));
    setPending((p) => new Set(p).add(seat.id));
    later(() => setPending((p) => new Set([...p].filter((id) => id !== seat.id))), HOLD_DELAY_MS);
  };

  const book = () => {
    if (bookingRef.current || selected.length === 0) return;
    bookingRef.current = true;
    setBooking(true);
    const seats = selected;
    later(() => {
      bookingRef.current = false;
      focusConfirmation.current = true;
      setBooking(false);
      setFresh(true);
      setState({ holds: {}, ticket: { ref: newRef(), seats, bookedAt: new Date().toISOString(), name: "" } });
      setMessage("Demo booking confirmed. Your sample ticket is ready.");
    }, BOOKING_DELAY_MS);
  };

  const reset = () => {
    clearTimers();
    bookingRef.current = false;
    focusConfirmation.current = false;
    setBooking(false);
    setFresh(false);
    setPending(new Set());
    setState(EMPTY_STATE);
    setMessage("Demo reset. Pick a seat to start again.");
    window.scrollTo(0, 0);
  };

  const ticketData = useMemo(() => (ticket ? demoTicketData(ticket) : null), [ticket]);
  const scanned = searchParams.has("ticket");
  const priceLabel = formatPrice(Math.min(...DEMO_SEATS.map((s) => s.price)));
  const seatList = ticketData?.seats.map((s) => `${s.row}${s.number}`).join(", ");

  return (
    <div className={ticket ? "pb-20" : "pb-28 lg:pb-8"}>
      <p role="status" className="sr-only">
        {message}
      </p>
      {scanned && (
        <div className="container mx-auto max-w-3xl px-4 pt-4">
          <p role="note" className="rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3 text-center font-semibold text-foreground">
            This is a demo ticket. Not valid for entry.
          </p>
        </div>
      )}

      {ticketData ? (
        <>
          <Suspense
            fallback={
              <div className="container mx-auto max-w-4xl px-4 py-12" aria-busy="true" aria-label="Loading your ticket">
                <Skeleton className="mx-auto mb-12 h-14 w-64 bg-surface-elevated" />
                <Skeleton className="mx-auto h-[340px] w-full max-w-[860px] rounded-3xl bg-surface-elevated" />
              </div>
            }
          >
            <TicketView
              ticket={ticketData}
              qr={qr}
              reveal={fresh}
              back={
                <Link
                  to="/"
                  className="inline-flex items-center gap-2 rounded-full py-2 pr-3 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  Home
                </Link>
              }
              header={
                <>
                  {fresh && (
                    <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-success/30 bg-success/10 px-3 py-1 text-sm font-semibold text-success">
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      Booking confirmed
                    </p>
                  )}
                  <h1
                    id="ticket-title"
                    ref={confirmationRef}
                    tabIndex={-1}
                    className="font-display text-[clamp(3.25rem,10vw,6rem)] font-extrabold uppercase leading-[0.84] text-foreground focus:outline-none"
                  >
                    {fresh ? (
                      <>
                        You're in<span className="text-primary">.</span>
                      </>
                    ) : (
                      "Your ticket"
                    )}
                  </h1>
                  <p className="mx-auto mt-4 max-w-md text-pretty text-muted-foreground md:text-lg">
                    This is a demo ticket: nothing was charged and it is not valid for entry.
                  </p>
                </>
              }
            />
          </Suspense>

          <div className="container mx-auto grid max-w-5xl gap-6 px-4 md:grid-cols-2">
            <section ref={revealRef} aria-labelledby="personalise-title" className="reveal rounded-3xl border border-border bg-card p-6 text-card-foreground md:p-8">
              <h2 id="personalise-title" className="font-display text-2xl font-extrabold uppercase">
                Your details
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">Optional. Printed on your ticket and in downloads.</p>
              <label htmlFor="demo-name" className="mb-1.5 mt-6 block text-sm font-medium text-muted-foreground">
                Name on the ticket
              </label>
              <Input
                id="demo-name"
                value={ticket!.name}
                maxLength={40}
                placeholder={DEFAULT_NAME}
                autoComplete="off"
                className="rounded-xl"
                onChange={(e) => setState((s) => (s.ticket ? { ...s, ticket: { ...s.ticket, name: e.target.value } } : s))}
              />
              <p className="mt-2 text-xs text-muted-foreground">It stays in this browser tab.</p>
            </section>

            <section ref={revealRef} aria-labelledby="door-title" style={{ "--i": 1 } as React.CSSProperties} className="reveal rounded-3xl border border-border bg-card p-6 text-card-foreground md:p-8">
              <h2 id="door-title" className="font-display text-2xl font-extrabold uppercase">
                At the door
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">How it goes with a real ticket. This one will not get you in anywhere.</p>
              <ol className="mt-6 space-y-5">
                {[
                  { icon: Smartphone, title: "Open the ticket", text: "On the page, or from the PNG or PDF you saved. “Show QR at the door” makes the code bigger." },
                  { icon: ScanLine, title: "Get it scanned", text: "Scanning this sample QR only opens this demo." },
                  { icon: Users, title: "Walk in together", text: `One code covers every seat on the booking (${seatList}).` },
                ].map(({ icon: Icon, title, text }) => (
                  <li key={title} className="flex gap-4">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span>
                      <span className="block font-semibold text-foreground">{title}</span>
                      <span className="text-sm text-muted-foreground">{text}</span>
                    </span>
                  </li>
                ))}
              </ol>
              <div className="mt-6 flex flex-wrap gap-3">
                <Button type="button" size="pill" className="gap-2" onClick={reset}>
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Book again
                </Button>
                <Button asChild size="pill" variant="outline">
                  <Link to="/events">Browse real events</Link>
                </Button>
              </div>
            </section>
          </div>
        </>
      ) : (
        <>
          <div className="container mx-auto max-w-7xl px-4 pt-4 sm:pt-6">
            <Button asChild variant="ghost" className="mb-4 h-11 gap-2 px-3">
              <Link to="/events">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to events
              </Link>
            </Button>
            <EventHeader
              badges={
                <>
                  <Badge>{DEMO_EVENT.category}</Badge>
                  <Badge variant="outline" className="border-warning/40 bg-warning/10 text-warning">
                    Demo
                  </Badge>
                </>
              }
              title={DEMO_EVENT.title}
              date={DEMO_EVENT.date}
              location={DEMO_EVENT.location}
              isFree={false}
              priceLabel={priceLabel}
              artwork={brokenImage ? null : DEMO_EVENT.imageUrl}
              artworkAlt={`${DEMO_EVENT.title} at ${DEMO_EVENT.location}`}
              onArtworkError={() => setBrokenImage(true)}
            />

            <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-3">
              <div className="min-w-0 lg:col-span-2">
                <div ref={revealRef} className="reveal mb-6">
                  <h2 className="font-display text-card-title mb-3">About this event</h2>
                  <p className="leading-relaxed text-muted-foreground">{DEMO_EVENT.description}</p>
                  <p className="mt-3 text-sm text-muted-foreground">
                    The film and the venue are made up, so you can try the whole booking. No account, no payment.
                  </p>
                </div>
                <Separator className="my-6" />
                <h2 id="seat-selection" className="font-display text-card-title mb-4 scroll-mt-24">
                  Select Your Seats
                </h2>
                <div className="seat-stage">
                <SeatMap
                  seats={DEMO_SEATS}
                  selectedSeatIds={selected}
                  maxSelectable={SEAT_LIMIT}
                  countdown={countdown}
                  readOnly={booking}
                  onActivate={onActivate}
                />
                </div>
              </div>
              <div className="lg:col-span-1">
                <BookingSummary
                  isFree={false}
                  priceLabel={priceLabel}
                  selectedCount={selected.length}
                  total={totalOf(selected)}
                  maxSeats={SEAT_LIMIT}
                  loading={booking}
                  onBook={book}
                  footnote="Demo booking: nothing is charged."
                />
              </div>
            </div>
          </div>
          <MobileBookingBar isFree={false} priceLabel={priceLabel} />
        </>
      )}
    </div>
  );
}
