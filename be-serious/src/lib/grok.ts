import type { Lane } from "./pure";
import { parseScript } from "./pure";

function key(): string {
  const value = process.env.XAI_API_KEY?.trim() ?? "";
  if (value === "") throw new Error("The Grok account key is not set");
  return value;
}

async function grok(path: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(`https://api.x.ai${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${key()}`,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const payload = (await response.json().catch(() => ({}))) as {
    error?: { message?: string } | string;
    [key: string]: unknown;
  };
  if (!response.ok) {
    const message =
      typeof payload.error === "string"
        ? payload.error
        : payload.error?.message || `Grok refused the request (${response.status})`;
    throw new Error(message);
  }
  return payload;
}

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) return String(part.text ?? "");
        return "";
      })
      .join("");
  }
  return "";
}

export async function writeScript(input: {
  lane: Lane;
  characterName: string;
  recentPrompts: string[];
}): Promise<{ prompt: string; line: string; caption: string }> {
  const laneNote =
    input.lane === "person"
      ? "The laugh is a kind of person the viewer already knows. Invent a fictional adult. The caption tells them to tag that person."
      : input.lane === "character"
        ? `The same original character appears every week: ${input.characterName || "an unnamed original character"}. Describe that character the same way each time. Fictional, adult, not based on a real person.`
        : "The laugh is a helpful assistant who was asked to be normal and did the opposite. The assistant is fictional. No logos.";

  const recent = input.recentPrompts.filter(Boolean).slice(0, 8);
  const payload = await grok("/v1/chat/completions", {
    method: "POST",
    body: JSON.stringify({
      model: "grok-4.7",
      stream: false,
      messages: [
        {
          role: "system",
          content:
            "You write one 8-second vertical comedy video for an Instagram humor page. Return only JSON with keys prompt, line, and caption. prompt is the scene for a text-to-video model: one visual joke that lands by the end, understandable with the sound off. No words rendered in the picture, no logos, no watermarks, no split screens. Fictional adults only. No real people, no celebrities, no minors, no sexual content, no hate, no graphic violence. line is up to seven lowercase words, a deadpan title. caption is one lowercase line telling a viewer who to tag. No hashtags.",
        },
        {
          role: "user",
          content: `${laneNote}\nAvoid these recent scenes:\n${recent.map((prompt) => `- ${prompt}`).join("\n") || "- none yet"}`,
        },
      ],
    }),
  });
  const choices = (payload as { choices?: { message?: { content?: unknown } }[] }).choices;
  return parseScript(messageText(choices?.[0]?.message?.content));
}

export async function startVideo(prompt: string): Promise<string> {
  const payload = (await grok("/v1/videos/generations", {
    method: "POST",
    body: JSON.stringify({
      model: "grok-imagine-video-1.5",
      prompt,
      duration: 8,
      aspect_ratio: "9:16",
      resolution: "720p",
    }),
  })) as { request_id?: string };
  if (!payload.request_id) throw new Error("Grok did not start a video");
  return payload.request_id;
}

export async function pollVideo(requestId: string): Promise<
  | { status: "pending" }
  | { status: "done"; url: string }
  | { status: "failed"; message: string }
> {
  if (!/^[A-Za-z0-9-]{8,80}$/.test(requestId)) {
    throw new Error("Video request id was not recognized");
  }
  const payload = (await grok(`/v1/videos/${requestId}`, { method: "GET" })) as {
    status?: string;
    video?: { url?: string; respect_moderation?: boolean };
    error?: { message?: string };
  };
  if (payload.status === "done") {
    const moderated =
      payload.video?.respect_moderation ??
      (payload as { respect_moderation?: boolean }).respect_moderation;
    if (moderated === false) {
      return { status: "failed", message: "Grok held this video back" };
    }
    if (!payload.video?.url) return { status: "failed", message: "Grok finished without a video" };
    return { status: "done", url: payload.video.url };
  }
  if (payload.status === "failed") {
    return { status: "failed", message: payload.error?.message || "Grok could not render this video" };
  }
  return { status: "pending" };
}
