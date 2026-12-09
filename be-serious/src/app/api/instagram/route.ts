import { json, rejectCrossSite } from "../../../lib/http";
import { safeError } from "../../../lib/pure";
import { loadState, rememberInstagram } from "../../../lib/store";
import { asViewer, requirePerson } from "../../../lib/viewer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  const person = await requirePerson(request);
  if (person instanceof Response) return person;
  if (person.preview) return json({ error: "Preview does not talk to Instagram." }, 409);
  try {
    const account = await rememberInstagram(person.owner);
    return json({ username: account.username, state: await loadState(asViewer(person)) });
  } catch (error) {
    return json({ error: safeError(error) }, 400);
  }
}
