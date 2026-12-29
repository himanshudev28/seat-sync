import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { revealRef } from "@/hooks/useReveal";

export function DemoCallout() {
  return (
    <section aria-labelledby="demo-callout-title" className="overflow-x-clip py-12 md:py-20">
      <div className="container mx-auto max-w-6xl px-4">
        <div ref={revealRef} className="reveal reveal-deep">
          <div className="lp-ticket-shadow flex flex-col text-primary-foreground md:flex-row">
            <div className="lp-ticket-body relative flex-1 rounded-t-2xl bg-primary p-7 sm:p-10 md:rounded-l-2xl md:rounded-tr-none md:p-14">
              <h2 id="demo-callout-title" className="font-display text-[clamp(2.75rem,7vw,5.25rem)] font-extrabold uppercase leading-[0.9]">
                Pick a seat
              </h2>
              <p className="mt-4 max-w-md text-pretty leading-relaxed md:text-lg">
                Pick cinema seats, book them and get a sample QR ticket. No account or payment.
              </p>
              <Link
                to="/demo"
                className="mt-6 inline-flex min-h-12 items-center gap-3 rounded-full bg-[hsl(var(--lp-ink))] px-5 font-semibold text-[hsl(var(--lp-ink-fg))] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--lp-ink))] focus-visible:ring-offset-2 focus-visible:ring-offset-primary"
              >
                Try a demo booking <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            <div aria-hidden="true" className="lp-stub lp-perf flex h-[132px] shrink-0 items-center justify-center rounded-b-2xl bg-primary md:h-auto md:w-[210px] md:rounded-r-2xl md:rounded-bl-none">
              <div className="lp-barcode h-12 w-32 md:h-24 md:w-28" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
