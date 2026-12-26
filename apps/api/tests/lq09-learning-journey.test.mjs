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
  const out = path.join(os.tmpdir(), `kira-lq09-${Date.now()}-${Math.random().toString(16).slice(2)}.mjs`);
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
async function seedSession(db, { id, stage = "learn", status = "active" }) {
  const hash = await sha256Hex(TOKEN);
  await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text)
    VALUES (?1,?2,'math',?3,?4,?5,NULL,?6,?7,NULL,NULL)`).bind(id, CHILD, COMP, stage, status, hash, "2026-12-20T00:00:00Z").run();
}
function req(url, body, method = "POST") {
  return new Request(url, { method, headers: { "content-type": "application/json", "origin": "http://localhost:3000" }, body: body ? JSON.stringify(body) : undefined });
}

test("LQ-09: journey invariants (no-op/replay/completion/active-gate) on local D1", async () => {
  const getPlatformProxy = await loadPlatformProxy();
  const mod = await loadIndexBundle();
  const fetcher = mod.default;
  assert.ok(fetcher?.fetch);

  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-lq09-"));
  const persistPath = path.join(base, "persist");
  fs.mkdirSync(persistPath, { recursive: true });
  applyMigrationsLocal(persistPath);
  const proxy = await getPlatformProxy({ configPath: path.join(api, "wrangler.toml"), persist: { path: path.join(persistPath, "v3") }, remoteBindings: false });
  const env = {
    ...proxy.env,
    PLAYGROUND_ACCESS_CODE: "test",
    ALLOWED_ORIGIN: "http://localhost:3000",
    __TEST_AI_RUN__: async () => ({ response: JSON.stringify({ reply_text: "Bagus, coba jelaskan ya.", next_prompt: null, emotion_label: "neutral", confidence: 0.7, evidence_signal: { indicator_id: "I1", answer_result: "correct", reasoning_quality: "adequate", misconception_tag: null, help_level: "low", evidence_quality: "adequate", confidence_signal: "high" } }) }),
  };
  try {
    await seedSession(env.DB, { id: "sA", stage: "learn", status: "active" });

    const m1 = await fetcher.fetch(req("https://local/v1/learning/sessions/sA/message", {
      child_id: CHILD, session_token: TOKEN, submission_id: "subA1", message: "1/4", activity_id: "guided"
    }), env);
    const b1 = await m1.json();
    assert.equal(m1.status, 200, `m1: ${JSON.stringify(b1)}`);
    assert.equal(b1.session_id, "sA");

    const evAfterM1 = (await env.DB.prepare(`SELECT id,answer_result FROM learning_evidence WHERE session_id='sA' ORDER BY rowid`).bind().all()).results;
    assert.equal(evAfterM1.length, 1, "one evidence row after valid state-changing submission");
    assert.equal(evAfterM1[0].id, "ev:subA1");

    // Replay same submission same payload
    const m1r = await fetcher.fetch(req("https://local/v1/learning/sessions/sA/message", {
      child_id: CHILD, session_token: TOKEN, submission_id: "subA1", message: "1/4", activity_id: "guided"
    }), env);
    const b1r = await m1r.json();
    assert.equal(m1r.status, 200);
    assert.deepEqual(b1r, b1, "replay returns same snapshot");
    const evAfterReplay = (await env.DB.prepare(`SELECT id FROM learning_evidence WHERE session_id='sA' ORDER BY rowid`).bind().all()).results;
    assert.equal(evAfterReplay.length, 1, "replay must not duplicate evidence");

    // No-op invalid shape on current activity (empty message)
    const sessAfterM1 = await env.DB.prepare(`SELECT stage,status,state_version,last_activity_id FROM learning_sessions WHERE id='sA'`).bind().first();
    assert.equal(sessAfterM1.status, "active");
    const mNoop = await fetcher.fetch(req("https://local/v1/learning/sessions/sA/message", {
      child_id: CHILD, session_token: TOKEN, submission_id: "subA_noop1",
      message: "", activity_id: sessAfterM1.last_activity_id || "guided"
    }), env);
    await mNoop.json();
    const evAfterNoop = (await env.DB.prepare(`SELECT id FROM learning_evidence WHERE session_id='sA' ORDER BY rowid`).bind().all()).results;
    assert.equal(evAfterNoop.length, 1, "no-op must not create evidence");
    const sessAfterNoop = await env.DB.prepare(`SELECT state_version FROM learning_sessions WHERE id='sA'`).bind().first();
    assert.equal(sessAfterNoop.state_version, sessAfterM1.state_version, "no-op must not bump state_version");

    // Complete
    const c1 = await fetcher.fetch(req("https://local/v1/learning/sessions/sA/complete", {
      child_id: CHILD, session_token: TOKEN
    }), env);
    const cb1 = await c1.json();
    assert.equal(c1.status, 200, `complete: ${JSON.stringify(cb1)}`);
    assert.equal(cb1.status, "completed");
    assert.ok(cb1.mastery);
    const sessDone = await env.DB.prepare(`SELECT status,stage,completed_at FROM learning_sessions WHERE id='sA'`).bind().first();
    assert.equal(sessDone.status, "completed");
    assert.equal(sessDone.stage, "progress");
    const ms = (await env.DB.prepare(`SELECT * FROM mastery_state WHERE child_id=?1 AND competency_id=?2`).bind(CHILD, COMP).all()).results;
    assert.ok(ms.length >= 1, "mastery_state persisted");

    // Re-complete (idempotent effect)
    const c2 = await fetcher.fetch(req("https://local/v1/learning/sessions/sA/complete", {
      child_id: CHILD, session_token: TOKEN
    }), env);
    const cb2 = await c2.json();
    assert.equal(c2.status, 200);
    assert.equal(cb2.status, "completed");
    const ms2 = (await env.DB.prepare(`SELECT * FROM mastery_state WHERE child_id=?1 AND competency_id=?2`).bind(CHILD, COMP).all()).results;
    assert.deepEqual(ms2.map(r=>({s:r.subcompetency_id,l:r.level,c:r.evidence_count})), ms.map(r=>({s:r.subcompetency_id,l:r.level,c:r.evidence_count})), "re-completion keeps same mastery result");

    // Completed session rejects new message
    const mAfterDone = await fetcher.fetch(req("https://local/v1/learning/sessions/sA/message", {
      child_id: CHILD, session_token: TOKEN, submission_id: "subA_after_done", message: "1/4", activity_id: "guided"
    }), env);
    const bAfterDone = await mAfterDone.json();
    assert.equal(mAfterDone.status, 400);
    assert.match(String(bAfterDone.error || ""), /tidak aktif|selesai|active/i);

    const evFinal = (await env.DB.prepare(`SELECT id FROM learning_evidence WHERE session_id='sA' ORDER BY rowid`).bind().all()).results;
    assert.equal(evFinal.length, 1, "no evidence added after completion/replay/no-op");
  } finally {
    await proxy.dispose();
  }
});
