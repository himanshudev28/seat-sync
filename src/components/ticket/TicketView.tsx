import { useEffect, useState, type ReactNode } from "react";
import { Download, FileDown, Loader2, Maximize2, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/use-toast";
import { DemoStamp, Ticket3D } from "./Ticket3D";
import { downloadTicket } from "./downloadTicket";
import { isVoid, type TicketData } from "./ticketData";

/** Soft stage light behind the ticket; follows the theme. */
const Stage = () => (
  <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
    <div
      className="absolute inset-0"
      style={{
        background:
          "radial-gradient(ellipse 55% 45% at 50% 42%, hsl(var(--primary) / 0.16), transparent 70%), radial-gradient(ellipse 40% 30% at 85% 0%, hsl(var(--primary) / 0.1), transparent 70%)",
      }}
    />
    <div
      className="absolute inset-0"
      style={{
        backgroundImage: "radial-gradient(hsl(var(--foreground) / 0.1) 1px, transparent 1.4px)",
        backgroundSize: "22px 22px",
        WebkitMaskImage: "radial-gradient(ellipse 60% 55% at 50% 45%, #000 20%, transparent 75%)",
        maskImage: "radial-gradient(ellipse 60% 55% at 50% 45%, #000 20%, transparent 75%)",
      }}
    />
  </div>
);

type TicketViewProps = {
  ticket: TicketData;
  /** QR as a data URL; empty while it is being made (downloads and the big QR wait for it). */
  qr: string;
  /** Play the print-in animation (a fresh booking). */
  reveal?: boolean;
  /** The link above the header. */
  back: ReactNode;
  /** Header copy. It must contain an element with id="ticket-title". */
  header: ReactNode;
};

/** The ticket on its stage with everything you can do with it. Used by real bookings and /demo. */
export default function TicketView({ ticket, qr: qrDataUrl, reveal, back, header }: TicketViewProps) {
  const [flipped, setFlipped] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [exporting, setExporting] = useState<null | "png" | "pdf">(null);

  // ── Downloads: the ticket's front, drawn on a canvas (see drawTicket) ──────
  useEffect(() => {
    if (!exporting || !qrDataUrl) return;
    let cancelled = false;
    (async () => {
      try {
        if (await downloadTicket(ticket, qrDataUrl, exporting, () => cancelled)) {
          toast({ title: "Downloaded", description: `Ticket saved as ${exporting.toUpperCase()}.` });
        }
      } catch {
        toast({ title: "Download failed", description: "Could not save the ticket. Please try again.", variant: "destructive" });
      } finally {
        if (!cancelled) setExporting(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [exporting, ticket, qrDataUrl]);

  const voided = isVoid(ticket);
  const seatList = ticket.seats.map((s) => `${s.row}${s.number}`).join(", ");

  return (
    <>
      {/* ── Stage ─────────────────────────────────────────────────────────── */}
      <section aria-labelledby="ticket-title" className="relative isolate -mt-20 overflow-hidden pt-20">
        <Stage />
        <div className="container mx-auto max-w-5xl px-4 pb-14 pt-6">
          {back}

          <header className="mx-auto mb-12 mt-4 max-w-2xl text-center">{header}</header>

          <div className="mx-auto max-w-[860px]">
            <Ticket3D t={ticket} qr={qrDataUrl} flipped={flipped} reveal={reveal} onFlip={() => setFlipped((f) => !f)} />
          </div>
          <p className="mt-14 text-center text-sm text-muted-foreground">
            <span className="hidden [@media(hover:hover)]:inline">Move your mouse over it to tilt · drag sideways to flip</span>
            <span className="[@media(hover:hover)]:hidden">Swipe the ticket sideways to flip it</span>
          </p>

          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {!voided && (
              <Button size="pill" className="gap-2" onClick={() => setQrOpen(true)} disabled={!qrDataUrl}>
                <Maximize2 className="h-4 w-4" aria-hidden="true" />
                Show QR at the door
              </Button>
            )}
            <Button size="pill" variant="outline" className="gap-2" onClick={() => setFlipped((f) => !f)} aria-pressed={flipped}>
              <RotateCw className="h-4 w-4" aria-hidden="true" />
              {flipped ? "Show front" : "Flip ticket"}
            </Button>
            <Button size="pill" variant="outline" className="gap-2" onClick={() => setExporting("png")} disabled={!qrDataUrl || !!exporting}>
              {exporting === "png" ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : <Download className="h-4 w-4" aria-hidden="true" />}
              {exporting === "png" ? "Saving…" : "PNG"}
            </Button>
            <Button size="pill" variant="outline" className="gap-2" onClick={() => setExporting("pdf")} disabled={!qrDataUrl || !!exporting}>
              {exporting === "pdf" ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : <FileDown className="h-4 w-4" aria-hidden="true" />}
              {exporting === "pdf" ? "Saving…" : "PDF"}
            </Button>
          </div>
        </div>
      </section>

      {/* ── Big QR for the door: plain white, nothing to slow the scanner ──── */}
      <Dialog open={qrOpen} onOpenChange={setQrOpen}>
        <DialogContent className="max-w-sm rounded-3xl border-0 bg-white p-6 text-neutral-900 sm:p-8">
          <DialogTitle className="font-display text-3xl font-extrabold uppercase leading-none text-neutral-900">{ticket.title}</DialogTitle>
          <DialogDescription className="text-neutral-600">
            Seats {seatList || "—"} · No. {ticket.ref}. Turn your screen brightness up for a faster scan.
          </DialogDescription>
          {ticket.demo && <DemoStamp onPaper />}
          {qrDataUrl && (
            <img
              src={qrDataUrl}
              alt="Ticket QR code"
              className="mx-auto mt-2 aspect-square w-full max-w-[320px]"
              style={{ imageRendering: "pixelated" }}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
