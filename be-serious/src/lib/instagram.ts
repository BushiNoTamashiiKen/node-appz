const VERSION = "v27.0";

type GraphError = { error?: { message?: string } };

async function graph(
  url: string,
  token: string,
  method: "GET" | "POST",
  body?: URLSearchParams,
): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { "content-type": "application/x-www-form-urlencoded" } : {}),
    },
    body,
  });
  const payload = (await response.json().catch(() => ({}))) as GraphError & Record<string, unknown>;
  if (!response.ok || payload.error) {
    throw new Error(payload.error?.message || `Instagram refused the request (${response.status})`);
  }
  return payload;
}

export type InstagramAccount = {
  id: string;
  username: string;
  host: string;
};

export async function resolveInstagram(token: string): Promise<InstagramAccount> {
  const pages = await graph(
    `https://graph.facebook.com/${VERSION}/me/accounts?fields=name,instagram_business_account{id,username}`,
    token,
    "GET",
  );
  const data = Array.isArray(pages.data) ? pages.data : [];
  for (const page of data) {
    if (!page || typeof page !== "object") continue;
    const account = (page as { instagram_business_account?: { id?: string; username?: string } })
      .instagram_business_account;
    if (account?.id) {
      return {
        id: String(account.id),
        username: account.username ?? "",
        host: "https://graph.facebook.com",
      };
    }
  }

  const me = await graph(
    `https://graph.instagram.com/${VERSION}/me?fields=user_id,username`,
    token,
    "GET",
  );
  const id = me.user_id || me.id;
  if (!id) throw new Error("This token is not linked to an Instagram professional account");
  return {
    id: String(id),
    username: typeof me.username === "string" ? me.username : "",
    host: "https://graph.instagram.com",
  };
}

export async function uploadReel(input: {
  token: string;
  igUserId: string;
  host: string;
  caption: string;
  video: Buffer;
}): Promise<{ containerId: string }> {
  const created = await graph(
    `${input.host}/${VERSION}/${input.igUserId}/media`,
    input.token,
    "POST",
    new URLSearchParams({
      media_type: "REELS",
      upload_type: "resumable",
      caption: input.caption,
      share_to_feed: "true",
    }),
  );
  const containerId = String(created.id ?? "");
  if (!containerId) throw new Error("Instagram did not open an upload");
  const fallback = `https://rupload.facebook.com/ig-api-upload/${VERSION}/${containerId}`;
  const uploadUrl = new URL(typeof created.uri === "string" && created.uri ? created.uri : fallback);
  if (uploadUrl.protocol !== "https:" || uploadUrl.hostname !== "rupload.facebook.com") {
    throw new Error("Instagram returned an unexpected upload address");
  }
  const uploaded = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      authorization: `OAuth ${input.token}`,
      offset: "0",
      file_size: String(input.video.length),
    },
    body: new Uint8Array(input.video),
  });
  const receipt = (await uploaded.json().catch(() => ({}))) as {
    success?: boolean;
    message?: string;
    debug_info?: { message?: string };
  };
  if (!uploaded.ok || receipt.success === false) {
    throw new Error(receipt.debug_info?.message || receipt.message || "Instagram did not accept the video");
  }
  return { containerId };
}

export async function containerStatus(input: {
  token: string;
  host: string;
  containerId: string;
}): Promise<string> {
  if (!/^\d+$/.test(input.containerId)) throw new Error("Instagram container id was not recognized");
  const payload = await graph(
    `${input.host}/${VERSION}/${input.containerId}?fields=status_code`,
    input.token,
    "GET",
  );
  return String(payload.status_code ?? "IN_PROGRESS");
}

export async function publishReel(input: {
  token: string;
  host: string;
  igUserId: string;
  containerId: string;
}): Promise<string> {
  const payload = await graph(
    `${input.host}/${VERSION}/${input.igUserId}/media_publish`,
    input.token,
    "POST",
    new URLSearchParams({ creation_id: input.containerId }),
  );
  const id = String(payload.id ?? "");
  if (!id) throw new Error("Instagram did not return the published reel");
  return id;
}
