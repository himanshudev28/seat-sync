import { useEffect, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/use-toast";
import { formatPrice } from "@/lib/utils";
import { errorText, type AdminEvent } from "./common";

/**
 * The seat layout an admin used last, so "Generate seats" for a new event starts
 * from it. Falls back to 15 rows × 16 seats, the layout the live events use.
 */
const LAST_LAYOUT_KEY = "seatsync:last-seat-layout";
function lastSeatLayout(): { rows: number; columns: number } {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_LAYOUT_KEY) || "null");
    if (v && v.rows > 0 && v.columns > 0) return { rows: Number(v.rows), columns: Number(v.columns) };
  } catch {
    /* storage blocked: use the default */
  }
  return { rows: 15, columns: 16 };
}

/** Price step between seat tiers; the same rule as server/seatPricing.ts (front cheapest). */
const tierStep = (base: number) => (base > 0 ? Math.max(10, Math.round((base * 0.25) / 10) * 10) : 0);

export type ConfirmRequest = {
  title: string;
  description: string;
  confirmLabel: string;
  run: () => Promise<void> | void;
};

/** Fields of the non-theatre form that persist between openings. */
export type SeatFormMemory = { rows: string[]; seatsPerRow: number; previewVisible: boolean };

type Props = {
  memory: SeatFormMemory;
  open: boolean;
  event: AdminEvent;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onConfirm: (request: ConfirmRequest) => void;
};

export default function SeatLayoutDialog({ memory, open, event, onClose, onSaved, onConfirm }: Props) {
  // An event's own layout first; a new event starts from the layout used last.
  const [last] = useState(lastSeatLayout);
  const selectedEventTitle: string = event.title;
  const [rows, setRows] = useState<string[]>(memory.rows);
  const [seatsPerRow, setSeatsPerRow] = useState(memory.seatsPerRow);
  const [seatPrice, setSeatPrice] = useState<string>(event.price.toString());
  const [customLayout, setCustomLayout] = useState(true);
  const [numberOfRows, setNumberOfRows] = useState<number>(event.seat_rows > 0 ? event.seat_rows : last.rows);
  const [numberOfColumns, setNumberOfColumns] = useState<number>(event.seat_columns > 0 ? event.seat_columns : last.columns);
  const [previewVisible, setPreviewVisible] = useState(memory.previewVisible);
  // What the database currently holds, so the dialog can say what exists before what it will create.
  const existingSeatCount: number = event.total_seats ?? 0;
  const existingSoldCount: number = event.sold_seats ?? 0;
  const [generatingSeats, setGeneratingSeats] = useState(false);

  useEffect(() => {
    Object.assign(memory, { rows, seatsPerRow, previewVisible });
  }, [memory, rows, seatsPerRow, previewVisible]);

  const generateRowLetters = (count: number) => {
    const letters = [];
    for (let i = 0; i < count; i++) {
      // Generate row letters (A, B, C, ..., Z, AA, AB, ...)
      if (i < 26) {
        letters.push(String.fromCharCode(65 + i));
      } else {
        const first = String.fromCharCode(65 + Math.floor((i - 26) / 26));
        const second = String.fromCharCode(65 + ((i - 26) % 26));
        letters.push(first + second);
      }
    }
    return letters;
  };

  const handleSeatGeneration = async () => {
    if (!seatPrice) {
      toast({
        title: "Error",
        description: "Please fill in all required fields",
        variant: "destructive",
      });
      return;
    }
    
    if (existingSeatCount > 0) {
      onConfirm({
        title: `Replace the ${existingSeatCount}-seat layout?`,
        description:
          existingSoldCount > 0
            ? `Every booking for "${selectedEventTitle}" will be cancelled (${existingSoldCount} seat(s) are sold). This can't be undone.`
            : `The current seats for "${selectedEventTitle}" are replaced with the new layout.`,
        confirmLabel: "Replace layout",
        run: runSeatGeneration,
      });
      return;
    }
    await runSeatGeneration();
  };

  const runSeatGeneration = async () => {
    setGeneratingSeats(true);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };

      // The API handles seat deletion + generation server-side atomically
      const response = await fetch("/api/seats/generate", {
        method: "POST",
        headers,
        body: JSON.stringify({
          eventId: event.id,
          seatPrice,
          customLayout,
          rows,
          seatsPerRow,
          numberOfRows,
          numberOfColumns,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Failed to create seats");

      toast({
        title: "Success",
        // Report the grid the server actually wrote, not the one requested.
        description:
          `${result.count} seats created (${result.rows} rows × ${result.columns} per row)` +
          (result.cancelledBookings > 0 ? `. ${result.cancelledBookings} booking(s) cancelled.` : ""),
      });
      try {
        localStorage.setItem(LAST_LAYOUT_KEY, JSON.stringify({ rows: result.rows, columns: result.columns }));
      } catch {
        /* storage blocked: fine */
      }
      onClose();
      // Seat counts behind the dialog change, and bookings may have been cancelled.
      await onSaved();
    } catch (error) {
      console.error("Error creating seats:", error);
      toast({
        title: "Error",
        description: errorText(error),
        variant: "destructive",
      });
    } finally {
      setGeneratingSeats(false);
    }
  };

  const renderSeatPreview = () => {
    if (!previewVisible) return null;
    
    // Full row list, not the first six — the sections below slice out of it by
    // index, so truncating here would leave the balcony section empty.
    const previewRows = customLayout
      ? generateRowLetters(numberOfRows)
      : rows.slice(0, Math.min(rows.length, 6));


    const previewColumns = customLayout ?
      Math.min(numberOfColumns, 15) :
      Math.min(seatsPerRow, 15);
      
    return (
      <div className="border p-4 rounded-md bg-surface-secondary mt-4">
        <h4 className="text-center font-semibold mb-2">Seating Preview</h4>
        
        {/*
          Sections are drawn in the order the ticket page draws them —
          screen first, then Front / Back / Balcony as the rows run A, B, C…
          The old preview printed the sections upside down and put the STAGE
          at the bottom, so row A was labelled "BALCONY" here and "Front" on
          the event page.
        */}
        {customLayout && (() => {
          const sectionSize = Math.ceil(numberOfRows / 3);
          // Same tiers the server writes (server/seatPricing.ts): front cheapest, balcony dearest.
          // The old labels said the opposite ("front: base + ₹5").
          const base = parseFloat(seatPrice) || 0;
          const step = tierStep(base);
          const sections = [
            { name: "FRONT", rows: previewRows.slice(0, Math.min(sectionSize, 2)), price: base },
            { name: "BACK", rows: previewRows.slice(sectionSize, sectionSize + 2), price: base + step },
            { name: "BALCONY", rows: previewRows.slice(sectionSize * 2, sectionSize * 2 + 2), price: base + 2 * step },
          ].filter((s) => s.rows.length > 0);

          return (
            <div className="flex flex-col items-center">
              <div className="bg-muted w-1/2 mx-auto text-center py-1 text-xs rounded-b-lg mb-3">
                SCREEN
              </div>

              {sections.map((section) => (
                <div key={section.name} className="w-full flex flex-col items-center">
                  <div className="bg-muted w-3/4 mx-auto text-center py-1 text-xs mb-1">
                    {section.name}
                    <span className="text-muted-foreground">
                      {" · "}
                      {section.price > 0 ? formatPrice(section.price, { whole: true }) : "Free"}
                    </span>
                  </div>
                  <div className="flex flex-col items-center gap-1 mb-4">
                    {section.rows.map((row) => (
                      <div key={`preview-${row}`} className="flex gap-1">
                        <span className="text-xs w-4">{row}</span>
                        {[...Array(previewColumns)].map((_, j) => (
                          <div key={`seat-${row}-${j}`} className="w-4 h-4 bg-secondary rounded-sm flex items-center justify-center text-[8px]">
                            {j + 1}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          );
        })()}
        
        {!customLayout && (
          <div className="flex flex-col items-center">
            {previewRows.map((row, i) => (
              <div key={`preview-row-${i}`} className="flex gap-1 mb-1">
                <span className="text-xs w-4">{row}</span>
                {[...Array(previewColumns)].map((_, j) => (
                  <div key={`seat-${i}-${j}`} className="w-4 h-4 bg-secondary rounded-sm flex items-center justify-center text-[8px]">
                    {j+1}
                  </div>
                ))}
              </div>
            ))}
            
            <div className="bg-muted w-1/2 mx-auto text-center py-1 text-xs rounded-t-lg mt-4">
              STAGE
            </div>
          </div>
        )}
        
        <p className="text-xs text-center mt-4 text-muted-foreground">
          This is just a preview. The actual layout will have {customLayout ? numberOfRows : rows.length} rows and {customLayout ? numberOfColumns : seatsPerRow} seats per row.
        </p>
      </div>
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl grid-cols-[minmax(0,1fr)] overflow-y-auto [&_*]:min-w-0">
        <DialogHeader className="px-8 sm:pl-0">
          <DialogTitle>Manage Seats</DialogTitle>
          <DialogDescription>
            Generate seats for event: {selectedEventTitle}
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
          {existingSeatCount > 0 ? (
            <>
              <span className="font-medium">Current layout:</span>{" "}
              {existingSeatCount} seats — {numberOfRows} rows × {numberOfColumns} per row
              {existingSoldCount > 0 && (
                <span className="text-muted-foreground"> · {existingSoldCount} booked</span>
              )}
              <p className="text-xs text-muted-foreground mt-0.5">
                Generating replaces this layout and cancels every booking on it.
              </p>
            </>
          ) : (
            <span className="text-muted-foreground">
              No seats generated for this event yet.
            </span>
          )}
        </div>

        <div className="grid gap-4 py-4">
          <div className="flex items-center space-x-2 mb-3">
            <Switch
              id="customLayout"
              checked={customLayout}
              onCheckedChange={setCustomLayout}
            />
            <Label htmlFor="customLayout">Use theater-style seat layout</Label>
          </div>

          {customLayout ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between">
                    <Label htmlFor="numberOfRows">Number of rows</Label>
                    <div className="flex items-center">
                      <button
                        type="button"
                        onClick={() => setNumberOfRows(Math.max(3, numberOfRows - 1))}
                        aria-label="Decrease number of rows"
                        className="p-1.5 min-h-8 min-w-8 rounded-md bg-surface-elevated hover:bg-muted"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <Input
                        id="numberOfRows"
                        type="number"
                        value={numberOfRows}
                        onChange={(e) => setNumberOfRows(parseInt(e.target.value) || 3)}
                        min="3"
                        className="w-16 mx-1 text-center"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setNumberOfRows(numberOfRows + 1)}
                        aria-label="Increase number of rows"
                        className="p-1.5 min-h-8 min-w-8 rounded-md bg-surface-elevated hover:bg-muted"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <Label htmlFor="numberOfColumns">Seats per row</Label>
                    <div className="flex items-center">
                      <button
                        type="button"
                        onClick={() => setNumberOfColumns(Math.max(5, numberOfColumns - 1))}
                        aria-label="Decrease seats per row"
                        className="p-1.5 min-h-8 min-w-8 rounded-md bg-surface-elevated hover:bg-muted"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <Input
                        id="numberOfColumns"
                        type="number"
                        value={numberOfColumns}
                        onChange={(e) => setNumberOfColumns(parseInt(e.target.value) || 5)}
                        min="5"
                        className="w-16 mx-1 text-center"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setNumberOfColumns(numberOfColumns + 1)}
                        aria-label="Increase seats per row"
                        className="p-1.5 min-h-8 min-w-8 rounded-md bg-surface-elevated hover:bg-muted"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              <div>
                <Label htmlFor="seatPrice">Base price per seat (₹)</Label>
                <div className="text-xs text-muted-foreground mb-1">
                  Front rows cost the base price, Back adds {formatPrice(tierStep(parseFloat(seatPrice) || 0), { whole: true })}, Balcony adds {formatPrice(2 * tierStep(parseFloat(seatPrice) || 0), { whole: true })}.
                </div>
                <Input
                  id="seatPrice"
                  type="number"
                  value={seatPrice}
                  onChange={(e) => setSeatPrice(e.target.value)}
                  placeholder="0.00"
                  min="0"
                  step="0.01"
                  required
                />
              </div>

              <Separator />

              <div className="flex items-center justify-between">
                <Label htmlFor="previewVisible-1" className="text-sm font-medium">Layout Preview</Label>
                <Switch
                  id="previewVisible-1"
                  checked={previewVisible}
                  onCheckedChange={setPreviewVisible}
                />
              </div>

              {renderSeatPreview()}

              <div className="text-center p-2 bg-surface-secondary rounded-md">
                <p className="text-lg font-medium mb-1">Total Seats</p>
                <p className="mb-1 text-2xl font-bold">
                  {numberOfRows * numberOfColumns}
                </p>
                <p className="text-xs text-muted-foreground">
                  This will create {numberOfRows} rows × {numberOfColumns} columns = {numberOfRows * numberOfColumns} seats
                </p>
              </div>
            </>
          ) : (
            <>
              <div>
                <Label htmlFor="rowLetters">Row letters (comma-separated)</Label>
                <Input
                  id="rowLetters"
                  value={rows.join(",")}
                  onChange={(e) => setRows(e.target.value.split(",").map(r => r.trim()))}
                  placeholder="A,B,C"
                  required
                />
              </div>
              <div className="flex items-center justify-between">
                <Label htmlFor="seatsPerRow">Seats per row</Label>
                <div className="flex items-center">
                  <button
                    type="button"
                    onClick={() => setSeatsPerRow(Math.max(5, seatsPerRow - 1))}
                    aria-label="Decrease seats per row"
                        className="p-1.5 min-h-8 min-w-8 rounded-md bg-surface-elevated hover:bg-muted"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <Input
                    id="seatsPerRow"
                    type="number"
                    value={seatsPerRow}
                    onChange={(e) => setSeatsPerRow(parseInt(e.target.value) || 5)}
                    min="5"
                    className="w-16 mx-1 text-center"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setSeatsPerRow(seatsPerRow + 1)}
                    aria-label="Increase seats per row"
                        className="p-1.5 min-h-8 min-w-8 rounded-md bg-surface-elevated hover:bg-muted"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
              </div>
              <div>
                <Label htmlFor="seatPrice">Price per seat (₹)</Label>
                <Input
                  id="seatPrice"
                  type="number"
                  value={seatPrice}
                  onChange={(e) => setSeatPrice(e.target.value)}
                  placeholder="0.00"
                  min="0"
                  step="0.01"
                  required
                />
              </div>

              <Separator />

              <div className="flex items-center justify-between">
                <Label htmlFor="previewVisible-2" className="text-sm font-medium">Layout Preview</Label>
                <Switch
                  id="previewVisible-2"
                  checked={previewVisible}
                  onCheckedChange={setPreviewVisible}
                />
              </div>

              {renderSeatPreview()}

              <div className="text-center p-2 bg-surface-secondary rounded-md">
                <p className="text-lg font-medium mb-1">Total Seats</p>
                <p className="mb-1 text-2xl font-bold">
                  {rows.length * seatsPerRow}
                </p>
                <p className="text-xs text-muted-foreground">
                  This will create {rows.length} rows × {seatsPerRow} seats = {rows.length * seatsPerRow} seats
                </p>
              </div>
            </>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={generatingSeats}
          >
            Cancel
          </Button>
          <Button onClick={handleSeatGeneration} disabled={generatingSeats}>
            {generatingSeats ? "Generating…" : "Generate Seats"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
