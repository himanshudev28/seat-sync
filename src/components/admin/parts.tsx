import { ChevronLeft, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BOOKING_STATUS } from "./common";

/** Icon and word, so the status never rests on colour alone. */
export function StatusBadge({ status }: { status: string }) {
  const s = BOOKING_STATUS[status as keyof typeof BOOKING_STATUS];
  if (!s) return <Badge variant="outline">{status}</Badge>;
  return (
    <Badge variant="outline" className={`gap-1 ${s.tone}`}>
      <s.Icon className="h-3 w-3" aria-hidden="true" />
      {s.label}
    </Badge>
  );
}

export function LoadError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-xl border border-destructive/40 p-6 text-center">
      <p className="font-medium">Couldn't load {what}.</p>
      <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

/** Previous / next for the 50-per-page lists the admin APIs return. */
export function Pager({ page, total, onPage }: { page: number; total: number; onPage: (p: number) => void }) {
  if (total <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-end gap-2 text-sm">
      <span className="mr-2 text-muted-foreground">
        Page {page} of {total}
      </span>
      <Button size="sm" variant="outline" onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Previous page">
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <Button size="sm" variant="outline" onClick={() => onPage(page + 1)} disabled={page >= total} aria-label="Next page">
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  );
}
