import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { formatPrice } from "@/lib/utils";
import { scrollToSeats } from "./formatEventDate";

type BookingSummaryProps = {
  isFree: boolean;
  priceLabel: string;
  selectedCount: number;
  alreadyBooked?: number;
  total: number;
  maxSeats: number;
  loading: boolean;
  onBook: () => void;
  /** Small print under the button. */
  footnote?: ReactNode;
};

export function BookingSummary({ isFree, priceLabel, selectedCount, alreadyBooked = 0, total, maxSeats, loading, onBook, footnote }: BookingSummaryProps) {
  return (
    <Card className="sticky top-24 border-border shadow-xl">
      <CardContent className="p-6">
        <h2 className="text-xl font-bold mb-4">Booking Summary</h2>
        {/* Seat prices vary by row, so the event price is a starting price; the total below is
            the sum of the seats actually picked (from the seat map). */}
        <div className="flex justify-between mb-2">
          <span>{isFree ? "Price" : "Tickets from"}</span>
          <span className="font-mono">{priceLabel}</span>
        </div>
        {!isFree && <p className="mb-2 -mt-1 text-xs text-muted-foreground">Price depends on the row you pick.</p>}
        <div className="flex justify-between mb-2">
          <span>Selected seats</span>
          <span>{selectedCount}</span>
        </div>
        {alreadyBooked > 0 && (
          <div className="flex justify-between mb-2 text-warning">
            <span>Already booked</span>
            <span>{alreadyBooked} seats</span>
          </div>
        )}
        <Separator className="my-4" />
        <div className="flex justify-between mb-6 font-bold">
          <span>Total</span>
          <span className="font-mono">{isFree ? "Free" : formatPrice(total)}</span>
        </div>
        {maxSeats > 0 && <p className="text-xs mb-4 text-muted-foreground">You can book up to {maxSeats} seats for this event.</p>}
        <Button className="w-full" size="lg" disabled={selectedCount === 0 || loading} onClick={onBook}>
          {loading ? "Processing..." : isFree ? "Reserve Now" : "Book Now"}
        </Button>
        {footnote && <p className="text-xs text-center mt-2 text-muted-foreground">{footnote}</p>}
      </CardContent>
    </Card>
  );
}

/** Phones and tablets: the price and a way to the seats stay on screen. */
export function MobileBookingBar({ isFree, priceLabel }: { isFree: boolean; priceLabel: string }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-glass px-4 py-3 backdrop-blur-xl lg:hidden">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="font-mono text-data text-primary">
            {!isFree && <span className="font-sans text-sm font-normal text-muted-foreground">from </span>}
            {priceLabel}
          </p>
          {!isFree && <p className="text-xs text-muted-foreground">per ticket</p>}
        </div>
        <Button type="button" className="h-12 rounded-full px-8 font-semibold" onClick={scrollToSeats}>
          Select Seats
        </Button>
      </div>
    </div>
  );
}
