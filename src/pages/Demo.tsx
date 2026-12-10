import { useEffect, useRef, useState } from "react";
import { CheckCircle2, RotateCcw } from "lucide-react";
import SeatMap, { type SeatMapSeat } from "@/components/SeatMap";
import { Button } from "@/components/ui/button";
import { formatPrice } from "@/lib/utils";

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
  const selectedSeats = SAMPLE_SEATS.filter((seat) => selection.includes(seat.id));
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
  };

  return (
    <div className="mx-auto max-w-6xl px-4 pb-14 pt-7 sm:px-6 sm:pt-12">
      <header className="mb-8 max-w-2xl">
        <span className="inline-flex rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
          Interactive demo
        </span>
        <h1 className="mt-4 font-display text-4xl font-extrabold uppercase tracking-tight text-foreground sm:text-6xl">
          Try SeatSync
        </h1>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground sm:text-lg">
          Pick up to two seats for a sample cinema event. No sign-in, real booking, or payment.
        </p>
      </header>

      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,21rem)] lg:items-start">
        <SeatMap
          className="mb-0"
          seats={SAMPLE_SEATS}
          selectedSeatIds={confirmed ? [] : selection}
          bookedSeatIds={confirmed ? selection : []}
          maxSelectable={SEAT_LIMIT}
          readOnly={confirmed}
          onActivate={activate}
        />

        <section aria-labelledby="demo-summary-title" className="rounded-3xl border border-border bg-card p-5 sm:p-6 lg:sticky lg:top-24">
          <h2 id="demo-summary-title" className="font-display text-2xl font-bold text-foreground">
            Booking preview
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">Sample Cinema · Not a real event</p>
          <dl className="mt-5 space-y-3 border-y border-border py-4 text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted-foreground">Seats</dt>
              <dd className="text-right font-medium">{selectedSeats.map(({ row, number }) => row + number).join(", ") || "None selected"}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-muted-foreground">Demo total</dt>
              <dd className="font-mono text-lg font-bold tabular-nums">{formatPrice(total)}</dd>
            </div>
          </dl>

          {confirmed ? (
            <div className="mt-5 rounded-xl border border-success/30 bg-success/10 p-3.5">
              <h3 ref={confirmation} tabIndex={-1} className="flex items-center gap-2 font-semibold text-foreground">
                <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-success" />
                Demo booking confirmed
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">No ticket was issued and nothing was charged.</p>
            </div>
          ) : (
            <Button
              type="button"
              className="mt-5 w-full"
              disabled={selection.length === 0}
              onClick={() => {
                if (selection.length) {
                  setMessage("");
                  setConfirmed(true);
                }
              }}
            >
              Simulate booking
            </Button>
          )}
          <Button type="button" variant="outline" className="mt-3 w-full" onClick={reset}>
            <RotateCcw aria-hidden="true" className="mr-2 h-4 w-4" />
            Reset demo
          </Button>
          <p aria-live="polite" className={message ? "mt-3 text-sm text-muted-foreground" : "sr-only"}>{message}</p>
        </section>
      </div>
    </div>
  );
}
