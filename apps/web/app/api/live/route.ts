import { openEventStream } from "@/lib/bot";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await getSession())) return new Response("Non autorisé", { status: 401 });
  const headers = { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" };
  try {
    const upstream = await openEventStream(req.signal);
    if (!upstream.ok || !upstream.body) throw new Error("upstream");
    return new Response(upstream.body, { headers });
  } catch {
    return new Response(`retry: 10000\nevent: offline\ndata: {}\n\n`, { headers });
  }
}
