import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { cn, compareRows, formatPrice } from "@/lib/utils";

/**
 * The original seat grid's look (Front / Back / Balcony, split rows, curved screen), with clearer states.
 * Status is never colour alone: on hold is dashed, booked is faded and struck, yours has a tick.
 */
type SeatState = "available" | "selected" | "reserved" | "booked" | "yours" | "unavailable";
const SEAT_STATES: Record<SeatState, { label: string; speak: string; className: string }> = {
  available: {
    label: "Available",
    speak: "available",
    className: "border-border bg-transparent text-foreground/80 hover:border-primary hover:bg-primary/10 hover:text-foreground",
  },
  selected: {
    label: "Selected",
    speak: "selected",
    className: "border-primary bg-primary text-primary-foreground shadow-[0_0_0_3px_hsl(var(--primary)/0.25)]",
  },
  reserved: {
    // Dashed reads as temporary: a hold expires, a booking doesn't.
    label: "On hold",
    speak: "on hold",
    className: "border-dashed border-warning bg-warning/15 text-warning cursor-not-allowed",
  },
  booked: {
    label: "Booked",
    speak: "booked",
    className: "border-transparent bg-muted-foreground/20 text-muted-foreground line-through cursor-not-allowed",
  },
  yours: {
    label: "Your booking",
    speak: "your booking",
    className: "border-success bg-success/15 text-success cursor-default",
  },
  unavailable: {
    label: "Unavailable",
    speak: "unavailable",
    className: "border-transparent bg-transparent text-muted-foreground/40 cursor-not-allowed [background-image:repeating-linear-gradient(135deg,hsl(var(--muted-foreground)/0.18)_0_2px,transparent_2px_6px)]",
  },
};
const priceText = (p: number) => (p === 0 ? "Free" : formatPrice(p));

export type SeatMapSeat = {
  id: string;
  row: string;
  number: number;
  status: string;
  price: number;
  seat_type?: string;
  booked_by_me?: boolean;
  held_by_me?: boolean;
};

const EMPTY_IDS: readonly string[] = [];

type SeatMapProps<Seat extends SeatMapSeat> = {
  seats: readonly Seat[];
  selectedSeatIds: readonly string[];
  bookedSeatIds?: readonly string[];
  maxSelectable?: number;
  countdown?: string | null;
  className?: string;
  readOnly?: boolean;
  compact?: boolean;
  onActivate: (seat: Seat, state: "available" | "selected") => void;
};

/** Shared presentation only: this component never loads, holds, or books seats. */
export default function SeatMap<Seat extends SeatMapSeat>({
  seats, selectedSeatIds, bookedSeatIds = EMPTY_IDS, maxSelectable, countdown, className, readOnly, compact, onActivate,
}: SeatMapProps<Seat>) {
  const seatsByRow = useMemo(() => {
    const map = new Map<string, Seat[]>();
    for (const seat of seats) {
      if (!map.has(seat.row)) map.set(seat.row, []);
      map.get(seat.row)!.push(seat);
    }
    for (const rowSeats of map.values()) {
      rowSeats.sort((a, b) => a.number - b.number);
    }
    return map;
  }, [seats]);

  const rows = useMemo(() => Array.from(seatsByRow.keys()).sort(compareRows), [seatsByRow]);

  const bookedByMe = (s: Seat) => !!s.booked_by_me || bookedSeatIds.includes(s.id);
  /** One place decides what a seat is. Unknown statuses and blocked seats fail closed. */
  const stateOf = (s: Seat): SeatState => {
    if (bookedByMe(s)) return "yours";
    if (selectedSeatIds.includes(s.id)) return "selected";
    if (s.seat_type === "blocked") return "unavailable";
    if (s.status === "booked") return "booked";
    // My own hold (e.g. after a refresh) is not "on hold by someone else": it stays pickable.
    if (s.status === "reserved" || s.status === "held") return s.held_by_me ? "available" : "reserved";
    return s.status === "available" ? "available" : "unavailable";
  };

  // Seats in reading order, row by row, for arrow-key moves.
  const orderedRows = useMemo(() => rows.map((r) => seatsByRow.get(r) ?? []).filter((r) => r.length > 0), [rows, seatsByRow]);
  // One tab stop for the whole grid (roving tabindex); arrows move between seats.
  const [focusId, setFocusId] = useState<string | null>(null);
  const tabStopId = useMemo(() => {
    const all = orderedRows.flat();
    if (focusId && all.some((s) => s.id === focusId)) return focusId;
    return selectedSeatIds.find((id) => all.some((s) => s.id === id)) ?? all.find((s) => s.status === "available")?.id ?? all[0]?.id ?? null;
  }, [orderedRows, focusId, selectedSeatIds]);
  const gridRef = useRef<HTMLDivElement>(null);
  // On a narrow screen the hall is wider than the card: open it centred on the aisle, and say it scrolls.
  const scrollerRef = useRef<HTMLDivElement>(null);
  const centred = useRef(false);
  const [overflowing, setOverflowing] = useState(false);
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const extra = el.scrollWidth - el.clientWidth;
    setOverflowing(extra > 4);
    if (!centred.current && extra > 4) {
      centred.current = true;
      el.scrollLeft = extra / 2;
    }
  }, [rows]);
  const focusSeat = (id: string) => {
    setFocusId(id);
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-seat="${CSS.escape(id)}"]`)?.focus();
  };
  const onSeatKeyDown = (e: KeyboardEvent<HTMLButtonElement>, seat: Seat) => {
    const r = orderedRows.findIndex((row) => row.some((s) => s.id === seat.id));
    if (r < 0) return;
    const row = orderedRows[r];
    const i = row.findIndex((s) => s.id === seat.id);
    const nearest = (target: Seat[]) =>
      target.reduce((best, s) => (Math.abs(s.number - seat.number) < Math.abs(best.number - seat.number) ? s : best), target[0]);
    let next: Seat | undefined;
    if (e.key === "ArrowRight") next = row[i + 1];
    else if (e.key === "ArrowLeft") next = row[i - 1];
    else if (e.key === "ArrowDown" && orderedRows[r + 1]) next = nearest(orderedRows[r + 1]);
    else if (e.key === "ArrowUp" && orderedRows[r - 1]) next = nearest(orderedRows[r - 1]);
    else if (e.key === "Home") next = row[0];
    else if (e.key === "End") next = row[row.length - 1];
    else return;
    e.preventDefault();
    if (next) focusSeat(next.id);
  };

  const onSeatActivate = (seat: Seat) => {
    setFocusId(seat.id);
    const state = stateOf(seat);
    if (!readOnly && (state === "available" || state === "selected")) onActivate(seat, state);
  };

  // Front / Back / Balcony thirds, as the original layout drew them.
  const third = Math.ceil(rows.length / 3);
  const sections = [
    { name: "Front", rows: rows.slice(0, third), split: false },
    { name: "Back", rows: rows.slice(third, third * 2), split: true },
    { name: "Balcony", rows: rows.slice(third * 2), split: true },
  ].filter((sec) => sec.rows.length > 0);
  const sectionPrice = (sectionRows: string[]) => {
    const prices = sectionRows.flatMap((r) => (seatsByRow.get(r) ?? []).filter((s) => s.seat_type !== "blocked").map((s) => s.price));
    if (prices.length === 0) return null;
    const lo = Math.min(...prices);
    const hi = Math.max(...prices);
    return lo === hi ? priceText(lo) : `${priceText(lo)}–${priceText(hi)}`;
  };

  const renderSeat = (seat: Seat) => {
    const state = stateOf(seat);
    const clickable = !readOnly && (state === "available" || state === "selected");
    const vip = seat.seat_type === "vip";
    const wheelchair = seat.seat_type === "wheelchair";
    const extras = [vip && "VIP", wheelchair && "wheelchair space"].filter(Boolean).join(", ");
    return (
      <button
        key={seat.id}
        type="button"
        data-seat={seat.id}
        tabIndex={seat.id === tabStopId ? 0 : -1}
        aria-pressed={state === "selected"}
        aria-disabled={clickable ? undefined : true}
        aria-label={`Row ${seat.row}, seat ${seat.number}, ${priceText(seat.price)}, ${SEAT_STATES[state].speak}${extras ? `, ${extras}` : ""}`}
        title={`${seat.row}${seat.number} · ${priceText(seat.price)} · ${SEAT_STATES[state].label}${extras ? ` · ${extras}` : ""}`}
        onClick={() => onSeatActivate(seat)}
        onKeyDown={(e) => onSeatKeyDown(e, seat)}
        className={cn("relative flex flex-shrink-0 items-center justify-center rounded-[6px] border font-medium motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
          compact ? "size-8 text-xs min-[360px]:size-9 sm:size-11" : "size-7 text-[9px] sm:size-8 sm:text-[10px]",
          compact ? "transition duration-150 ease-out" : "transition-all duration-200",
          SEAT_STATES[state].className,
          state === "selected" && "scale-110 motion-reduce:scale-100",
        )}
      >
        <span aria-hidden="true" className={cn(!compact && "scale-[0.85] transform tracking-tighter")}>
          {state === "yours" ? "✓" : wheelchair && state === "available" ? "♿" : `${seat.row}${seat.number}`}
        </span>
        {vip && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-seat-premium ring-1 ring-card" />}
      </button>
    );
  };

  const rowLabel = (row: string, trailing = false) => (
    <span aria-hidden="true" className={cn("w-4 flex-shrink-0 text-center font-mono text-[10px] font-semibold text-muted-foreground", compact && trailing && "hidden min-[360px]:inline")}>
      {row}
    </span>
  );
  const renderRow = (row: string, isSplit: boolean) => {
    const sorted = seatsByRow.get(row) || [];
    const halves = isSplit && sorted.length > 4 ? [sorted.slice(0, Math.ceil(sorted.length / 2)), sorted.slice(Math.ceil(sorted.length / 2))] : [sorted];
    return (
      <div key={row} role="group" aria-label={`Row ${row}`} className={cn("mb-3 flex items-center justify-center", compact ? "gap-1 sm:gap-3" : "gap-2 sm:gap-3")}>
        {rowLabel(row)}
        <div className={cn("flex items-center", halves.length > 1 && (compact ? "gap-3 sm:gap-8" : "gap-6 md:gap-12"))}>
          {halves.map((half, i) => (
            <div key={i} className={cn("flex sm:gap-2", compact ? "gap-1" : "gap-1.5")}>
              {half.map(renderSeat)}
            </div>
          ))}
        </div>
        {rowLabel(row, true)}
      </div>
    );
  };

  const legend: SeatState[] = ["available", "selected", "reserved", "booked"];
  if (seats.some((s) => bookedByMe(s))) legend.push("yours");
  if (seats.some((s) => stateOf(s) === "unavailable")) legend.push("unavailable");
  const hasVip = seats.some((s) => s.seat_type === "vip");
  const hasWheelchair = seats.some((s) => s.seat_type === "wheelchair");
  const selectedSeats = selectedSeatIds.map((id) => seats.find((s) => s.id === id)).filter((s): s is Seat => !!s);
  const selectedTotal = selectedSeats.reduce((t, s) => t + s.price, 0);

  const seatLegend = (
    <ul aria-label="Seat legend" className={cn("relative z-10 flex flex-wrap justify-center", compact ? "mb-5 gap-x-3 gap-y-2" : "mt-6 gap-x-6 gap-y-3 border-t border-border pt-6")}>
      {legend.map((key) => (
        <li key={key} className="flex items-center gap-2">
          <span aria-hidden="true" className={`flex h-4 w-4 items-center justify-center rounded-[4px] border text-[9px] ${SEAT_STATES[key].className.replace(/hover:\S+/g, "")}`}>
            {key === "yours" ? "✓" : ""}
          </span>
          <span className="text-xs text-muted-foreground">{SEAT_STATES[key].label}</span>
        </li>
      ))}
      {hasVip && (
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-seat-premium" />
          <span className="text-xs text-muted-foreground">VIP</span>
        </li>
      )}
      {hasWheelchair && (
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className="text-xs">♿</span>
          <span className="text-xs text-muted-foreground">Wheelchair space</span>
        </li>
      )}
    </ul>
  );

  return (
    <div className={cn("mb-12 w-full max-w-5xl mx-auto rounded-3xl p-4 sm:p-6 md:p-10 bg-card border border-border shadow-2xl relative overflow-hidden", className)}>
      {/* Decorative background glows */}
      <div aria-hidden="true" className="absolute top-0 left-1/4 w-96 h-96 bg-primary/10 rounded-full filter blur-[100px] pointer-events-none" />
      <div aria-hidden="true" className="absolute bottom-0 right-1/4 w-96 h-96 bg-primary/5 rounded-full filter blur-[100px] pointer-events-none" />

      {/* Screen side */}
      <div className={cn("relative z-10 flex flex-col items-center", compact ? "mb-4" : "mb-12")}>
        <h2 className={cn("font-display text-xl font-bold text-foreground md:text-2xl", compact ? "mb-4" : "mb-8")}>Select your seat</h2>
        <div className="w-full max-w-[600px] px-4 relative flex flex-col items-center">
          <svg width="100%" height="20" viewBox="0 0 600 20" preserveAspectRatio="none" aria-hidden="true" className="w-full drop-shadow-sm dark:drop-shadow-[0_0_8px_hsl(var(--primary)/0.6)]">
            <path d="M0,20 Q300,0 600,20" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" className="text-primary/60 dark:text-primary/80" />
          </svg>
          <span className="text-[10px] font-semibold text-muted-foreground tracking-[0.3em] mt-4 uppercase">Screen Side</span>
        </div>
      </div>

      {compact && seatLegend}

      {/* Seating area */}
      {overflowing && (
        <p className="relative z-10 mb-3 text-center text-xs text-muted-foreground">Scroll sideways to see every seat</p>
      )}
      <div ref={scrollerRef} className={cn("relative z-10 w-full overflow-x-auto", !compact && "pb-6")}>
        <div ref={gridRef} role="group" aria-label="Seats. Use the arrow keys to move between seats." className={cn("mx-auto flex w-max flex-col items-center sm:px-6", compact ? "px-1" : "px-2")}>
          {sections.map((sec, i) => {
            const price = sectionPrice(sec.rows);
            return (
              <div key={sec.name} className={cn("flex w-full flex-col items-center", i === sections.length - 1 ? "mb-2" : compact ? "mb-4" : "mb-10")}>
                <div className={cn("flex w-full max-w-sm items-center justify-center", compact ? "mb-3" : "mb-5")}>
                  <div className="flex-1 border-b border-border" />
                  <span className="mx-4 text-[10px] font-bold text-muted-foreground uppercase tracking-[0.25em]">
                    {sec.name}
                    {price && <span className="ml-2 font-mono normal-case tracking-normal text-foreground/80">{price}</span>}
                  </span>
                  <div className="flex-1 border-b border-border" />
                </div>
                {sec.rows.map((row) => renderRow(row, sec.split))}
              </div>
            );
          })}
        </div>
      </div>

      {!compact && seatLegend}

      {/* Selection summary */}
      {!compact && <div className="relative z-10 mt-6 text-center text-sm">
        <p role="status" aria-live="polite" className={selectedSeats.length ? "mx-auto max-w-md rounded-2xl border border-border bg-card p-4 shadow-lg" : "sr-only"}>
          {selectedSeats.length > 0 ? (
            <>
              <span className="font-mono font-bold text-foreground">{selectedSeats.length}</span>{" "}
              <span className="text-foreground/90">seat{selectedSeats.length > 1 ? "s" : ""}</span>
              <span className="text-muted-foreground"> · </span>
              <span className="font-mono text-foreground">{selectedSeats.map((s) => `${s.row}${s.number}`).join(", ")}</span>
              <span className="text-muted-foreground"> · </span>
              <span className="font-mono font-bold text-foreground">{priceText(selectedTotal)}</span>
              {maxSelectable != null && <span className="block mt-1 text-xs text-muted-foreground">You can pick up to {maxSelectable}</span>}
            </>
          ) : (
            "No seats selected"
          )}
        </p>
        {/* Held-seat timer: its own element, not a live region, so screen readers aren't read the time every second. */}
        {selectedSeats.length > 0 && countdown && (
          <p className="mt-2 flex items-center justify-center gap-1.5 font-medium text-warning">
            <svg aria-hidden="true" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            Held for{" "}
            <span role="timer" aria-live="off" className="font-mono font-bold text-foreground tabular-nums">
              {countdown}
            </span>
          </p>
        )}
      </div>}
    </div>
  );
}
