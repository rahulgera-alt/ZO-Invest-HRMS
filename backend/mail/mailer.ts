import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../config/env";

let cachedTransporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (!env.smtp.host) return null;
  if (cachedTransporter) return cachedTransporter;
  cachedTransporter = nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.secure,
    ...(env.smtp.user
      ? {
          auth: {
            user: env.smtp.user,
            pass: env.smtp.pass,
          },
        }
      : {}),
  });
  return cachedTransporter;
}

export interface SendMailInput {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
}

export interface SendMailResult {
  sent: boolean;
  mode: "smtp" | "console";
  intendedTo: string[];
  actualTo: string[];
  messageId?: string;
}

/**
 * Sends email through SMTP using backend/.env.
 * - If MAIL_REDIRECT_TO is set in non-production, redirects recipients safely.
 * - If SMTP_HOST is empty (or NODE_ENV=test), logs a safe summary instead of sending.
 */
export async function sendMail(input: SendMailInput): Promise<SendMailResult> {
  const intendedTo = (Array.isArray(input.to) ? input.to : [input.to])
    .map((e) => e.trim())
    .filter(Boolean);

  const shouldRedirect = !env.isProd && Boolean(env.smtp.redirectTo);
  const actualTo = shouldRedirect ? [env.smtp.redirectTo] : intendedTo;
  const subject = shouldRedirect ? `[REDIRECTED from ${intendedTo.join(", ")}] ${input.subject}` : input.subject;

  const transporter = env.isTest ? null : getTransporter();
  if (!transporter) {
    if (!env.isTest) {
      console.log(`[mail:console] to=${actualTo.join(", ")} subject="${subject}"`);
    }
    return { sent: false, mode: "console", intendedTo, actualTo };
  }

  const info = await transporter.sendMail({
    from: env.smtp.from,
    to: actualTo.join(", "),
    subject,
    html: input.html,
    text: input.text,
  });

  return {
    sent: true,
    mode: "smtp",
    intendedTo,
    actualTo,
    messageId: info.messageId,
  };
}

export async function verifySmtpConnection(): Promise<{ ok: boolean; error?: string }> {
  const transporter = getTransporter();
  if (!transporter) return { ok: false, error: "SMTP_HOST is not configured." };
  try {
    await transporter.verify();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
