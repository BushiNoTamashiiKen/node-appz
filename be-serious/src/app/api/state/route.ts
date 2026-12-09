import { json, rejectCrossSite } from "../../../lib/http";
import { loadState } from "../../../lib/store";
import { asViewer, requirePerson } from "../../../lib/viewer";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const person = await requirePerson(request);
  if (person instanceof Response) return person;
  return json(await loadState(asViewer(person)));
}

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request);
  if (blocked) return blocked;
  return GET(request);
}
