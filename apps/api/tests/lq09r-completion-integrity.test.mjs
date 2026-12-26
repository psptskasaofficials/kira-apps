import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const wt = path.resolve(import.meta.dirname, "../../..");
const api = path.resolve(import.meta.dirname, "..");
const esbuild = path.join(wt, "node_modules/.pnpm/@esbuild+win32-x64@0.28.2/node_modules/@esbuild/win32-x64/esbuild.exe");
const wranglerJs = path.join(wt, "node_modules/.pnpm/wrangler@4.177.0/node_modules/wrangler/bin/wrangler.js");
const wranglerCli = path.join(wt, "node_modules/.pnpm/wrangler@4.177.0/node_modules/wrangler/wrangler-dist/cli.js");

async function loadPlatformProxy() {
  const m = await import(pathToFileURL(wranglerCli).href);
  return m.getPlatformProxy;
}
async function loadIndexBundle() {
  const out = path.join(os.tmpdir(), `kira-lq09r-${Date.now()}-${Math.random().toString(16).slice(2)}.mjs`);
  execFileSync(esbuild, [path.join(api, "src/index.ts"), "--bundle", "--platform=node", "--format=esm", "--target=node22", `--outfile=${out}`], { stdio: "pipe" });
  return await import(pathToFileURL(out).href + `?t=${Date.now()}`);
}
function applyMigrationsLocal(persistPath) {
  try {
    execFileSync(process.execPath, [wranglerJs, "d1", "migrations", "apply", "DB", "--local", "--persist-to", persistPath, "--config", path.join(api, "wrangler.toml")], { cwd: api, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) { /* verify by use */ }
}

const CHILD = "c1";
const TOKEN = "tok_abc";
const COMP = "math_sd4_fractions_meaning_compare";
async function sha256Hex(input) {
  const bytes = new TextEncoder().encode(input);
  const h = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(h)).map((b)=>b.toString(16).padStart(2,"0")).join("");
}
async function seedSession(db, { id, stage = "learn", status = "active", created_at = "2026-12-20T00:00:00Z" }) {
  const hash = await sha256Hex(TOKEN);
  await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text)
    VALUES (?1,?2,'math',?3,?4,?5,NULL,?6,?7,NULL,NULL)`).bind(id, CHILD, COMP, stage, status, hash, created_at).run();
}
async function seedEvidence(db, { id, session, indicator = "I1", answer = "correct", reasoning = "adequate", evidence = "adequate", is_transfer = 0, help = "none", created_at = "2026-12-20T00:01:00Z" }) {
  await db.prepare(`INSERT INTO learning_evidence (id,session_id,child_id,indicator_id,answer_result,reasoning_quality,evidence_quality,misconception_tag,help_level,confidence_signal,is_transfer,created_at)
    VALUES (?1,?2,?3,?4,?5,?6,?7,NULL,?8,'high',?9,?10)`).bind(id, session, CHILD, indicator, answer, reasoning, evidence, help, is_transfer, created_at).run();
}
function req(url, body, method = "POST") {
  return new Request(url, { method, headers: { "content-type": "application/json", "origin": "http://localhost:3000" }, body: body ? JSON.stringify(body) : undefined });
}

function wrapDbFailOnWrite(db, { failOnWriteCount = 9999, matchSql = null }) {
  let writes = 0;
  return new Proxy(db, {
    get(target, prop) {
      if (prop === "prepare") {
        return (sql) => {
          let boundStmt = target.prepare(sql);
          const isWrite = /^\s*(INSERT|UPDATE|DELETE|REPLACE)/i.test(sql);
          const matches = !matchSql || matchSql.test(sql);
          const wrapper = {
            bind(...args) { boundStmt = boundStmt.bind(...args); return wrapper; },
            async run(...args) {
              if (isWrite && matches) {
                writes += 1;
                if (writes >= failOnWriteCount) throw new Error(`INJECTED_WRITE_FAIL:${writes}:${sql.slice(0, 60)}`);
              }
              return boundStmt.run(...args);
            },
            async all(...args) { return boundStmt.all(...args); },
            async first(...args) { return boundStmt.first(...args); },
            async raw(...args) { return boundStmt.raw(...args); },
          };
          return wrapper;
        };
      }
      if (prop === "batch") {
        return async (stmts) => target.batch(stmts);
      }
      return target[prop];
    }
  });
}

async function setup() {
  const getPlatformProxy = await loadPlatformProxy();
  const mod = await loadIndexBundle();
  const fetcher = mod.default;
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-lq09r-"));
  const persistPath = path.join(base, "persist");
  fs.mkdirSync(persistPath, { recursive: true });
  applyMigrationsLocal(persistPath);
  const proxy = await getPlatformProxy({ configPath: path.join(api, "wrangler.toml"), persist: { path: path.join(persistPath, "v3") }, remoteBindings: false });
  const env = { ...proxy.env, PLAYGROUND_ACCESS_CODE: "test", ALLOWED_ORIGIN: "http://localhost:3000" };
  return { proxy, env, fetcher };
}

async function readState(db, sessionId) {
  const sess = await db.prepare(`SELECT id,status,stage,completed_at,summary_text FROM learning_sessions WHERE id=?1`).bind(sessionId).first();
  const mastery = (await db.prepare(`SELECT subcompetency_id,level,evidence_count,mean_score FROM mastery_state WHERE child_id=?1 AND competency_id=?2 ORDER BY subcompetency_id`).bind(CHILD, COMP).all()).results;
  const memory = await db.prepare(`SELECT next_step,memory_json FROM learning_memory WHERE child_id=?1 AND competency_id=?2`).bind(CHILD, COMP).first();
  const evCount = (await db.prepare(`SELECT COUNT(*) as n FROM learning_evidence WHERE session_id=?1`).bind(sessionId).all()).results[0].n;
  return { sess, mastery, memory, evCount };
}

test("LQ-09R: normal, repeated, and concurrent completion are idempotent and consistent", async () => {
  const { proxy, env, fetcher } = await setup();
  try {
    await seedSession(env.DB, { id: "sN" });
    await seedEvidence(env.DB, { id: "eN1", session: "sN", indicator: "I1" });
    await seedEvidence(env.DB, { id: "eN2", session: "sN", indicator: "I2", is_transfer: 0 });

    const c1 = await fetcher.fetch(req("https://local/v1/learning/sessions/sN/complete", { child_id: CHILD, session_token: TOKEN }), env);
    const b1 = await c1.json();
    assert.equal(c1.status, 200, `normal complete: ${JSON.stringify(b1)}`);
    assert.equal(b1.status, "completed");
    assert.ok(b1.mastery);

    const s1 = await readState(env.DB, "sN");
    assert.equal(s1.sess.status, "completed");
    assert.equal(s1.sess.stage, "progress");
    assert.ok(s1.sess.completed_at);
    assert.ok(s1.sess.summary_text);
    assert.ok(s1.mastery.length >= 1);
    assert.ok(s1.memory?.next_step);

    // Repeated completion (after completed) => no rewrite of timestamp/summary, same mastery
    const c2 = await fetcher.fetch(req("https://local/v1/learning/sessions/sN/complete", { child_id: CHILD, session_token: TOKEN }), env);
    const b2 = await c2.json();
    assert.equal(c2.status, 200);
    assert.equal(b2.status, "completed");
    const s2 = await readState(env.DB, "sN");
    assert.equal(s2.sess.completed_at, s1.sess.completed_at, "completed_at must not change on repeated completion");
    assert.equal(s2.sess.summary_text, s1.sess.summary_text, "summary must not change on repeated completion");
    assert.deepEqual(s2.mastery, s1.mastery);
    assert.deepEqual(s2.memory, s1.memory);
    assert.equal(s2.evCount, s1.evCount);

    // Concurrent completion requests (on a fresh active session)
    await seedSession(env.DB, { id: "sC" });
    await seedEvidence(env.DB, { id: "eC1", session: "sC", indicator: "I1" });
    await seedEvidence(env.DB, { id: "eC2", session: "sC", indicator: "I2" });
    const [r1, r2] = await Promise.all([
      fetcher.fetch(req("https://local/v1/learning/sessions/sC/complete", { child_id: CHILD, session_token: TOKEN }), env),
      fetcher.fetch(req("https://local/v1/learning/sessions/sC/complete", { child_id: CHILD, session_token: TOKEN }), env),
    ]);
    const j1 = await r1.json();
    const j2 = await r2.json();
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(j1.status, "completed");
    assert.equal(j2.status, "completed");
    const sC = await readState(env.DB, "sC");
    assert.equal(sC.sess.status, "completed");
    assert.equal(sC.evCount, 2);
    assert.ok(sC.mastery.length >= 1);
    // both responses report same mastery shape for same evidence
    assert.deepEqual(
      j1.mastery.subcompetencies?.map(s=>({id:s.subcompetency_id, level:s.level, n:s.evidence_count})),
      j2.mastery.subcompetencies?.map(s=>({id:s.subcompetency_id, level:s.level, n:s.evidence_count}))
    );
  } finally {
    await proxy.dispose();
  }
});

test("LQ-09R: partial failure is retry-safe (mastery upsert / memory upsert / session update)", async () => {
  const { proxy, env, fetcher } = await setup();
  try {
    // Failure during mastery upsert (first write) => session remains active, no memory, retry succeeds
    await seedSession(env.DB, { id: "sF1" });
    await seedEvidence(env.DB, { id: "eF1", session: "sF1", indicator: "I1" });
    const dbFailMastery = wrapDbFailOnWrite(env.DB, { failOnWriteCount: 1, matchSql: /INSERT INTO mastery_state/i });
    const rFail1 = await fetcher.fetch(req("https://local/v1/learning/sessions/sF1/complete", { child_id: CHILD, session_token: TOKEN }), { ...env, DB: dbFailMastery });
    assert.equal(rFail1.status, 500);
    const stFail1 = await readState(env.DB, "sF1");
    assert.equal(stFail1.sess.status, "active", "session should remain active when mastery save fails");
    assert.equal(stFail1.evCount, 1);
    // retry with real DB
    const rRetry1 = await fetcher.fetch(req("https://local/v1/learning/sessions/sF1/complete", { child_id: CHILD, session_token: TOKEN }), env);
    assert.equal(rRetry1.status, 200);
    const stRetry1 = await readState(env.DB, "sF1");
    assert.equal(stRetry1.sess.status, "completed");
    assert.ok(stRetry1.mastery.length >= 1);
    assert.ok(stRetry1.memory?.next_step);

    // Failure during memory upsert => mastery may be saved (idempotent), session still active, retry completes
    await seedSession(env.DB, { id: "sF2" });
    await seedEvidence(env.DB, { id: "eF2", session: "sF2", indicator: "I1" });
    const dbFailMemory = wrapDbFailOnWrite(env.DB, { failOnWriteCount: 1, matchSql: /INSERT INTO learning_memory/i });
    const rFail2 = await fetcher.fetch(req("https://local/v1/learning/sessions/sF2/complete", { child_id: CHILD, session_token: TOKEN }), { ...env, DB: dbFailMemory });
    assert.equal(rFail2.status, 500);
    const stFail2 = await readState(env.DB, "sF2");
    assert.equal(stFail2.sess.status, "active", "session should remain active when memory save fails");
    assert.equal(stFail2.evCount, 1);
    const rRetry2 = await fetcher.fetch(req("https://local/v1/learning/sessions/sF2/complete", { child_id: CHILD, session_token: TOKEN }), env);
    assert.equal(rRetry2.status, 200);
    const stRetry2 = await readState(env.DB, "sF2");
    assert.equal(stRetry2.sess.status, "completed");
    assert.ok(stRetry2.mastery.length >= 1);
    assert.ok(stRetry2.memory?.next_step);

    // Failure during final session update => mastery+memory saved, session still active; retry should complete (and may rewrite ended_at but state consistent)
    await seedSession(env.DB, { id: "sF3" });
    await seedEvidence(env.DB, { id: "eF3", session: "sF3", indicator: "I1" });
    const dbFailSession = wrapDbFailOnWrite(env.DB, { failOnWriteCount: 1, matchSql: /UPDATE learning_sessions SET status='completed'/i });
    const rFail3 = await fetcher.fetch(req("https://local/v1/learning/sessions/sF3/complete", { child_id: CHILD, session_token: TOKEN }), { ...env, DB: dbFailSession });
    assert.equal(rFail3.status, 500);
    const stFail3 = await readState(env.DB, "sF3");
    assert.equal(stFail3.sess.status, "active", "session should remain active when final session update fails");
    assert.ok(stFail3.mastery.length >= 1, "mastery may already be persisted (idempotent upsert)");
    assert.ok(stFail3.memory?.next_step, "memory may already be persisted");
    const rRetry3 = await fetcher.fetch(req("https://local/v1/learning/sessions/sF3/complete", { child_id: CHILD, session_token: TOKEN }), env);
    assert.equal(rRetry3.status, 200);
    const stRetry3 = await readState(env.DB, "sF3");
    assert.equal(stRetry3.sess.status, "completed");
    assert.equal(stRetry3.evCount, 1);
  } finally {
    await proxy.dispose();
  }
});
