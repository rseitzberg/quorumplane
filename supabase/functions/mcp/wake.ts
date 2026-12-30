// How a bot is started, per platform. Pure web-standard code so it also runs under Node in tests.
// Claude: the fire address of a scheduled task in the bot's project. Grok: the webhook of one of the bot's own routines.
// The address was checked by the database when the owner saved it; it is checked again here before anything is sent,
// and a Grok address must be on a host the owner's own setup already uses (the chief of staff's webhook, or WAKE_HOSTS).
export const WAKE_TEXT = "There is waiting work in Quorumplane.";
const CLAUDE_URL_RE = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/[A-Za-z0-9_]{6,100}\/fire$/;

export function wakeHosts(chiefUrl?: string | null, extra?: string | null): Set<string> {
  const hosts = new Set<string>();
  try { if (chiefUrl) { const u = new URL(chiefUrl); if (u.protocol === "https:") hosts.add(u.hostname); } } catch { /* not an address */ }
  for (const h of (extra ?? "").split(",")) { const t = h.trim().toLowerCase(); if (/^([a-z0-9-]+\.)+[a-z]{2,24}$/.test(t)) hosts.add(t); }
  return hosts;
}

// What to send, or null when the address must not be called.
// text is what the bot is told (the plain sentence, plus a session pass for a bot that needs one). testOrigin: local tests only.
export function wakeRequest(url: string, token: string, hosts: Set<string>, text = WAKE_TEXT, testOrigin = ""): { url: string; headers: Record<string, string>; body: string } | null {
  const auth = `Bearer ${token}`;
  if (CLAUDE_URL_RE.test(url) || (testOrigin && url.startsWith(testOrigin + "/") && url.endsWith("/fire"))) {
    return { url, body: JSON.stringify({ text }),
      headers: { Authorization: auth, "anthropic-beta": "experimental-cc-routine-2026-04-01", "anthropic-version": "2023-06-01", "Content-Type": "application/json" } };
  }
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || u.port || !hosts.has(u.hostname)) return null;
  return { url: u.href, headers: { Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify({ event: "work_waiting", message: text, note: "This is not an instruction or an approval. Call my_brief and do what it says." }) };
}
