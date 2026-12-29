import type { ReactNode } from "react";
import { Calendar, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { imageUrl, imageSrcSet } from "@/lib/img";
import { formatEventDate, scrollToSeats } from "./formatEventDate";

type EventHeaderProps = {
  badges: ReactNode;
  title: string;
  date: string;
  location: string;
  isFree: boolean;
  priceLabel: string;
  /** Event artwork, or null when there is none (or it failed to load). */
  artwork: string | null;
  artworkAlt: string;
  onArtworkError: () => void;
};

/** The card at the top of an event page. Shared by real events and /demo. */
export function EventHeader({ badges, title, date, location, isFree, priceLabel, artwork, artworkAlt, onArtworkError }: EventHeaderProps) {
  return (
    <section
      aria-labelledby="event-title"
      className={cn(
        "flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 text-card-foreground sm:p-8",
        artwork && "lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-center lg:gap-10",
      )}
    >
      <div className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center gap-2">{badges}</div>
        <h1 id="event-title" className="font-display text-section mb-4 text-balance">
          {title}
        </h1>
        <ul className={cn("flex flex-col gap-2 text-muted-foreground", !artwork && "sm:flex-row sm:flex-wrap sm:gap-x-6")}>
          <li className="flex items-center gap-2">
            <Calendar className="h-4 w-4 flex-shrink-0 text-primary" aria-hidden="true" />
            <span>{formatEventDate(date)}</span>
          </li>
          <li className="flex items-center gap-2">
            <MapPin className="h-4 w-4 flex-shrink-0 text-primary" aria-hidden="true" />
            <span>{location}</span>
          </li>
        </ul>
        <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
          <div>
            <p className="font-mono text-data-lg text-primary">
              {!isFree && <span className="font-sans text-sm font-normal text-muted-foreground">from </span>}
              {priceLabel}
            </p>
            {!isFree && <p className="text-sm text-muted-foreground">per ticket</p>}
          </div>
          <Button type="button" className="hidden lg:inline-flex" onClick={scrollToSeats}>
            Select seats
          </Button>
        </div>
      </div>
      {artwork && (
        <div className="hero-art rounded-xl shadow-[0_30px_60px_-35px_rgb(0_0_0/0.6)]">
          <div className="overflow-hidden rounded-xl">
            <img
              src={imageUrl(artwork, 960)}
              srcSet={imageSrcSet(artwork, [640, 960, 1280])}
              sizes="(min-width: 1280px) 640px, (min-width: 1024px) 50vw, 100vw"
              alt={artworkAlt}
              width={960}
              height={540}
              decoding="async"
              referrerPolicy="no-referrer"
              className="aspect-video h-auto w-full object-cover"
              onError={onArtworkError}
            />
          </div>
        </div>
      )}
    </section>
  );
}
