import nodemailer from "nodemailer";
import { config } from "../config.js";
import type { Db } from "../db/index.js";

let transport: nodemailer.Transporter | null = null;

/** Sends a transactional email. Without SMTP_URL the message is stored in dev_outbox (and logged in development). */
export async function sendEmail(db: Db, to: string, subject: string, body: string) {
  if (!config.smtpUrl) {
    await db`INSERT INTO dev_outbox (to_email, subject, body) VALUES (${to}, ${subject}, ${body})`;
    if (config.env === "development") console.log(`[mail] to=${to} subject=${subject}\n${body}\n`);
    return;
  }
  transport ??= nodemailer.createTransport(config.smtpUrl);
  await transport.sendMail({ from: config.mailFrom, to, subject, text: body });
}
