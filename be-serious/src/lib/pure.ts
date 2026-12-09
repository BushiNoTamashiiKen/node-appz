export const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export const TIMEZONES = [
  "Europe/Berlin",
  "Europe/London",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "UTC",
] as const;

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export type Lane = "grok" | "person" | "character";

export type Schedule = {
  weekday: number;
  hour: number;
  timezone: string;
};

export function zonedParts(date: Date, timeZone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  weekday: number;
} {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });
  const parts = fmt.formatToParts(date);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  let hour = Number(read("hour"));
  if (hour === 24) hour = 0;
  const weekday = WEEKDAY_SHORT.indexOf(read("weekday"));
  return {
    year: Number(read("year")),
    month: Number(read("month")),
    day: Number(read("day")),
    hour,
    weekday,
  };
}

export function isoWeekKey(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export function currentWeekKey(now: Date, timeZone: string): string {
  const parts = zonedParts(now, timeZone);
  return isoWeekKey(parts.year, parts.month, parts.day);
}

export function isDue(now: Date, schedule: Schedule): boolean {
  const parts = zonedParts(now, schedule.timezone);
  return parts.weekday === schedule.weekday && parts.hour >= schedule.hour;
}

export function nextRunLabel(schedule: Schedule): string {
  const name = WEEKDAY_NAMES[schedule.weekday] ?? "Sunday";
  return `${name}, ${String(schedule.hour).padStart(2, "0")}:00 ${schedule.timezone}`;
}

export function reelCaption(line: string, caption: string): string {
  const title = line.trim();
  const send = caption.trim();
  if (title && send && title.toLowerCase() !== send.toLowerCase()) {
    return `${title}\n\n${send}`;
  }
  return send || title;
}

export function parseScript(raw: string): { prompt: string; line: string; caption: string } {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("Grok did not return a script");
  }
  const json = JSON.parse(raw.slice(start, end + 1)) as {
    prompt?: unknown;
    line?: unknown;
    caption?: unknown;
  };
  const prompt = String(json.prompt ?? "").trim().slice(0, 2000);
  const line = String(json.line ?? "").trim().slice(0, 80);
  const caption = String(json.caption ?? "").trim().slice(0, 300);
  if (prompt.length < 20) {
    throw new Error("Grok returned an empty scene");
  }
  return { prompt, line, caption };
}

export function assertVideoHost(raw: string): URL {
  const url = new URL(raw);
  const host = url.hostname.toLowerCase();
  const allowed = host === "vidgen.x.ai" || host.endsWith(".x.ai");
  if (url.protocol !== "https:" || !allowed) {
    throw new Error(`Video host ${host || "unknown"} was not recognized`);
  }
  return url;
}

export function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message : "Something went wrong";
  return message.replace(/Bearer\s+\S+/gi, "Bearer [redacted]").replace(/sk-[A-Za-z0-9_-]+/g, "[redacted]").slice(0, 280);
}

const LANES = new Set<Lane>(["grok", "person", "character"]);

export function cleanSettings(input: {
  lane?: unknown;
  characterName?: unknown;
  weekday?: unknown;
  hour?: unknown;
  timezone?: unknown;
  enabled?: unknown;
}): {
  lane: Lane;
  characterName: string;
  weekday: number;
  hour: number;
  timezone: string;
  enabled: boolean;
} {
  const lane = LANES.has(input.lane as Lane) ? (input.lane as Lane) : "grok";
  const characterName = String(input.characterName ?? "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, 40);
  const weekday = Number(input.weekday);
  const hour = Number(input.hour);
  const requested = String(input.timezone ?? "Europe/Berlin");
  const known = new Set<string>(TIMEZONES);
  let timezone = known.has(requested) ? requested : "Europe/Berlin";
  try {
    Intl.DateTimeFormat("en-US", { timeZone: requested }).format(new Date());
    if (requested.length < 80 && /^[A-Za-z0-9_+\-/]+$/.test(requested)) timezone = requested;
  } catch {
    timezone = "Europe/Berlin";
  }
  return {
    lane,
    characterName,
    weekday: Number.isInteger(weekday) && weekday >= 0 && weekday <= 6 ? weekday : 0,
    hour: Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 18,
    timezone,
    enabled: input.enabled !== false,
  };
}
