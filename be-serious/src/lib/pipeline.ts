import { sql } from "./db";
import { pollVideo, startVideo, writeScript } from "./grok";
import { containerStatus, publishReel, resolveInstagram, uploadReel } from "./instagram";
import { hasGrokKey, hasInstagramToken } from "./env";
import {
  assertVideoHost,
  currentWeekKey,
  isDue,
  reelCaption,
  safeError,
  type Lane,
} from "./pure";

export type PostRow = {
  id: string;
  owner: string;
  week_key: string;
  status: string;
  lane: string;
  line: string;
  caption: string;
  prompt: string;
  request_id: string;
  video_url: string;
  ig_container_id: string;
  ig_media_id: string;
  error: string;
  sample: boolean;
};

type SettingsRow = {
  lane: Lane;
  character_name: string;
  weekday: number;
  hour: number;
  timezone: string;
  enabled: boolean;
  ig_username: string;
  ig_user_id: string;
  ig_host: string;
};

const WEEKLY_CAP = 5;
const POSTED_CAP = 3;

function isUnique(error: unknown): boolean {
  const value = error as { code?: string; message?: string };
  return value.code === "23505" || /unique/i.test(value.message ?? "");
}

async function activePost(owner: string): Promise<PostRow | null> {
  const rows = await sql<PostRow>(
    `select id, owner, week_key, status, lane, line, caption, prompt, request_id, video_url, ig_container_id, ig_media_id, error, sample
     from posts
     where owner = $1 and status in ('writing', 'generating', 'ready', 'uploading', 'publishing')
     order by created_at desc limit 1`,
    [owner],
  );
  return rows[0] ?? null;
}

async function weekCounts(owner: string, weekKey: string): Promise<{ total: number; posted: number }> {
  const rows = await sql<{ total: number; posted: number }>(
    `select count(*)::int as total,
            coalesce(sum(case when status = 'posted' then 1 else 0 end), 0)::int as posted
     from posts where owner = $1 and week_key = $2 and sample = false`,
    [owner, weekKey],
  );
  return {
    total: Number(rows[0]?.total ?? 0),
    posted: Number(rows[0]?.posted ?? 0),
  };
}

async function settingsFor(owner: string): Promise<SettingsRow> {
  const rows = await sql<SettingsRow>(
    `select lane, character_name, weekday, hour, timezone, enabled, ig_username, ig_user_id, ig_host
     from settings where owner = $1`,
    [owner],
  );
  const row = rows[0];
  if (!row) throw new Error("Schedule is missing");
  return row;
}

async function mark(id: string, patch: Partial<PostRow> & { status: string }): Promise<void> {
  await sql(
    `update posts set
       status = $2,
       line = coalesce($3, line),
       caption = coalesce($4, caption),
       prompt = coalesce($5, prompt),
       request_id = coalesce($6, request_id),
       video_url = coalesce($7, video_url),
       ig_container_id = coalesce($8, ig_container_id),
       ig_media_id = coalesce($9, ig_media_id),
       error = $10,
       updated_at = now()
     where id = $1`,
    [
      id,
      patch.status,
      patch.line ?? null,
      patch.caption ?? null,
      patch.prompt ?? null,
      patch.request_id ?? null,
      patch.video_url ?? null,
      patch.ig_container_id ?? null,
      patch.ig_media_id ?? null,
      patch.error ?? "",
    ],
  );
}

async function fail(id: string, error: unknown): Promise<PostRow | null> {
  await mark(id, { status: "failed", error: safeError(error) });
  const rows = await sql<PostRow>(
    `select id, owner, week_key, status, lane, line, caption, prompt, request_id, video_url, ig_container_id, ig_media_id, error, sample
     from posts where id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

async function instagramTarget(owner: string): Promise<{ id: string; host: string; token: string }> {
  const token = process.env.IG_ACCESS_TOKEN?.trim() ?? "";
  if (token === "") throw new Error("Instagram is not connected");
  const settings = await settingsFor(owner);
  const envId = process.env.IG_USER_ID?.trim() ?? "";
  if (settings.ig_user_id && settings.ig_host) {
    return { id: envId || settings.ig_user_id, host: settings.ig_host, token };
  }
  const account = await resolveInstagram(token);
  await sql(
    `update settings set ig_user_id = $2, ig_username = $3, ig_host = $4, updated_at = now() where owner = $1`,
    [owner, account.id, account.username, account.host],
  );
  return { id: envId || account.id, host: account.host, token };
}

async function downloadVideo(raw: string): Promise<Buffer> {
  const url = assertVideoHost(raw);
  const response = await fetch(url);
  if (!response.ok) throw new Error("The rendered video is no longer available");
  const length = Number(response.headers.get("content-length") ?? "0");
  if (length > 40_000_000) throw new Error("The rendered video is too large to post");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length === 0 || bytes.length > 40_000_000) {
    throw new Error("The rendered video is too large to post");
  }
  return bytes;
}

export async function advancePost(owner: string, options: { manual: boolean; force: boolean }): Promise<
  | { ok: true; status: string; detail: string }
  | { ok: false; error: string }
> {
  if (!hasGrokKey() || !hasInstagramToken()) {
    return { ok: false, error: "Add the new Grok account key and the Instagram token before a reel can post." };
  }

  await sql(
    `update posts set status = 'failed', error = $2, updated_at = now()
     where owner = $1 and status = 'writing' and updated_at < now() - interval '3 minutes'`,
    [owner, "The script did not finish. Run the week again."],
  );
  await sql(
    `update posts set status = 'failed', error = $2, updated_at = now()
     where owner = $1 and status = 'generating' and updated_at < now() - interval '20 minutes'`,
    [owner, "Rendering took too long. Run the week again."],
  );

  const settings = await settingsFor(owner);
  const now = new Date();
  const weekKey = currentWeekKey(now, settings.timezone);
  let current = await activePost(owner);

  if (!current) {
    if (!options.manual && (!settings.enabled || !isDue(now, settings))) {
      return { ok: true, status: "waiting", detail: "This week’s slot has not arrived." };
    }
    const counts = await weekCounts(owner, weekKey);
    if (counts.total >= WEEKLY_CAP) {
      return { ok: false, error: "This week already used its render attempts." };
    }
    if (counts.posted >= 1 && !(options.manual && options.force)) {
      return { ok: true, status: "posted", detail: "This week’s reel is already on Instagram." };
    }
    if (counts.posted >= POSTED_CAP) {
      return { ok: false, error: "Three reels are already posted this week." };
    }
    const id = crypto.randomUUID();
    try {
      await sql(
        `insert into posts (id, owner, week_key, status, lane) values ($1, $2, $3, 'writing', $4)`,
        [id, owner, weekKey, settings.lane],
      );
    } catch (error) {
      if (!isUnique(error)) throw error;
      current = await activePost(owner);
      if (!current) throw error;
    }
    if (!current) {
      const recent = await sql<{ prompt: string }>(
        `select prompt from posts where owner = $1 and prompt <> '' order by created_at desc limit 8`,
        [owner],
      );
      try {
        const script = await writeScript({
          lane: settings.lane,
          characterName: settings.character_name,
          recentPrompts: recent.map((row) => row.prompt),
        });
        const requestId = await startVideo(script.prompt);
        await mark(id, {
          status: "generating",
          line: script.line,
          caption: script.caption,
          prompt: script.prompt,
          request_id: requestId,
          error: "",
        });
        return { ok: true, status: "generating", detail: "Grok is rendering this week’s reel." };
      } catch (error) {
        await fail(id, error);
        return { ok: false, error: safeError(error) };
      }
    }
  }

  if (!current) {
    return { ok: false, error: "The reel could not be started." };
  }

  try {
    if (current.status === "writing") {
      return { ok: true, status: "writing", detail: "The script is still being written." };
    }
    if (current.status === "generating") {
      await sql(`update posts set updated_at = now() where id = $1`, [current.id]);
      const result = await pollVideo(current.request_id);
      if (result.status === "pending") {
        return { ok: true, status: "generating", detail: "Grok is still rendering." };
      }
      if (result.status === "failed") {
        await mark(current.id, { status: "failed", error: result.message });
        return { ok: false, error: result.message };
      }
      await mark(current.id, { status: "ready", video_url: result.url, error: "" });
      current = { ...current, status: "ready", video_url: result.url };
    }
    if (current.status === "ready" || current.status === "uploading") {
      if (current.status === "ready") {
        const claimed = await sql<{ id: string }>(
          `update posts set status = 'uploading', updated_at = now() where id = $1 and status = 'ready' returning id`,
          [current.id],
        );
        if (claimed.length === 0) {
          return { ok: true, status: "uploading", detail: "Upload already started." };
        }
      } else {
        const claimed = await sql<{ id: string }>(
          `update posts set updated_at = now()
           where id = $1 and status = 'uploading' and updated_at < now() - interval '2 minutes'
           returning id`,
          [current.id],
        );
        if (claimed.length === 0) {
          return { ok: true, status: "uploading", detail: "Upload already started." };
        }
      }
      const video = await downloadVideo(current.video_url);
      const target = await instagramTarget(owner);
      const uploaded = await uploadReel({
        token: target.token,
        igUserId: target.id,
        host: target.host,
        caption: reelCaption(current.line, current.caption),
        video,
      });
      await mark(current.id, { status: "publishing", ig_container_id: uploaded.containerId, error: "" });
      current = { ...current, status: "publishing", ig_container_id: uploaded.containerId };
    }
    if (current.status === "publishing") {
      const target = await instagramTarget(owner);
      const code = await containerStatus({
        token: target.token,
        host: target.host,
        containerId: current.ig_container_id,
      });
      if (code === "ERROR" || code === "EXPIRED") {
        await mark(current.id, { status: "failed", error: `Instagram could not finish the reel (${code}).` });
        return { ok: false, error: `Instagram could not finish the reel (${code}).` };
      }
      if (code !== "FINISHED" && code !== "PUBLISHED") {
        return { ok: true, status: "publishing", detail: "Instagram is processing the reel." };
      }
      if (code === "PUBLISHED" && current.ig_media_id) {
        return { ok: true, status: "posted", detail: "This week’s reel is on Instagram." };
      }
      const mediaId = await publishReel({
        token: target.token,
        host: target.host,
        igUserId: target.id,
        containerId: current.ig_container_id,
      });
      await mark(current.id, { status: "posted", ig_media_id: mediaId, error: "" });
      return { ok: true, status: "posted", detail: "This week’s reel is on Instagram." };
    }
    return { ok: true, status: current.status, detail: "The reel is in progress." };
  } catch (error) {
    await fail(current.id, error);
    return { ok: false, error: safeError(error) };
  }
}
