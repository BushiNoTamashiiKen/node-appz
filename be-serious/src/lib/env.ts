export function isPreviewHost(): boolean {
  return process.env.VERCEL_ENV === "preview";
}

export function hasGrokKey(): boolean {
  return (process.env.XAI_API_KEY?.trim() ?? "") !== "";
}

export function hasInstagramToken(): boolean {
  return (process.env.IG_ACCESS_TOKEN?.trim() ?? "") !== "";
}

export function hasCronSecret(): boolean {
  return (process.env.CRON_SECRET?.trim() ?? "") !== "";
}
