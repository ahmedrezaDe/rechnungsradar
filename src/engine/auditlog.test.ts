import { describe, expect, it } from "vitest";
import { appendEntry, verifyChain, GENESIS, type LogEntry } from "./auditlog";

async function build(n: number): Promise<LogEntry[]> {
  let log: LogEntry[] = [];
  for (let i = 0; i < n; i++) {
    log = await appendEntry(log, { at: `2026-12-0${i + 1}T10:00:00Z`, action: "received", subject: `RE-${i}`, detail: "verdict ok" });
  }
  return log;
}

describe("audit log hash chain", () => {
  it("starts from the genesis hash and links each entry to the previous", async () => {
    const log = await build(3);
    expect(log[0].prev).toBe(GENESIS);
    expect(log[1].prev).toBe(log[0].hash);
    expect(log[2].prev).toBe(log[1].hash);
    expect(log.map((e) => e.seq)).toEqual([0, 1, 2]);
  });
  it("verifies an untouched chain", async () => {
    expect(await verifyChain(await build(4))).toEqual({ ok: true });
  });
  it("detects an edited entry", async () => {
    const log = await build(4);
    log[1] = { ...log[1], detail: "verdict ok (edited)" };
    expect(await verifyChain(log)).toEqual({ ok: false, brokenAt: 1 });
  });
  it("detects an entry that was edited and re-hashed on its own", async () => {
    const log = await build(4);
    const forged = (await appendEntry(log.slice(0, 1), { at: log[1].at, action: "received", subject: "RE-1", detail: "forged" }))[1];
    log[1] = forged;
    expect(await verifyChain(log)).toEqual({ ok: false, brokenAt: 2 });
  });
  it("detects a removed entry", async () => {
    const log = await build(4);
    log.splice(1, 1);
    const r = await verifyChain(log);
    expect(r.ok).toBe(false);
  });
  it("detects swapped entries", async () => {
    const log = await build(4);
    [log[1], log[2]] = [log[2], log[1]];
    expect((await verifyChain(log)).ok).toBe(false);
  });
  it("cannot see truncation of the tail unless the head hash was kept elsewhere", async () => {
    const log = await build(4);
    const head = log[3].hash;
    const cut = log.slice(0, 3);
    expect(await verifyChain(cut)).toEqual({ ok: true });
    expect((await verifyChain(cut, head)).ok).toBe(false);
  });
  it("accepts the full chain against the kept head hash", async () => {
    const log = await build(4);
    expect(await verifyChain(log, log[3].hash)).toEqual({ ok: true });
  });
});
