// The ping to the owner's chief of staff bot (a Grok Bot webhook routine). It carries a fixed
// sentence and a link to the app: no task titles, no private content. Pure web-standard code so it
// also runs under Node in tests. Never throws.
export type PingResult = { ok: boolean; status: number; attempts: number };

export async function sendPing(url: string, key: string, appUrl: string,
                               doFetch: typeof fetch = fetch, waitMs = 600): Promise<PingResult> {
  if (!/^https:\/\//.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) return { ok: false, status: 0, attempts: 0 };
  const body = JSON.stringify({ event: "needs_you", message: "Something needs you in Quorumplane.", link: appUrl });
  let status = 0, attempts = 0;
  for (let i = 0; i < 3; i++) {
    attempts++;
    try {
      const r = await doFetch(url, { method: "POST", signal: AbortSignal.timeout(5000), body,
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" } });
      status = r.status;
      if (r.ok) return { ok: true, status, attempts };
      if (status >= 400 && status < 500 && status !== 429) break; // a refusal will not change on retry
    } catch { status = 0; }
    if (i < 2) await new Promise((res) => setTimeout(res, waitMs * (i + 1)));
  }
  return { ok: false, status, attempts };
}
