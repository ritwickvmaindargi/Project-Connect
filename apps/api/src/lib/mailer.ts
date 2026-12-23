import nodemailer from "nodemailer";
import { config } from "../config.js";
import type { Db } from "../db/index.js";

/** Optional HTML version and extra headers (List-Unsubscribe on emails people can stop). */
export interface EmailExtras {
  html?: string;
  headers?: Record<string, string>;
}

let transport: nodemailer.Transporter | null = null;

/** Sends through Resend's HTTPS API. Used on hosts that block SMTP ports (Render's free plan does). */
async function sendViaResend(to: string, subject: string, body: string, extras: EmailExtras) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.resendApiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: config.mailFrom, to: [to], subject, text: body, ...extras }),
  });
  if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

/**
 * Sends a transactional email: through Resend when RESEND_API_KEY is set, else SMTP_URL.
 * With neither, the message is stored in dev_outbox (and logged in development).
 * A failed send is logged and kept in dev_outbox rather than thrown, so sign-up and other
 * writes are not rolled back; the person can ask for the email again. Returns false when the send failed.
 */
export async function sendEmail(db: Db, to: string, subject: string, body: string, extras: EmailExtras = {}): Promise<boolean> {
  if (!config.resendApiKey && !config.smtpUrl) {
    await db`INSERT INTO dev_outbox (to_email, subject, body) VALUES (${to}, ${subject}, ${body})`;
    if (config.env === "development") console.log(`[mail] to=${to} subject=${subject}\n${body}\n`);
    return true;
  }
  try {
    if (config.resendApiKey) await sendViaResend(to, subject, body, extras);
    else {
      transport ??= nodemailer.createTransport(config.smtpUrl);
      await transport.sendMail({ from: config.mailFrom, to, subject, text: body, ...extras });
    }
    return true;
  } catch (err) {
    console.error(`[mail] sending "${subject}" failed:`, err instanceof Error ? err.message : err);
    await db`INSERT INTO dev_outbox (to_email, subject, body) VALUES (${to}, ${subject}, ${body})`;
    return false;
  }
}
