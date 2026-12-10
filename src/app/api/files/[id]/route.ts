import { eq } from "drizzle-orm";
import { getDb, t } from "@/db";
import { getViewer } from "@/lib/auth/current";
import { canReadFile } from "@/lib/files";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const v = await getViewer();
  if (!v) return new Response("Sign in first", { status: 401 });
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || !(await canReadFile(v, id))) return new Response("Not found", { status: 404 });
  const db = await getDb();
  const [f] = await db.select().from(t.files).where(eq(t.files.id, id));
  if (!f) return new Response("Not found", { status: 404 });
  const download = new URL(req.url).searchParams.has("download");
  const inline = !download && /^(application\/pdf|image\/|text\/plain)/.test(f.mime);
  return new Response(Buffer.from(f.data, "base64"), {
    headers: {
      "Content-Type": f.mime,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
      // Chrome's PDF viewer won't run under a sandbox CSP; other types (only uploaded, never HTML) get one.
      ...(f.mime === "application/pdf" ? {} : { "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'" }),
    },
  });
}
