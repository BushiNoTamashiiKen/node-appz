import { sql } from "./db";
import { resolveInstagram } from "./instagram";
import { hasCronSecret, hasGrokKey, hasInstagramToken } from "./env";
import {
  cleanSettings,
  currentWeekKey,
  isDue,
  nextRunLabel,
  type Lane,
} from "./pure";

export type PublicPost = {
  id: string;
  status: string;
  lane: string;
  line: string;
  caption: string;
  prompt: string;
  error: string;
  videoUrl: string;
  igMediaId: string;
  createdAt: string;
};

export type DeskState = {
  viewerName: string;
  simulated: boolean;
  preview: boolean;
  mode: "live" | "sample";
  grokConnected: boolean;
  instagramConnected: boolean;
  instagramUsername: string;
  cronReady: boolean;
  settings: {
    lane: Lane;
    characterName: string;
    weekday: number;
    hour: number;
    timezone: string;
    enabled: boolean;
  };
  nextRun: string;
  weekKey: string;
  postedThisWeek: number;
  active: PublicPost | null;
  history: PublicPost[];
};

type SettingsRow = DeskState["settings"] & {
  ig_username: string;
};

function mapPost(row: {
  id: string;
  status: string;
  lane: string;
  line: string;
  caption: string;
  prompt: string;
  error: string;
  video_url: string;
  ig_media_id: string;
  created_at: Date | string;
}): PublicPost {
  return {
    id: row.id,
    status: row.status,
    lane: row.lane,
    line: row.line,
    caption: row.caption,
    prompt: row.prompt,
    error: row.error,
    videoUrl: row.video_url,
    igMediaId: row.ig_media_id,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function ensureSettings(owner: string): Promise<void> {
  await sql(`insert into settings (owner) values ($1) on conflict (owner) do nothing`, [owner]);
}

export async function loadState(input: {
  owner: string;
  viewerName: string;
  simulated: boolean;
  preview: boolean;
}): Promise<DeskState> {
  await ensureSettings(input.owner);
  const settingsRows = await sql<{
    lane: Lane;
    character_name: string;
    weekday: number;
    hour: number;
    timezone: string;
    enabled: boolean;
    ig_username: string;
  }>(
    `select lane, character_name, weekday, hour, timezone, enabled, ig_username from settings where owner = $1`,
    [input.owner],
  );
  const row = settingsRows[0];
  const settings: SettingsRow = {
    lane: row?.lane ?? "grok",
    characterName: row?.character_name ?? "",
    weekday: row?.weekday ?? 0,
    hour: row?.hour ?? 18,
    timezone: row?.timezone ?? "Europe/Berlin",
    enabled: row?.enabled ?? true,
    ig_username: row?.ig_username ?? "",
  };
  const posts = await sql<{
    id: string;
    status: string;
    lane: string;
    line: string;
    caption: string;
    prompt: string;
    error: string;
    video_url: string;
    ig_media_id: string;
    created_at: string;
  }>(
    `select id, status, lane, line, caption, prompt, error, video_url, ig_media_id, created_at
     from posts where owner = $1 and sample = false order by created_at desc limit 12`,
    [input.owner],
  );
  const mapped = posts.map(mapPost);
  const active = mapped.find((post) =>
    ["writing", "generating", "ready", "uploading", "publishing"].includes(post.status),
  );
  const postedRows = await sql<{ n: number }>(
    `select count(*)::int as n from posts where owner = $1 and week_key = $2 and status = 'posted'`,
    [input.owner, currentWeekKey(new Date(), settings.timezone)],
  );
  const live = hasGrokKey() && hasInstagramToken() && !input.preview;
  return {
    viewerName: input.viewerName,
    simulated: input.simulated,
    preview: input.preview,
    mode: live ? "live" : "sample",
    grokConnected: hasGrokKey(),
    instagramConnected: hasInstagramToken(),
    instagramUsername: settings.ig_username,
    cronReady: hasCronSecret() && !input.preview,
    settings: {
      lane: settings.lane,
      characterName: settings.characterName,
      weekday: settings.weekday,
      hour: settings.hour,
      timezone: settings.timezone,
      enabled: settings.enabled,
    },
    nextRun: nextRunLabel(settings),
    weekKey: currentWeekKey(new Date(), settings.timezone),
    postedThisWeek: Number(postedRows[0]?.n ?? 0),
    active: active ?? null,
    history: mapped.filter((post) => post.id !== active?.id),
  };
}

export async function saveSettings(
  owner: string,
  input: unknown,
): Promise<DeskState["settings"]> {
  const body = (input ?? {}) as Record<string, unknown>;
  const clean = cleanSettings({
    lane: body.lane,
    characterName: body.characterName,
    weekday: body.weekday,
    hour: body.hour,
    timezone: body.timezone,
    enabled: body.enabled,
  });
  await ensureSettings(owner);
  await sql(
    `update settings
     set lane = $2, character_name = $3, weekday = $4, hour = $5, timezone = $6, enabled = $7, updated_at = now()
     where owner = $1`,
    [owner, clean.lane, clean.characterName, clean.weekday, clean.hour, clean.timezone, clean.enabled],
  );
  return clean;
}

export async function rememberInstagram(owner: string): Promise<{ username: string; id: string }> {
  const token = process.env.IG_ACCESS_TOKEN?.trim() ?? "";
  if (token === "") throw new Error("Instagram is not connected");
  const account = await resolveInstagram(token);
  await ensureSettings(owner);
  await sql(
    `update settings set ig_username = $2, ig_user_id = $3, ig_host = $4, updated_at = now() where owner = $1`,
    [owner, account.username, account.id, account.host],
  );
  return { username: account.username, id: account.id };
}

export async function listDueOwners(now: Date): Promise<string[]> {
  const rows = await sql<{ owner: string; weekday: number; hour: number; timezone: string; enabled: boolean }>(
    `select owner, weekday, hour, timezone, enabled from settings where enabled = true`,
  );
  const ready: string[] = [];
  for (const row of rows) {
    const active = await sql<{ n: number }>(
      `select count(*)::int as n from posts
       where owner = $1 and status in ('writing', 'generating', 'ready', 'uploading', 'publishing')`,
      [row.owner],
    );
    if (Number(active[0]?.n ?? 0) > 0) {
      ready.push(row.owner);
      continue;
    }
    if (!isDue(now, row)) continue;
    const weekKey = currentWeekKey(now, row.timezone);
    const posted = await sql<{ n: number }>(
      `select count(*)::int as n from posts where owner = $1 and week_key = $2 and status = 'posted'`,
      [row.owner, weekKey],
    );
    if (Number(posted[0]?.n ?? 0) === 0) ready.push(row.owner);
  }
  return ready;
}
