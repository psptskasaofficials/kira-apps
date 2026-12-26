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
const wranglerCli = path.join(wt, "node_modules/.pnpm/wrangler@4.177.0/node_modules/wrangler/wrangler-dist/cli.js");
const wranglerJs = path.join(wt, "node_modules/.pnpm/wrangler@4.177.0/node_modules/wrangler/bin/wrangler.js");

async function loadHandlerBundle() {
  const out = path.join(os.tmpdir(), `kira-p1409-${Date.now()}-${Math.random().toString(16).slice(2)}.mjs`);
  execFileSync(esbuild, [path.join(api, "src/index.ts"), "--bundle", "--platform=node", "--format=esm", "--target=node22", `--outfile=${out}`], { stdio: "pipe" });
  return await import(pathToFileURL(out).href + `?t=${Date.now()}`);
}

function makeEnv(db) {
  return {
    DB: db,
    AI: { async run() { return { response: JSON.stringify({ reply_text: "Coba jelaskan ya.", mode: "guide", question_count: 1, evidence_signal: { indicator_id: null, answer_result: "unknown", reasoning_quality: "unknown", evidence_quality: "unknown", misconception_tag: null, help_level: "hint_light", confidence_signal: "low" }, next_stage_suggestion: "learn", safety_flags: [] }) }; } },
    PLAYGROUND_ACCESS_CODE: "local",
    ALLOWED_ORIGIN: "http://127.0.0.1:5173",
  };
}
const h = { "content-type": "application/json", origin: "http://127.0.0.1:5173" };

async function setup() {
  const { getPlatformProxy } = await import(pathToFileURL(wranglerCli).href);
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-p1409-"));
  const persistPath = path.join(base, "persist"); fs.mkdirSync(persistPath, { recursive: true });
  const tmpConfig = path.join(base, "wrangler.local.toml");
  const mig = path.join(api, "migrations").replace(/\\/g, "/");
  fs.writeFileSync(tmpConfig, `name="kira-local"\nmain="src/index.ts"\ncompatibility_date="2026-12-19"\n[[d1_databases]]\nbinding="DB"\ndatabase_name="kira-local"\ndatabase_id="local"\nmigrations_dir="${mig}"\n`);
  execFileSync(process.execPath, [wranglerJs, "d1", "migrations", "apply", "DB", "--local", "--persist-to", persistPath, "--config", tmpConfig], { cwd: api, stdio: "pipe", env: { ...process.env, CLOUDFLARE_API_TOKEN: "", CLOUDFLARE_ACCOUNT_ID: "" } });
  const proxy = await getPlatformProxy({ configPath: tmpConfig, persist: { path: path.join(persistPath, "v3") }, remoteBindings: false });
  const mod = await loadHandlerBundle();
  return { proxy, db: proxy.env.DB, fetcher: mod.default, base };
}

async function snap(db, sid) {
  const sess = await db.prepare(`SELECT id,stage,status,state_version,last_submission_id,last_activity_id FROM learning_sessions WHERE id=?1`).bind(sid).first();
  const subs = (await db.prepare(`SELECT submission_id,status,result_code,expected_state_version,activity_id FROM learning_message_submissions WHERE session_id=?1 ORDER BY rowid`).bind(sid).all()).results;
  const turns = (await db.prepare(`SELECT role FROM learning_turns WHERE session_id=?1 ORDER BY rowid`).bind(sid).all()).results;
  const ev = (await db.prepare(`SELECT id,answer_result,reasoning_quality,evidence_quality,indicator_id FROM learning_evidence WHERE session_id=?1 ORDER BY rowid`).bind(sid).all()).results;
  return { sess, subs, turns, ev };
}

test("P1-409: correct learn check completes atomically (no 409, progress, evidence stored)", async () => {
  const { proxy, db, fetcher, base } = await setup();
  try {
    const env = makeEnv(db);
    const startRes = await fetcher.fetch(new Request("http://local/v1/learning/sessions/start", { method: "POST", headers: h, body: JSON.stringify({ child_id: "qa", subject: "math", competency_id: "math_sd4_fractions_meaning_compare", mode: "learn" }) }), env);
    assert.equal(startRes.status, 201);
    const start = await startRes.json();
    const sid = start.session.id; const tok = start.session_token; const act1 = start.current_activity.activity_id;
    assert.equal(act1, "guided");

    const m1Res = await fetcher.fetch(new Request(`http://local/v1/learning/sessions/${sid}/message`, { method: "POST", headers: { ...h, "x-session-token": tok }, body: JSON.stringify({ child_id: "qa", session_token: tok, submission_id: "sub-guided-1", message: "1/4 karena 1 dari 4 bagian sama besar", activity_id: act1 }) }), env);
    assert.equal(m1Res.status, 200);
    const m1 = await m1Res.json();
    assert.equal(m1.current_activity?.activity_id, "check");
    assert.equal(m1.stage, "learn");

    const before = await snap(db, sid);
    assert.equal(before.sess.state_version, 1);
    assert.equal(before.sess.last_activity_id, "check");
    assert.equal(before.sess.stage, "learn");
    assert.equal(before.ev.length, 1);

    // The bug case: correct check answer with adequate reason should complete learn flow
    const m2Res = await fetcher.fetch(new Request(`http://local/v1/learning/sessions/${sid}/message`, { method: "POST", headers: { ...h, "x-session-token": tok }, body: JSON.stringify({ child_id: "qa", session_token: tok, submission_id: "sub-check-1", activity_id: "check", selected_option: "A", reason: "karena 1/2 bagiannya lebih besar, kalau dibagi 4 potongannya lebih kecil" }) }), env);
    const m2 = await m2Res.json();
    assert.equal(m2Res.status, 200, `expected 200, got ${m2Res.status}: ${JSON.stringify(m2)}`);
    assert.equal(m2.stage, "progress");
    assert.equal(m2.current_activity, null);

    const after = await snap(db, sid);
    assert.equal(after.sess.stage, "progress");
    assert.equal(after.sess.state_version, 2); // +1 only
    assert.equal(after.sess.last_activity_id, null); // completion moved past last step; no next activity
    assert.equal(after.sess.last_submission_id, "sub-check-1");
    assert.equal(after.ev.length, 2);
    const ev2 = after.ev.find(e => e.id === "ev:sub-check-1");
    assert.ok(ev2, "check evidence stored");
    assert.equal(ev2.answer_result, "correct");
    assert.equal(ev2.reasoning_quality, "adequate");
    // turns: guided child+kira + check child+kira = 4
    assert.equal(after.turns.length, 4);
    const sub2 = after.subs.find(s => s.submission_id === "sub-check-1");
    assert.equal(sub2.status, "completed");
    assert.equal(sub2.result_code, "ok");
  } finally {
    await proxy.dispose();
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("P1-409: duplicate submission is idempotent after fixed completion", async () => {
  const { proxy, db, fetcher, base } = await setup();
  try {
    const env = makeEnv(db);
    const start = await (await fetcher.fetch(new Request("http://local/v1/learning/sessions/start", { method: "POST", headers: h, body: JSON.stringify({ child_id: "qa", subject: "math", competency_id: "math_sd4_fractions_meaning_compare", mode: "learn" }) }), env)).json();
    const sid = start.session.id; const tok = start.session_token; const act1 = start.current_activity.activity_id;
    await fetcher.fetch(new Request(`http://local/v1/learning/sessions/${sid}/message`, { method: "POST", headers: { ...h, "x-session-token": tok }, body: JSON.stringify({ child_id: "qa", session_token: tok, submission_id: "sub-guided-1", message: "1/4 karena 1 dari 4 bagian sama besar", activity_id: act1 }) }), env);
    const body = { child_id: "qa", session_token: tok, submission_id: "sub-check-1", activity_id: "check", selected_option: "A", reason: "karena 1/2 bagiannya lebih besar, kalau dibagi 4 potongannya lebih kecil" };
    const r1 = await fetcher.fetch(new Request(`http://local/v1/learning/sessions/${sid}/message`, { method: "POST", headers: { ...h, "x-session-token": tok }, body: JSON.stringify(body) }), env);
    const r2 = await fetcher.fetch(new Request(`http://local/v1/learning/sessions/${sid}/message`, { method: "POST", headers: { ...h, "x-session-token": tok }, body: JSON.stringify(body) }), env);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    const j2 = await r2.json();
    assert.equal(j2.stage, "progress");
    const after = await snap(db, sid);
    assert.equal(after.sess.state_version, 2); // no double increment
    assert.equal(after.ev.filter(e=>e.id==='ev:sub-check-1').length, 1);
    assert.equal(after.turns.length, 4); // no duplicate turns
  } finally {
    await proxy.dispose();
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("P1-409: stale activity_id still rejected (no side effects)", async () => {
  const { proxy, db, fetcher, base } = await setup();
  try {
    const env = makeEnv(db);
    const start = await (await fetcher.fetch(new Request("http://local/v1/learning/sessions/start", { method: "POST", headers: h, body: JSON.stringify({ child_id: "qa", subject: "math", competency_id: "math_sd4_fractions_meaning_compare", mode: "learn" }) }), env)).json();
    const sid = start.session.id; const tok = start.session_token; const act1 = start.current_activity.activity_id;
    await fetcher.fetch(new Request(`http://local/v1/learning/sessions/${sid}/message`, { method: "POST", headers: { ...h, "x-session-token": tok }, body: JSON.stringify({ child_id: "qa", session_token: tok, submission_id: "sub-guided-1", message: "1/4 karena 1 dari 4 bagian sama besar", activity_id: act1 }) }), env);
    const before = await snap(db, sid);
    // send with stale activity_id "guided" while server is on "check"
    const r = await fetcher.fetch(new Request(`http://local/v1/learning/sessions/${sid}/message`, { method: "POST", headers: { ...h, "x-session-token": tok }, body: JSON.stringify({ child_id: "qa", session_token: tok, submission_id: "sub-stale", activity_id: "guided", message: "1/4" }) }), env);
    assert.equal(r.status, 409);
    const after = await snap(db, sid);
    assert.equal(after.sess.state_version, before.sess.state_version);
    assert.equal(after.ev.length, before.ev.length);
    assert.equal(after.turns.length, before.turns.length);
  } finally {
    await proxy.dispose();
    fs.rmSync(base, { recursive: true, force: true });
  }
});
