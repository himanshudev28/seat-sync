import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";

export function DemoCallout() {
  return (
    <section aria-labelledby="demo-callout-title" className="py-12 md:py-20">
      <div className="container mx-auto max-w-6xl px-4">
        <div className="lp-ticket-shadow">
          <div className="lp-ticket relative flex flex-col overflow-hidden rounded-2xl bg-primary text-primary-foreground md:flex-row">
            <div className="relative flex-1 p-7 sm:p-10 md:p-14">
              <h2 id="demo-callout-title" className="font-display text-[clamp(2.75rem,7vw,5.25rem)] font-extrabold uppercase leading-[0.9]">
                Pick a seat
              </h2>
              <p className="mt-4 max-w-md text-pretty leading-relaxed md:text-lg">
                Explore a sample cinema, compare seats and simulate a booking. No account needed.
              </p>
              <Link
                to="/demo"
                className="mt-6 inline-flex min-h-12 items-center gap-3 rounded-full bg-[hsl(var(--lp-ink))] px-5 font-semibold text-[hsl(var(--lp-ink-fg))] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--lp-ink))] focus-visible:ring-offset-2 focus-visible:ring-offset-primary"
              >
                Try the seat map <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            <div aria-hidden="true" className="lp-perf flex h-[132px] items-center justify-center md:h-auto md:w-[210px]">
              <div className="lp-barcode h-12 w-32 md:h-24 md:w-28" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
