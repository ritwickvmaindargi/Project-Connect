import { ApiError } from "./api";

/**
 * One way to call the API that copes with a server that is asleep or a dropped connection (DECISIONS SW1-SW4).
 *
 * The free API host sleeps when idle and takes a minute or more to wake; meanwhile the web host's proxy gives up and
 * answers in plain text. Reads are simply repeated once the server is back. Writes (posting, applying, sending) are
 * never repeated: if the server may be asleep we first wait for /ping, which changes nothing, and then send once.
 */
const FRESH_MS = 5 * 60e3; // the host sleeps after 15 idle minutes, so an answer in the last 5 means it is awake
const WAIT_MS = 4 * 60e3; // how long to wait for a sleeping server
const PING_MS = 20e3; // one ping attempt
const PAUSE_MS = 3e3; // between attempts
const SLOW_MS = 4e3; // when to tell the person we are still waiting

const OFFLINE = "You seem to be offline. Check your internet connection and try again.";
const UNREACHABLE = "We can't reach Cohort right now. Check your internet connection, or try again in a minute.";
const UNSURE = "The connection dropped before we got an answer, so this may or may not have gone through. Please check before you try again.";

let lastAnswer = 0;
let waking: Promise<boolean> | null = null;
const rereads = new Map<string, Promise<Answer | null>>();

/** Who shows "Connecting to Cohort…" (components/ServerWait.tsx). */
const listeners = new Set<(waiting: boolean) => void>();
let waits = 0;
export function onServerWait(fn: (waiting: boolean) => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
async function showIfSlow<T>(work: Promise<T>): Promise<T> {
  let shown = false;
  const change = (by: number) => { waits += by; listeners.forEach((fn) => fn(waits > 0)); };
  const timer = setTimeout(() => { shown = true; change(1); }, SLOW_MS);
  try {
    return await work;
  } finally {
    clearTimeout(timer);
    if (shown) change(-1);
  }
}

type Answer = { status: number; ok: boolean; data: any };

/** Sends once. Null means the API itself did not answer: no connection, or the proxy's own error page. */
async function send(path: string, init: RequestInit): Promise<Answer | null> {
  try {
    const res = await fetch(`/api${path}`, { credentials: "same-origin", ...init });
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      if (res.ok || res.status >= 500) return null;
    }
    lastAnswer = Date.now();
    return { status: res.status, ok: res.ok, data };
  } catch {
    return null;
  }
}

/** Waits until the API answers /ping. Everyone who is waiting shares the same pings. False if it never did. */
function serverAwake(): Promise<boolean> {
  waking ??= (async () => {
    const until = Date.now() + WAIT_MS;
    while (Date.now() < until && navigator.onLine !== false) {
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), PING_MS);
      const r = await send("/ping", { cache: "no-store", signal: abort.signal });
      clearTimeout(timer);
      if (r?.ok) return true;
      await new Promise((done) => setTimeout(done, PAUSE_MS));
    }
    return false;
  })().finally(() => { waking = null; });
  return waking;
}

const unreachable = () => new ApiError(0, "unreachable", navigator.onLine === false ? OFFLINE : UNREACHABLE);

/** `repeatable`: a write that is harmless to send twice, such as logging in. */
export async function request(path: string, init: RequestInit & { method: string }, repeatable = false): Promise<Answer> {
  const read = init.method === "GET";
  if (!read && navigator.onLine === false) throw unreachable(); // nothing was sent, so say so plainly
  if (!read && Date.now() - lastAnswer > FRESH_MS && !(await showIfSlow(serverAwake()))) throw unreachable();
  const first = send(path, init);
  let r = await (read ? showIfSlow(first) : first);
  if (r) return r;
  lastAnswer = 0;
  if (!read && !repeatable) throw new ApiError(0, "unsure", UNSURE);
  const again = async () => ((await showIfSlow(serverAwake())) ? send(path, init) : null);
  if (read) {
    // Pages that check every few seconds (chat) would otherwise pile up and all ask at once when the server is back.
    if (!rereads.has(path)) rereads.set(path, again().finally(() => rereads.delete(path)));
    r = await rereads.get(path)!;
  } else r = await again();
  if (!r) throw unreachable();
  return r;
}
