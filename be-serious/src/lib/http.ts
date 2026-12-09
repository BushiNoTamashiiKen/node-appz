import { timingSafeEqual } from "node:crypto";

const JSON_HEADERS = {
  "content-type": "application/json",
  "cache-control": "private, no-store",
};

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: JSON_HEADERS });
}

export function rejectCrossSite(request: Request): Response | null {
  const site = request.headers.get("sec-fetch-site");
  if (site === "same-origin" || site === "none") return null;
  if (site) return json({ error: "Cross-site request refused" }, 403);
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return json({ error: "Cross-site request refused" }, 403);
  return null;
}

export function cronAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  if (secret === "") return false;
  const header = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const left = Buffer.from(header);
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
