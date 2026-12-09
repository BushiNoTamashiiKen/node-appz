import { json, rejectCrossSite } from "../../../lib/http";
import { loadState, saveSettings } from "../../../lib/store";
import { asViewer, requirePerson } from "../../../lib/viewer";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const person = await requirePerson(request);
  if (person instanceof Response) return person;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return json({ error: "Missing schedule" }, 400);
  await saveSettings(person.owner, body);
  return json(await loadState(asViewer(person)));
}
