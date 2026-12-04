/**
 * A hash-chained log: every entry commits to the one before it, so editing,
 * removing or reordering an entry breaks verification from that point on.
 * This is tamper-evident, not tamper-proof: whoever can rewrite the whole chain
 * can also recompute it, so the head hash should be kept somewhere else.
 */

export type LogEntry = {
  seq: number;
  at: string;
  action: string;
  subject: string;
  detail: string;
  prev: string;
  hash: string;
};

export const GENESIS = "0".repeat(64);

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const payload = (e: Omit<LogEntry, "hash">) => JSON.stringify([e.seq, e.at, e.action, e.subject, e.detail, e.prev]);

export async function appendEntry(
  log: LogEntry[],
  e: { at: string; action: string; subject: string; detail: string },
): Promise<LogEntry[]> {
  const prev = log.length ? log[log.length - 1].hash : GENESIS;
  const base = { seq: log.length, ...e, prev };
  return [...log, { ...base, hash: await sha256Hex(payload(base)) }];
}

export type Verification = { ok: true } | { ok: false; brokenAt: number };

export async function verifyChain(log: LogEntry[], expectedHead?: string): Promise<Verification> {
  let prev = GENESIS;
  for (let i = 0; i < log.length; i++) {
    const e = log[i];
    if (e.seq !== i || e.prev !== prev) return { ok: false, brokenAt: i };
    const { hash, ...rest } = e;
    if ((await sha256Hex(payload(rest))) !== hash) return { ok: false, brokenAt: i };
    prev = hash;
  }
  if (expectedHead !== undefined && prev !== expectedHead) return { ok: false, brokenAt: log.length };
  return { ok: true };
}
