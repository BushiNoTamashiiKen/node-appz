import { json, rejectCrossSite } from "../../../lib/http";
import { advancePost } from "../../../lib/pipeline";
import { loadState } from "../../../lib/store";
import { asViewer, requirePerson } from "../../../lib/viewer";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const person = await requirePerson(request);
  if (person instanceof Response) return person;
  if (person.preview) return json({ error: "Preview does not generate or post." }, 409);
  const body = (await request.json().catch(() => ({}))) as { action?: string; force?: boolean };
  const result = await advancePost(person.owner, {
    manual: body.action === "start",
    force: body.force === true,
  });
  const state = await loadState(asViewer(person));
  return json({ ...result, state }, result.ok ? 200 : 400);
}
