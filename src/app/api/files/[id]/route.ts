import { backendFetch } from "@/lib/backend";
import { getViewer } from "@/lib/auth/current";
import { canReadFile } from "@/lib/files";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const v = await getViewer();
  if (!v) return new Response("Sign in first", { status: 401 });
  const id = (await ctx.params).id.trim();
  if (!id || !(await canReadFile(v, id))) return new Response("Not found", { status: 404 });
  const download = new URL(req.url).searchParams.has("download");
  let res: Response;
  try {
    res = await backendFetch<Response>(`/api/hrms/files/${encodeURIComponent(id)}${download ? "?download=1" : ""}`, { raw: true });
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const mime = res.headers.get("content-type") || "application/octet-stream";
  const disp = res.headers.get("content-disposition") || (download ? "attachment" : "inline");
  const bytes = await res.arrayBuffer();
  return new Response(bytes, {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": disp,
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
      ...(mime.includes("application/pdf") ? {} : { "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'" }),
    },
  });
}
