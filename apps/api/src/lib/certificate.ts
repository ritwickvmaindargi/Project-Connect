import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { config } from "../config.js";

/** The standard PDF fonts only cover Latin-1, so other characters are replaced rather than failing the download. */
const latin1 = (s: string) => s.normalize("NFC").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
const day = (d: Date | string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

/** COU-26: a one-page landscape certificate with the public verification link. */
export async function certificatePdf(o: { name: string; course: string; band: string; issuedAt: Date | string; expiresAt: Date | string; code: string }) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(latin1(`Certificate: ${o.course}`));
  const page = pdf.addPage([842, 595]); // A4 landscape
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const teal = rgb(0.06, 0.37, 0.4);
  const amber = rgb(0.85, 0.55, 0.1);
  const ink = rgb(0.12, 0.14, 0.16);
  const muted = rgb(0.4, 0.43, 0.46);
  const { width, height } = page.getSize();
  page.drawRectangle({ x: 24, y: 24, width: width - 48, height: height - 48, borderColor: teal, borderWidth: 3 });
  page.drawRectangle({ x: 34, y: 34, width: width - 68, height: height - 68, borderColor: amber, borderWidth: 1 });
  const center = (text: string, y: number, size: number, font = regular, color = ink) => {
    const t = latin1(text);
    let sz = size; // long names and titles shrink to fit
    while (font.widthOfTextAtSize(t, sz) > width - 120 && sz > 8) sz -= 1;
    page.drawText(t, { x: (width - font.widthOfTextAtSize(t, sz)) / 2, y, size: sz, font, color });
  };
  center("CONNECT", height - 95, 14, bold, teal);
  center("Certificate of completion", height - 150, 34, bold, teal);
  center("This certifies that", height - 200, 14, regular, muted);
  center(o.name, height - 245, 30, bold);
  center("has completed the course and passed its final exam", height - 285, 14, regular, muted);
  center(o.course, height - 330, 22, bold);
  center(`Result: ${o.band}`, height - 370, 14, regular, ink);
  center(`Issued ${day(o.issuedAt)}  ·  Valid until ${day(o.expiresAt)}`, height - 400, 12, regular, muted);
  center(`Verify at ${config.webOrigin}/certificates/${o.code}`, 70, 10, regular, muted);
  center(`Certificate ID ${o.code}`, 54, 10, regular, muted);
  return pdf.save();
}
