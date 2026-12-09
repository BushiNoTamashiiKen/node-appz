"use client";

import { useEffect, useRef, useState } from "react";
import { TIMEZONES, WEEKDAY_NAMES, type Lane } from "../lib/pure";
import type { DeskState, PublicPost } from "../lib/store";

const EXAMPLE = {
  line: "I said be normal",
  caption: "tag whoever this is about.",
  prompt:
    "A polite office assistant is asked to file one folder and instead builds a tiny cardboard city across the conference table, then looks quietly proud.",
};

const STATUS: Record<string, string> = {
  writing: "Writing the bit",
  generating: "Grok is rendering",
  ready: "Rendered, sending to Instagram",
  uploading: "Sending to Instagram",
  publishing: "Instagram is posting",
  posted: "On Instagram",
  failed: "Stopped",
  waiting: "Waiting for the weekly slot",
};

export default function Desk({ initial }: { initial: DeskState }) {
  const [state, setState] = useState(initial);
  const [draft, setDraft] = useState(initial.settings);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    if (!state.active) return;
    const timer = setInterval(() => {
      void work("advance");
    }, 5000);
    return () => clearInterval(timer);
  }, [state.active?.id, state.active?.status]);

  async function work(action: "start" | "advance", force = false) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const response = await fetch("/api/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, force }),
      });
      const payload = (await response.json()) as { error?: string; detail?: string; state?: DeskState };
      if (payload.state) {
        setState(payload.state);
        setDraft(payload.state.settings);
      }
      setNotice(payload.error || payload.detail || "");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await fetch("/api/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft),
      });
      if (!response.ok) {
        setNotice("The schedule did not save.");
        return;
      }
      const next = (await response.json()) as DeskState;
      setState(next);
      setDraft(next.settings);
      setNotice("Schedule saved.");
    } finally {
      setBusy(false);
    }
  }

  async function checkInstagram() {
    setBusy(true);
    try {
      const response = await fetch("/api/instagram", { method: "POST" });
      const payload = (await response.json()) as { error?: string; username?: string; state?: DeskState };
      if (payload.state) setState(payload.state);
      setNotice(payload.error || (payload.username ? `Instagram is @${payload.username}` : "Instagram answered."));
    } finally {
      setBusy(false);
    }
  }

  const live = state.mode === "live";
  const reel = state.active ?? state.history.find((post) => post.status === "posted") ?? null;

  return (
    <main className="shell">
      <p className="kicker">Weekly desk</p>
      <h1>Be Serious</h1>
      <p className="lede">
        One humor reel a week. His new Grok account writes and renders it. Instagram posts it on {state.nextRun}.
      </p>
      {state.simulated ? (
        <p className="banner">Local preview. The signed-in viewer is simulated.</p>
      ) : null}
      {state.preview ? (
        <p className="banner">This is the preview host. Rendering and posting run on the live desk.</p>
      ) : null}
      {state.mode === "sample" && !state.preview ? (
        <p className="banner">
          Sample desk. Rendering starts after the new Grok account key and the Instagram token are added.
        </p>
      ) : null}

      <div className="layout">
        <form className="panel" onSubmit={save}>
          <h2>This week</h2>
          <dl className="facts">
            <div>
              <dt>Grok account</dt>
              <dd className={state.grokConnected ? "ok" : "wait"}>
                {state.grokConnected ? "Key in place" : "Add the new key"}
              </dd>
            </div>
            <div>
              <dt>Instagram</dt>
              <dd className={state.instagramConnected ? "ok" : "wait"}>
                {state.instagramUsername
                  ? `@${state.instagramUsername}`
                  : state.instagramConnected
                    ? "Token in place"
                    : "Add the token"}
              </dd>
            </div>
            <div>
              <dt>Weekly run</dt>
              <dd className={state.cronReady ? "ok" : "wait"}>{state.cronReady ? "Armed" : "Add the worker secret"}</dd>
            </div>
          </dl>

          <div className="lanes" role="group" aria-label="Joke">
            {(
              [
                ["grok", "Grok is the joke"],
                ["person", "A person is the joke"],
                ["character", "One character"],
              ] as [Lane, string][]
            ).map(([lane, label]) => (
              <button
                key={lane}
                type="button"
                aria-pressed={draft.lane === lane}
                onClick={() => setDraft({ ...draft, lane })}
              >
                {label}
              </button>
            ))}
          </div>

          {draft.lane === "character" ? (
            <label>
              Character name
              <input
                value={draft.characterName}
                maxLength={40}
                onChange={(event) => setDraft({ ...draft, characterName: event.target.value })}
              />
            </label>
          ) : null}

          <label>
            Day
            <select
              value={draft.weekday}
              onChange={(event) => setDraft({ ...draft, weekday: Number(event.target.value) })}
            >
              {WEEKDAY_NAMES.map((name, index) => (
                <option key={name} value={index}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Hour
            <select
              value={draft.hour}
              onChange={(event) => setDraft({ ...draft, hour: Number(event.target.value) })}
            >
              {Array.from({ length: 24 }, (_, hour) => (
                <option key={hour} value={hour}>
                  {String(hour).padStart(2, "0")}:00
                </option>
              ))}
            </select>
          </label>
          <label>
            Time zone
            <select
              value={draft.timezone}
              onChange={(event) => setDraft({ ...draft, timezone: event.target.value })}
            >
              {(TIMEZONES as readonly string[]).includes(draft.timezone) ? null : (
                <option value={draft.timezone}>{draft.timezone}</option>
              )}
              {TIMEZONES.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
            />
            Post every week
          </label>
          <div className="actions">
            <button className="primary" type="submit" disabled={busy}>
              Save schedule
            </button>
            <button className="ghost" type="button" disabled={busy || !state.instagramConnected} onClick={() => void checkInstagram()}>
              Check Instagram
            </button>
          </div>
        </form>

        <section className="stage">
          <div className="reel">
            <div className="phone">
              {reel?.videoUrl ? <video src={reel.videoUrl} controls playsInline /> : null}
              <div className="still" hidden={Boolean(reel?.videoUrl)}>
                <p>{reel?.line || EXAMPLE.line}</p>
              </div>
              <span className="badge">{live && reel ? STATUS[reel.status] || reel.status : "Example"}</span>
            </div>
            <div className="copy">
              <h3>{live ? state.weekKey : "Sample week"}</h3>
              <p>{reel?.caption || EXAMPLE.caption}</p>
              <p className="scene">{reel?.prompt || EXAMPLE.prompt}</p>
              {reel?.error ? <p className="error">{reel.error}</p> : null}
              <div className="actions">
                <button
                  className="primary"
                  type="button"
                  disabled={!live || busy || Boolean(state.active)}
                  onClick={() => void work("start", state.postedThisWeek > 0)}
                >
                  {state.active ? STATUS[state.active.status] || "Working" : "Cut this week’s reel"}
                </button>
              </div>
              <p className="notice" role="status">
                {notice}
              </p>
            </div>
          </div>

          {state.history.length > 0 ? (
            <div className="history">
              <h2>Already cut</h2>
              <ul>
                {state.history.map((post) => (
                  <HistoryRow key={post.id} post={post} timeZone={state.settings.timezone} />
                ))}
              </ul>
            </div>
          ) : null}

          <details className="setup" open={state.mode === "sample"}>
            <summary>How the accounts connect</summary>
            <ol>
              <li>He creates a new Grok account and an API key for it at console.x.ai.</li>
              <li>
                Add that key as <code>XAI_API_KEY</code>. The desk reads that key on the server.
              </li>
              <li>
                The Instagram account is a professional account linked to a Facebook Page. Put a content-publishing
                token in <code>IG_ACCESS_TOKEN</code>.
              </li>
              <li>
                Add <code>CRON_SECRET</code> so the hourly worker can post on the saved day, after that hour, once
                this week.
              </li>
              <li>Turn on Instagram’s AI label for the account. Each reel is a Grok render.</li>
            </ol>
          </details>
        </section>
      </div>
    </main>
  );
}

function HistoryRow({ post, timeZone }: { post: PublicPost; timeZone: string }) {
  const when = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(post.createdAt));
  return (
    <li>
      <time dateTime={post.createdAt}>{when}</time>
      <span>{post.line || post.caption || "Untitled"}</span>
      <span>{STATUS[post.status] || post.status}</span>
    </li>
  );
}
