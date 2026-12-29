import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/use-toast";
import type { AdminEvent } from "./common";
import type { ConfirmRequest } from "./SeatLayoutDialog";
import { displayOrder } from "./seatOrder";

type Seat = { _id?: string; id?: string; row: string; number: number; status: string; seat_type: string };
type Action = "book" | "vip" | "wheelchair" | "standard" | "blocked" | "available";

const idOf = (s: Seat) => (s._id ?? s.id)!;

const AVAILABLE = "bg-success/10 border-success/40 text-success";
const LOOKS = [
  { label: "Available", cls: AVAILABLE },
  { label: "Booked (struck through)", cls: "bg-destructive/10 border-destructive/40 text-destructive line-through" },
  { label: "Reserved", cls: "bg-warning/10 border-warning/40 text-warning" },
  { label: "VIP", cls: "bg-accent border-primary/40 text-accent-foreground" },
  { label: "Blocked (dashed)", cls: "bg-muted border-dashed border-muted-foreground text-muted-foreground" },
  { label: "Selected", cls: "bg-primary border-primary text-primary-foreground" },
];

function look(s: Seat, selected: boolean) {
  if (selected) return LOOKS[5].cls;
  if (s.status === "booked") return LOOKS[1].cls;
  if (s.seat_type === "vip") return LOOKS[3].cls;
  if (s.seat_type === "wheelchair") return "bg-seat-standard/15 border-seat-standard/50 text-foreground";
  if (s.seat_type === "blocked") return LOOKS[4].cls;
  if (s.status === "reserved") return LOOKS[2].cls;
  return AVAILABLE;
}

type Props = { open: boolean; event: AdminEvent; onClose: () => void; onChanged: () => void; onConfirm: (request: ConfirmRequest) => void };

export default function SeatControlDialog({ open, event, onClose, onChanged, onConfirm }: Props) {
  const [seatCtrlSeats, setSeatCtrlSeats] = useState<Seat[]>([]);
  const [seatCtrlSelected, setSeatCtrlSelected] = useState<string[]>([]);
  const [seatCtrlLoading, setSeatCtrlLoading] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [dragStartSeat, setDragStartSeat] = useState<string | null>(null);
  const [seatCtrlAction, setSeatCtrlAction] = useState<Action>("vip");
  const [seatCtrlUserEmail, setSeatCtrlUserEmail] = useState("");
  const [seatCtrlNote, setSeatCtrlNote] = useState("");

  const openSeatControl = useCallback(async () => {
    setSeatCtrlSelected([]);
    setSeatCtrlAction("vip");
    setSeatCtrlUserEmail("");
    setSeatCtrlNote("");
    setSeatCtrlLoading(true);
    try {
      const res = await fetch(`/api/seats?eventId=${event.id}`, {
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load seats");
      setSeatCtrlSeats(Array.isArray(data) ? data : data.seats ?? []);
    } catch (caught) {
      const err = caught as Error;
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSeatCtrlLoading(false);
    }
  }, [event.id]);

  const toggleSeatCtrlSelect = (seatId: string, isDrag = false) => {
    if (isDrag && !isDragging) return;
    setSeatCtrlSelected((prev) => {
      if (isDrag && dragStartSeat) {
        const ordered = displayOrder(seatCtrlSeats);
        const seatIdx = ordered.findIndex((s) => (s._id ?? s.id) === seatId);
        const startIdx = ordered.findIndex((s) => (s._id ?? s.id) === dragStartSeat);
        if (seatIdx !== -1 && startIdx !== -1) {
          const min = Math.min(seatIdx, startIdx);
          const max = Math.max(seatIdx, startIdx);
          const newSelection = ordered.slice(min, max + 1).map((s) => s._id ?? s.id);
          return [...new Set([...prev, ...newSelection])];
        }
      }
      return prev.includes(seatId) ? prev.filter((id) => id !== seatId) : [...prev, seatId];
    });
  };

  const handleSeatMouseDown = (seatId: string) => {
    setIsDragging(true);
    setDragStartSeat(seatId);
    toggleSeatCtrlSelect(seatId);
  };

  const handleSeatMouseEnter = (seatId: string) => {
    if (isDragging && dragStartSeat) {
      toggleSeatCtrlSelect(seatId, true);
    }
  };

  useEffect(() => {
    const handleMouseUp = () => {
      setIsDragging(false);
      setDragStartSeat(null);
    };
    document.addEventListener("mouseup", handleMouseUp);
    return () => document.removeEventListener("mouseup", handleMouseUp);
  }, [isDragging, dragStartSeat]);

  const executeSeatCtrlAction = async () => {
    if (!seatCtrlSelected.length) return;
    setSeatCtrlLoading(true);
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    try {
      if (seatCtrlAction === "book") {
        const res = await fetch("/api/admin/booking", {
          method: "POST",
          headers,
          body: JSON.stringify({
            eventId: event.id,
            seatIds: seatCtrlSelected,
            targetUserEmail: seatCtrlUserEmail || undefined,
            booking_note: seatCtrlNote || "Admin VIP/manual booking",
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to book seats");
        toast({ title: "Booked!", description: `${data.seats_booked} seat(s) booked successfully.` });
      } else {
        // No type on a reset: the server then keeps VIP and wheelchair seats as they are.
        const seat_type = seatCtrlAction === "available" ? undefined : seatCtrlAction;
        const res = await fetch("/api/admin/seat-type", {
          method: "PATCH",
          headers,
          body: JSON.stringify({
            seatIds: seatCtrlSelected,
            seat_type,
            forceStatus: seatCtrlAction === "available" ? "available" : undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to update seats");
        if (seatCtrlAction === "available" && data.cancelledBookings > 0) {
          toast({
            title: "✅ Seats Reset",
            description: `${data.modified} seat(s) freed. ${data.cancelledBookings} booking(s) cancelled and removed from user's tickets.`,
          });
        } else {
          toast({ title: "Updated!", description: `${data.modified} seat(s) marked as ${seatCtrlAction}.` });
        }
      }
      setSeatCtrlSelected([]);
      await openSeatControl();
      onChanged();
    } catch (caught) {
      const err = caught as Error;
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setSeatCtrlLoading(false);
    }
  };

  useEffect(() => {
    void openSeatControl();
  }, [openSeatControl]);

  // Rows for display only; selection and dragging work on the list as the server sends it.
  const byRow = new Map<string, Seat[]>();
  displayOrder(seatCtrlSeats).forEach((s) => byRow.set(s.row, [...(byRow.get(s.row) ?? []), s]));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-4xl grid-cols-[minmax(0,1fr)] overflow-y-auto">
        <DialogHeader className="px-8 sm:pl-0">
          <DialogTitle>Seat Control — {event.title}</DialogTitle>
          <DialogDescription>
            Click seats to select. Use the action panel to book, mark VIP/Blocked, or reset.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-3">
          <div className="md:col-span-2 md:max-h-[55vh] md:overflow-auto">
            {seatCtrlLoading ? (
              <p role="status" className="py-8 text-center text-muted-foreground">Loading seats…</p>
            ) : seatCtrlSeats.length === 0 ? (
              <p className="py-8 text-center text-muted-foreground">No seats found. Generate seats first.</p>
            ) : (
              <div>
                <div className="mb-3 flex flex-wrap gap-2 text-xs">
                  {LOOKS.map(({ label, cls }) => (
                    <span key={label} className={`rounded border px-2 py-0.5 font-medium ${cls}`}>{label}</span>
                  ))}
                </div>
                <div className="max-h-[45vh] overflow-auto pb-2 md:max-h-none">
                  {[...byRow].map(([row, items]) => (
                    <div key={row} className="mb-1 flex items-start gap-1">
                      <span className="w-6 shrink-0 text-xs font-bold leading-7">{row}</span>
                      <div className="flex gap-1">
                        {items.map((s) => {
                          const isSelected = seatCtrlSelected.includes(idOf(s));
                          return (
                            <button
                              key={idOf(s)}
                              type="button"
                              aria-pressed={isSelected}
                              aria-label={`Seat ${s.row}${s.number}, ${s.seat_type}, ${s.status}`}
                              title={`${s.row}${s.number} — ${s.seat_type} / ${s.status}`}
                              onMouseDown={() => handleSeatMouseDown(idOf(s))}
                              onMouseEnter={() => handleSeatMouseEnter(idOf(s))}
                              // Enter and Space arrive as a click with no mouse button behind it. A mouse
                              // or tap click has already toggled on mousedown, so it is ignored here.
                              onClick={(e) => e.detail === 0 && toggleSeatCtrlSelect(idOf(s))}
                              className={`h-7 min-w-7 shrink-0 select-none rounded border px-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 ${look(s, isSelected)}`}
                            >
                              {s.seat_type === "wheelchair" ? <span aria-hidden="true">♿</span> : null}
                              {s.number}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-3 self-start rounded-lg border p-3">
            <p className="text-sm font-semibold" aria-live="polite">
              {seatCtrlSelected.length} seat{seatCtrlSelected.length !== 1 ? "s" : ""} selected
            </p>
            <div>
              <label htmlFor="seat-action" className="mb-1 block text-xs font-medium">Action</label>
              <select id="seat-action" value={seatCtrlAction} onChange={(e) => setSeatCtrlAction(e.target.value as Action)} className="h-9 w-full rounded border bg-background px-2 text-sm">
                <option value="book">Book for User</option>
                <option value="vip">Mark as VIP</option>
                <option value="wheelchair">Mark as Wheelchair space</option>
                <option value="standard">Mark as Standard</option>
                <option value="blocked">Mark as Blocked</option>
                <option value="available">Reset to Available</option>
              </select>
            </div>
            {seatCtrlAction === "book" && (
              <>
                <div>
                  <label htmlFor="seat-email" className="mb-1 block text-xs font-medium">User Email (leave blank = admin)</label>
                  <Input id="seat-email" type="email" value={seatCtrlUserEmail} onChange={(e) => setSeatCtrlUserEmail(e.target.value)} placeholder="user@example.com" className="text-sm" />
                </div>
                <div>
                  <label htmlFor="seat-note" className="mb-1 block text-xs font-medium">Note (optional)</label>
                  <Input id="seat-note" value={seatCtrlNote} onChange={(e) => setSeatCtrlNote(e.target.value)} placeholder="VIP guest, speaker, etc." className="text-sm" />
                </div>
              </>
            )}
            <Button className="w-full" onClick={() => {
                if (seatCtrlAction !== "available") return void executeSeatCtrlAction();
                const booked = seatCtrlSeats.filter((s) => s.status === "booked" && seatCtrlSelected.includes(idOf(s))).length;
                onConfirm({
                  title: `Reset ${seatCtrlSelected.length} seat${seatCtrlSelected.length === 1 ? "" : "s"} to available?`,
                  description:
                    booked === 0
                      ? "None of the selected seats are booked."
                      : booked === 1
                        ? "1 of the selected seats is booked. Its booking loses that seat, and is cancelled if it has no seats left."
                        : `${booked} of the selected seats are booked. Their bookings lose only the seats being reset, and a booking with no seats left is cancelled.`,
                  confirmLabel: "Reset seats",
                  run: executeSeatCtrlAction,
                });
              }} disabled={!seatCtrlSelected.length || seatCtrlLoading}>
              {seatCtrlLoading ? "Processing…" : "Execute Action"}
            </Button>
            {seatCtrlSelected.length > 0 && (
              <Button variant="outline" size="sm" className="w-full" onClick={() => setSeatCtrlSelected([])}>
                Clear Selection
              </Button>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
