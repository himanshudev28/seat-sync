import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { niceMax } from "../stats";

export function ChartCard({ title, note, action, children, className }: { title: string; note?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={`min-w-0 ${className ?? ""}`}>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0 p-4 sm:p-5">
        <div>
          <h2 className="text-base font-semibold">{title}</h2>
          {note && <p className="text-xs text-muted-foreground">{note}</p>}
        </div>
        {action}
      </CardHeader>
      <CardContent className="p-4 pt-0 sm:p-5 sm:pt-0">{children}</CardContent>
    </Card>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>;

export type BarItem = { key: string; label: ReactNode; value: number; display: string; href?: string };

/** Horizontal bars with the whole name above each: the list is its own text equivalent. */
export function BarList({ items, max }: { items: BarItem[]; max?: number }) {
  const top = max ?? Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className="space-y-3">
      {items.map((i) => (
        <li key={i.key}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            {i.href ? (
              <Link to={i.href} className="min-w-0 break-words underline-offset-4 hover:underline focus-visible:underline">
                {i.label}
              </Link>
            ) : (
              <span className="min-w-0 break-words">{i.label}</span>
            )}
            <span className="shrink-0 font-semibold tabular-nums">{i.display}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-r bg-muted" aria-hidden="true">
            <div className="h-full rounded-r bg-[hsl(var(--data))]" style={{ width: `${Math.min(100, (i.value / top) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export type Column = { key: string; label: string; tick: string; value: number; display: string };

/**
 * Plain columns: one per day or hour, nothing smoothed. Point, tap or focus and use the arrow keys
 * to read a column; the table underneath carries every value.
 */
export function ColumnChart({ columns, label, format, unit }: { columns: Column[]; label: string; format: (n: number) => string; unit: string }) {
  const [active, setActive] = useState<number | null>(null);
  const max = niceMax(Math.max(...columns.map((c) => c.value), 0));
  const last = columns.length - 1;
  const ticks = new Set([0, Math.round(last / 3), Math.round((2 * last) / 3), last]);
  const shown = active === null ? null : columns[active];

  const onKey = (e: KeyboardEvent) => {
    const from = active ?? last;
    const next =
      e.key === "ArrowLeft" ? from - 1 : e.key === "ArrowRight" ? from + 1 : e.key === "Home" ? 0 : e.key === "End" ? last : null;
    if (next === null) return;
    e.preventDefault();
    setActive(Math.max(0, Math.min(last, next)));
  };

  return (
    <div>
      <div className="flex gap-2">
        <div className="flex h-44 flex-col justify-between text-right text-[11px] leading-none text-muted-foreground tabular-nums" aria-hidden="true">
          <span>{format(max)}</span>
          <span>{format(max / 2)}</span>
          <span>{format(0)}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div
            role="group"
            tabIndex={0}
            aria-label={`${label}. Use left and right arrows to read values.`}
            className="relative flex h-44 items-stretch gap-px rounded-sm border-b border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-0.5"
            onKeyDown={onKey}
            onFocus={() => setActive((a) => a ?? last)}
            onBlur={() => setActive(null)}
            onPointerLeave={(e) => e.pointerType === "mouse" && setActive(null)}
          >
            <span className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-border" />
            <span className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-border" />
            {columns.map((c, i) => (
              <div key={c.key} className="relative flex min-w-0 flex-1 items-end justify-center" onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)}>
                <div
                  className={`w-full max-w-6 rounded-t bg-[hsl(var(--data))] ${active === null || active === i ? "" : "opacity-40"}`}
                  style={{ height: `${(c.value / max) * 100}%`, minHeight: c.value > 0 ? 2 : 0 }}
                />
              </div>
            ))}
            {shown && (
              <div
                className="pointer-events-none absolute -top-2 z-10 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-xs shadow-md"
                style={{ left: `${((active! + 0.5) / columns.length) * 100}%`, transform: `translate(-${((active! + 0.5) / columns.length) * 100}%, -100%)` }}
              >
                <span className="font-semibold">{shown.display}</span>
                <span className="text-muted-foreground"> · {shown.label}</span>
              </div>
            )}
          </div>
          <div className="relative mt-1 h-4 text-[11px] text-muted-foreground" aria-hidden="true">
            {[...ticks].map((i) => (
              <span key={i} className="absolute whitespace-nowrap" style={{ left: `${((i + 0.5) / columns.length) * 100}%`, transform: `translateX(-${((i + 0.5) / columns.length) * 100}%)` }}>
                {columns[i]?.tick}
              </span>
            ))}
          </div>
        </div>
      </div>
      <p className="sr-only" aria-live="polite">{shown ? `${shown.label}: ${shown.display}` : ""}</p>
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer py-1 text-muted-foreground">Show as table</summary>
        <div className="mt-2 max-h-56 overflow-auto rounded-md border">
          <table className="w-full">
            <caption className="sr-only">{label}</caption>
            <thead>
              <tr className="text-left">
                <th className="px-2 py-1">When</th>
                <th className="px-2 py-1 text-right">{unit}</th>
              </tr>
            </thead>
            <tbody>
              {columns.map((c) => (
                <tr key={c.key} className="border-t border-border">
                  <td className="px-2 py-1">{c.label}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{c.display}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
