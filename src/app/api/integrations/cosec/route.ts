import { backendUrl } from "@/lib/backend";

/**
 * Thin proxy forwarding COSEC attendance relay pushes to the unified Express + MongoDB backend.
 */
export async function POST(req: Request) {
  const auth = req.headers.get("authorization") || "";
  const text = await req.text();
  if (text.length > 5_000_000) return Response.json({ error: "Payload too large" }, { status: 413 });
  const res = await fetch(`${backendUrl()}/api/integrations/cosec`, {
    method: "POST",
    headers: {
      Authorization: auth,
      "Content-Type": req.headers.get("content-type") || "text/plain",
    },
    body: text,
    cache: "no-store",
  });
  const body = await res.text();
  return new Response(body, {
    status: res.status,
    headers: { "Content-Type": res.headers.get("content-type") || "application/json" },
  });
}
