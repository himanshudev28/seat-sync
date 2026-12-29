import { CheckCircle2, Clock, RotateCcw, XCircle } from "lucide-react";

/** Events come straight from the API and carry many optional fields. */
export type AdminEvent = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const formatDate = (value: string) =>
  new Date(value).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export const errorText = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong");

/** GET/POST helper: a non-JSON error page still ends in a readable message. */
export async function api<T>(url: string, init?: RequestInit, fallback = "Request failed"): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) throw new Error(data?.error || fallback);
  return data as T;
}

export const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const BOOKING_STATUS = {
  confirmed: { label: "Confirmed", Icon: CheckCircle2, tone: "text-success", bar: "bg-success" },
  pending: { label: "Pending", Icon: Clock, tone: "text-warning", bar: "bg-warning" },
  cancelled: { label: "Cancelled", Icon: XCircle, tone: "text-destructive", bar: "bg-destructive" },
  refunded: { label: "Refunded", Icon: RotateCcw, tone: "text-muted-foreground", bar: "bg-muted-foreground" },
} as const;
