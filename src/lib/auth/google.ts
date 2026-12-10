import "server-only";
import { Google } from "arctic";

export function googleConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function googleClient(origin: string) {
  return new Google(
    process.env.GOOGLE_CLIENT_ID!,
    process.env.GOOGLE_CLIENT_SECRET!,
    `${process.env.APP_URL || origin}/api/auth/google/callback`,
  );
}

/** Only Google Workspace accounts on these domains may sign in. */
export function allowedDomains(): string[] {
  return (process.env.ALLOWED_DOMAINS || "winzogames.com").split(",").map((d) => d.trim().toLowerCase()).filter(Boolean);
}
