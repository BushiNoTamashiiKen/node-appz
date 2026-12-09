import { requireIdentity } from "../../cursor/identity.js";
import { isPreviewHost } from "./env";

export type Person = {
  kind: "person";
  sub: string;
  name: string;
  stage: string;
  simulated: boolean;
  owner: string;
  preview: boolean;
};

export async function requirePerson(request: Request): Promise<Person | Response> {
  const identity = (await requireIdentity(request)) as Person | Response | { verified: false };
  if (identity instanceof Response) return identity;
  if (!("kind" in identity) || identity.kind !== "person" || !identity.sub) {
    return Response.json(
      { error: "A signed-in person runs this desk." },
      { status: 403, headers: { "cache-control": "private, no-store" } },
    );
  }
  const stage = identity.stage === "preview" ? "preview" : "production";
  const preview = stage === "preview" || isPreviewHost();
  return {
    kind: "person",
    sub: identity.sub,
    name: identity.name ?? "",
    stage,
    simulated: Boolean(identity.simulated),
    owner: `${stage}:${identity.sub}`,
    preview,
  };
}

export function asViewer(person: Person) {
  return {
    owner: person.owner,
    viewerName: person.name,
    simulated: person.simulated,
    preview: person.preview,
  };
}
