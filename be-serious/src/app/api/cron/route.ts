import { cronAuthorized, json } from "../../../lib/http";
import { advancePost } from "../../../lib/pipeline";
import { listDueOwners } from "../../../lib/store";
import { isPreviewHost } from "../../../lib/env";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  if (isPreviewHost()) return json({ ok: true, skipped: "preview" });
  if (!cronAuthorized(request)) return json({ error: "Unauthorized" }, 401);
  const owners = await listDueOwners(new Date());
  const results = [];
  for (const owner of owners.slice(0, 5)) {
    const result = await advancePost(owner, { manual: false, force: false });
    results.push({ status: result.ok ? result.status : "error" });
  }
  return json({ ok: true, count: results.length, results });
}
