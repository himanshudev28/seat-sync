import { useEffect, useRef, useState } from "react";
import { CheckCircle2, RotateCcw } from "lucide-react";
import SeatMap, { type SeatMapSeat } from "@/components/SeatMap";
import { Button } from "@/components/ui/button";
import { cn, formatPrice } from "@/lib/utils";

const SEAT_LIMIT = 2;
const SAMPLE_SEATS: SeatMapSeat[] = ["A", "B", "C", "D", "E", "F"].flatMap((row, index) =>
  Array.from({ length: 6 }, (_, i) => {
    const number = i + 1;
    const label = row + number;
    return {
      id: "demo-" + label,
      row,
      number,
      price: [300, 220, 480][Math.floor(index / 2)],
      status: ["A2", "A5", "C4", "F3"].includes(label) ? "booked" : ["B5", "D1"].includes(label) ? "reserved" : "available",
    };
  }),
);

export default function Demo() {
  const [selection, setSelection] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState("");
  const confirmation = useRef<HTMLHeadingElement>(null);
  const layout = useRef<HTMLDivElement>(null);
  const selectedSeats = SAMPLE_SEATS.filter((seat) => selection.includes(seat.id));
  const seatLabels = selectedSeats.map(({ row, number }) => row + number).join(", ");
  const total = selectedSeats.reduce((sum, seat) => sum + seat.price, 0);

  useEffect(() => {
    if (confirmed) confirmation.current?.focus();
  }, [confirmed]);

  const activate = (seat: SeatMapSeat) => {
    if (confirmed) return;
    if (selection.includes(seat.id)) {
      setSelection(selection.filter((id) => id !== seat.id));
    } else if (selection.length < SEAT_LIMIT) {
      setSelection([...selection, seat.id]);
    } else {
      setMessage("You can pick up to two seats. Remove one to choose a different seat.");
      return;
    }
    setMessage("");
  };

  const reset = () => {
    setSelection([]);
    setConfirmed(false);
    setMessage("Demo reset. Pick a seat to start again.");
    layout.current?.querySelector<HTMLButtonElement>('[data-seat][tabindex="0"]')?.focus();
  };

  return (
    <div className={cn("mx-auto max-w-6xl px-4 pt-5 sm:px-6 sm:pt-10 lg:pb-14", confirmed ? "pb-[calc(15rem+env(safe-area-inset-bottom))]" : "pb-[calc(8rem+env(safe-area-inset-bottom))]")}>
      <header className="mb-5 max-w-2xl sm:mb-7">
        <h1 className="font-display text-4xl font-extrabold uppercase tracking-tight text-foreground sm:text-6xl">
          Try SeatSync
        </h1>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground sm:text-lg">
          Pick up to two cinema seats and simulate a booking. No account needed.
        </p>
      </header>

      <div ref={layout} className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,21rem)] lg:items-start">
        <SeatMap
          className="mb-0 p-3 sm:p-6 md:p-10"
          seats={SAMPLE_SEATS}
          selectedSeatIds={confirmed ? [] : selection}
          bookedSeatIds={confirmed ? selection : []}
          maxSelectable={SEAT_LIMIT}
          compact
          readOnly={confirmed}
          onActivate={activate}
        />

        <section
          aria-labelledby="demo-summary-title"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:sticky lg:inset-x-auto lg:bottom-auto lg:top-24 lg:rounded-2xl lg:border lg:p-6"
        >
          <h2 id="demo-summary-title" className="sr-only lg:not-sr-only lg:font-display lg:text-2xl lg:font-bold">
            Booking preview
          </h2>
          <p className="hidden text-sm text-muted-foreground lg:mt-1 lg:block">Sample cinema</p>

          <div className="flex items-center justify-between gap-2 lg:block">
            <dl aria-live="polite" className="min-w-0 lg:mt-5 lg:space-y-3 lg:border-y lg:border-border lg:py-4">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <dt className="sr-only lg:not-sr-only lg:text-muted-foreground">Seats</dt>
                <dd className="font-medium">{seatLabels || "Pick a seat"}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <dt className="sr-only lg:not-sr-only lg:text-muted-foreground">Demo total</dt>
                <dd className="font-mono font-bold tabular-nums lg:text-lg">{formatPrice(total)}</dd>
              </div>
            </dl>
            {!confirmed && (
              <div className="flex shrink-0 gap-2 lg:mt-5 lg:flex-col">
                <Button
                  type="button"
                  className="h-11 px-3 sm:px-5"
                  disabled={selection.length === 0}
                  onClick={() => {
                    setMessage("");
                    setConfirmed(true);
                  }}
                >
                  Simulate booking
                </Button>
                <Button type="button" variant="outline" className="h-11 w-11 p-0 lg:w-full lg:px-4" onClick={reset}>
                  <RotateCcw aria-hidden="true" className="h-4 w-4 lg:mr-2" />
                  <span className="sr-only lg:not-sr-only">Reset demo</span>
                </Button>
              </div>
            )}
          </div>

          {confirmed && (
            <div className="mt-3 rounded-xl border border-success/30 bg-success/10 p-3 lg:mt-5">
              <h3 ref={confirmation} tabIndex={-1} className="flex items-center gap-2 font-semibold text-foreground">
                <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-success" />
                Demo booking confirmed
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">No ticket was issued and nothing was charged.</p>
              <Button type="button" variant="outline" className="mt-3 h-11 w-full" onClick={reset}>
                <RotateCcw aria-hidden="true" className="mr-2 h-4 w-4" />
                Reset demo
              </Button>
            </div>
          )}
          <p aria-live="polite" className={message ? "mt-3 text-sm text-muted-foreground" : "sr-only"}>{message}</p>
        </section>
      </div>
    </div>
  );
}
