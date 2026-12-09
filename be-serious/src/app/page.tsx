import { headers } from "next/headers";
import Desk from "../components/Desk";
import { loadState } from "../lib/store";
import { asViewer, requirePerson } from "../lib/viewer";

export const dynamic = "force-dynamic";

export default async function Page() {
  const headerList = await headers();
  const request = new Request("https://desk.internal/", { headers: headerList });
  const person = await requirePerson(request);
  if (person instanceof Response) {
    return (
      <main className="shell">
        <p className="kicker">Weekly desk</p>
        <h1>Be Serious</h1>
        <p className="lede">This desk opens for the signed-in owner.</p>
      </main>
    );
  }
  const state = await loadState(asViewer(person));
  return <Desk initial={state} />;
}
