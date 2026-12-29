import { drawTicket } from "./drawTicket";
import type { TicketData } from "./ticketData";

/**
 * Saves the ticket's front (see drawTicket) as a PNG or a one-page PDF. Resolves false without
 * saving when `cancelled` turns true while the ticket is being drawn.
 */
export async function downloadTicket(
  ticket: TicketData,
  qrDataUrl: string,
  format: "png" | "pdf",
  cancelled: () => boolean = () => false,
): Promise<boolean> {
  const SCALE = 2.5;
  const canvas = await drawTicket(ticket, qrDataUrl, SCALE);
  if (cancelled()) return false;
  const name = `seatsync-ticket-${ticket.ref}`;
  if (format === "png") {
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = `${name}.png`;
    link.click();
  } else {
    // Loaded on demand so the PDF library stays off the ticket page's first load.
    const { jsPDF } = await import("jspdf");
    const w = canvas.width / SCALE;
    const h = canvas.height / SCALE;
    const pdf = new jsPDF({ orientation: "landscape", unit: "px", format: [w, h] });
    pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, w, h, undefined, "NONE");
    pdf.save(`${name}.pdf`);
  }
  return true;
}
