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

async function loadPlatformProxy() {
  const m = await import(pathToFileURL(wranglerCli).href);
  return m.getPlatformProxy;
}
async function loadHandlerBundle() {
  const out = path.join(os.tmpdir(), `kira-a511d-${Date.now()}-${Math.random().toString(16).slice(2)}.mjs`);
  execFileSync(esbuild, [path.join(api, "src/index.ts"), "--bundle", "--platform=node", "--format=esm", "--target=node22", `--outfile=${out}`], { stdio: "pipe" });
  const mod = await import(pathToFileURL(out).href + `?t=${Date.now()}`);
  return { out, mod };
}
async function loadSubmissionBundle() {
  const out = path.join(os.tmpdir(), `kira-a511sub-${Date.now()}-${Math.random().toString(16).slice(2)}.mjs`);
  execFileSync(esbuild, [path.join(api, "src/submission.ts"), "--bundle", "--platform=node", "--format=esm", "--target=node22", `--outfile=${out}`], { stdio: "pipe" });
  const mod = await import(pathToFileURL(out).href + `?t=${Date.now()}`);
  return { out, mod };
}
function makeReq(sessionId, body, token = "tok_test_1") {
  return new Request(`https://local/v1/learning/sessions/${sessionId}/message`, {
    method: "POST",
    headers: { "content-type": "application/json", "authorization": `Bearer ${token}`, "origin": "http://localhost:3000" },
    body: JSON.stringify(body),
  });
}
async function snap(db, sessionId) {
  const sess = await db.prepare(`SELECT id,stage,status,state_version,last_submission_id,last_activity_id FROM learning_sessions WHERE id=?1`).bind(sessionId).first();
  const subs = (await db.prepare(`SELECT submission_id,status,request_hash,owner_token,expected_state_version,result_code,response_snapshot_json IS NOT NULL as has_snapshot,diagnostic_json FROM learning_message_submissions WHERE session_id=?1 ORDER BY rowid`).bind(sessionId).all()).results;
  const turns = (await db.prepare(`SELECT role,content FROM learning_turns WHERE session_id=?1 ORDER BY rowid`).bind(sessionId).all()).results;
  const ev = (await db.prepare(`SELECT answer_result,indicator_id,misconception_tag,help_level FROM learning_evidence WHERE session_id=?1 ORDER BY rowid`).bind(sessionId).all()).results;
  return { sess, subs, turns, ev };
}
function applyMigrationsLocal(persistPath) {
  // Use wrangler CLI (local package) against same config+persist path; verify via DB afterward.
  let stdout = ""; let stderr = ""; let code = 0;
  try {
    const out = execFileSync(process.execPath, [wranglerJs, "d1", "migrations", "apply", "DB", "--local", "--persist-to", persistPath, "--config", path.join(api, "wrangler.toml")], { cwd: api, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    stdout = String(out || "");
  } catch (e) {
    code = e?.status ?? 1;
    stdout = String(e?.stdout || "");
    stderr = String(e?.stderr || "");
  }
  return { code, stdout, stderr };
}

test("A5.11a-H1d direct handler + local D1 (getPlatformProxy): H1 state-changing then H2 replay", async () => {
  const getPlatformProxy = await loadPlatformProxy();
  const { out, mod } = await loadHandlerBundle();
  const { handleSessionMessage } = mod;
  assert.equal(typeof handleSessionMessage, "function");

  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-a511d-"));
  const persistPath = path.join(base, "persist");
  fs.mkdirSync(persistPath, { recursive: true });
  let proxy;
  try {
    const mig = applyMigrationsLocal(persistPath);

    proxy = await getPlatformProxy({
      configPath: path.join(api, "wrangler.toml"),
      persist: { path: path.join(persistPath, "v3") }, // match wrangler --persist-to layout
      remoteBindings: false,
    });
    const db = proxy.env.DB;
    assert.ok(db, "D1 DB binding must exist");

    // verify migrations actually applied (do not trust wrangler exit code alone)
    const tables = (await db.prepare(`SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`).all()).results.map(r => r.name);
    assert.ok(tables.includes("learning_sessions"), `migration missing learning_sessions; wrangler code=${mig.code} stdout=${mig.stdout.slice(-200)} stderr=${mig.stderr.slice(-200)}`);
    assert.ok(tables.includes("learning_message_submissions"), "migration missing learning_message_submissions");
    assert.ok(tables.includes("learning_submission_gate_guard"), "migration missing gate guard table");
    const migRows = (await db.prepare(`SELECT name FROM d1_migrations ORDER BY id`).all()).results.map(r => r.name);
    assert.ok(migRows.includes("0001_learning_sessions.sql"));
    assert.ok(migRows.includes("0002_a511_submission_idempotency.sql"));

    // seed practice session (active, fresh). Server resolves first practice item: prac_math_frac_1.
    const token = "tok_test_1";
    const tokenHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, "0")).join("");
    const now = "2026-01-01T00:00:00Z";
    const sessionId = "sess_h1";
    const childId = "child1";
    const competencyId = "math_sd4_fractions_meaning_compare";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a',?4,?5,NULL,NULL,0,NULL,NULL,?5)`).bind(sessionId, childId, competencyId, tokenHash, now).run();

    const body = {
      child_id: childId,
      session_token: token,
      submission_id: "sub_h1_1",
      message: "Aku pilih 1/3 karena potongannya lebih besar.",
      activity_id: "prac_math_frac_1",
      selected_option: "A",
      reason: "Karena 1/3 potongannya lebih besar daripada 1/6."
    };
    const cors = new Headers();
    let aiRunCalls = 0;
    const env = {
      ...proxy.env,
      DB: db,
      // deterministic AI seam (test-only DI). Production path uses env.AI.run when __TEST_AI_RUN__ absent.
      __TEST_AI_RUN__: async () => { aiRunCalls += 1; return { response: "Bagus, jawabanmu tepat." }; },
      AI: { run: async () => { throw new Error("production AI path should not be used when __TEST_AI_RUN__ is provided"); } },
    };

    const before = await snap(db, sessionId);
    const res1 = await handleSessionMessage(makeReq(sessionId, body, token), env, cors, sessionId);
    const text1 = await res1.text();
    let json1; try { json1 = JSON.parse(text1); } catch { json1 = { raw: text1 }; }
    const after1 = await snap(db, sessionId);
    if (res1.status !== 200) fs.writeFileSync(path.join(os.tmpdir(),'h1d_fail.json'), JSON.stringify({status:res1.status,body:json1,before,after1},null,2));

    assert.equal(res1.status, 200, `H1 status ${res1.status}: ${text1}`);
    assert.equal(json1?.session_id, sessionId);
    assert.equal(after1.subs.length, 1);
    assert.equal(after1.subs[0].submission_id, "sub_h1_1");
    assert.equal(after1.subs[0].status, "completed");
    assert.equal(after1.subs[0].has_snapshot, 1);
    assert.equal(after1.subs[0].result_code, "ok");
    assert.equal(after1.turns.length, before.turns.length + 2, "one child + one kira turn");
    assert.equal(after1.turns.at(-2).role, "child");
    assert.equal(after1.turns.at(-1).role, "kira");
    assert.equal(after1.ev.length, before.ev.length + 1, "one evidence row");
    assert.equal(after1.ev[0].answer_result, "correct");
    assert.equal(Number(after1.sess.state_version), Number(before.sess.state_version) + 1);
    assert.equal(after1.sess.last_submission_id, "sub_h1_1");
    assert.ok(after1.sess.last_activity_id);
    assert.equal(aiRunCalls, 1);

    // H2 replay (same submission id + same payload)
    const before2 = await snap(db, sessionId);
    const res2 = await handleSessionMessage(makeReq(sessionId, body, token), env, cors, sessionId);
    const json2 = await res2.json();
    const after2 = await snap(db, sessionId);

    assert.equal(res2.status, 200);
    assert.deepEqual(json2, json1);
    assert.equal(after2.subs.length, before2.subs.length);
    assert.equal(after2.turns.length, before2.turns.length);
    assert.equal(after2.ev.length, before2.ev.length);
    assert.equal(Number(after2.sess.state_version), Number(before2.sess.state_version));
    assert.equal(after2.sess.stage, before2.sess.stage);
    assert.equal(after2.sess.last_submission_id, before2.sess.last_submission_id);
    assert.equal(aiRunCalls, 1, "replay must not call evaluator/AI again");
  } finally {
    if (proxy && typeof proxy.dispose === "function") await proxy.dispose();
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
    try { fs.unlinkSync(out); } catch {}
  }
});

test("A5.11a-H3/H4 direct handler: conflict (different payload) + in-progress (202)", async () => {
  const getPlatformProxy = await loadPlatformProxy();
  const { out, mod } = await loadHandlerBundle();
  const { handleSessionMessage } = mod;
  assert.equal(typeof handleSessionMessage, "function");

  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-a511h34-"));
  const persistPath = path.join(base, "persist");
  fs.mkdirSync(persistPath, { recursive: true });
  let proxy;
  try {
    const mig = applyMigrationsLocal(persistPath);
    proxy = await getPlatformProxy({
      configPath: path.join(api, "wrangler.toml"),
      persist: { path: path.join(persistPath, "v3") },
      remoteBindings: false,
    });
    const db = proxy.env.DB;
    assert.ok(db);
    const tables = (await db.prepare(`SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`).all()).results.map(r => r.name);
    assert.ok(tables.includes("learning_message_submissions"), `migration missing; code=${mig.code}`);

    const token = "tok_test_1";
    const tokenHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, "0")).join("");
    const now = "2026-01-01T00:00:00Z";
    const sessionId = "sess_h34";
    const childId = "child1";
    const competencyId = "math_sd4_fractions_meaning_compare";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a',?4,?5,NULL,NULL,0,NULL,NULL,?5)`).bind(sessionId, childId, competencyId, tokenHash, now).run();

    const baseBody = {
      child_id: childId,
      session_token: token,
      submission_id: "sub_h3_1",
      message: "Aku pilih 1/3 karena potongannya lebih besar.",
      activity_id: "prac_math_frac_1",
      selected_option: "A",
      reason: "Karena 1/3 potongannya lebih besar daripada 1/6."
    };
    const cors = new Headers();
    let aiRunCalls = 0;
    const env = {
      ...proxy.env,
      DB: db,
      __TEST_AI_RUN__: async () => { aiRunCalls += 1; return { response: "Bagus, jawabanmu tepat." }; },
      AI: { run: async () => { throw new Error("production AI path should not be used when __TEST_AI_RUN__ is provided"); } },
    };

    // H3 setup: first request is invalid-structured no-op (session does NOT move) so payload conflict can be isolated from P0.
    const h3BodyA = {
      child_id: childId,
      session_token: token,
      submission_id: "sub_h3_1",
      message: "jawaban teks tanpa pilihan",
      activity_id: "prac_math_frac_1",
      text_answer: "jawaban teks tanpa pilihan"
      // missing selected_option for multiple_choice_reason => invalid structured input (no-op)
    };
    const res1 = await handleSessionMessage(makeReq(sessionId, h3BodyA, token), env, cors, sessionId);
    const json1 = await res1.json();
    assert.equal(res1.status, 200, `H3 setup should succeed as no-op: ${JSON.stringify(json1)}`);
    const after1 = await snap(db, sessionId);
    assert.equal(after1.subs.length, 1);
    assert.equal(after1.subs[0].status, "completed");
    assert.equal(Number(after1.sess.state_version), 0, "no-op setup must not bump version");
    assert.equal(aiRunCalls, 0, "invalid structured no-op must not call AI");

    // H3: same submission_id, different payload => 409 payload conflict (NOT P0 stale-activity)
    const beforeH3 = await snap(db, sessionId);
    const h3BodyB = { ...h3BodyA, message: "jawaban berbeda", text_answer: "jawaban berbeda" };
    const resH3 = await handleSessionMessage(makeReq(sessionId, h3BodyB, token), env, cors, sessionId);
    const jsonH3 = await resH3.json();
    const afterH3 = await snap(db, sessionId);

    assert.equal(resH3.status, 409);
    assert.ok(String(jsonH3?.error || "").includes("payload berbeda"), `expected payload-conflict message, got: ${JSON.stringify(jsonH3)}`);
    assert.equal(jsonH3?.code, "conflict");
    assert.equal(afterH3.subs.length, beforeH3.subs.length);
    assert.deepEqual(afterH3.subs, beforeH3.subs);
    assert.equal(afterH3.turns.length, beforeH3.turns.length);
    assert.equal(afterH3.ev.length, beforeH3.ev.length);
    assert.equal(Number(afterH3.sess.state_version), Number(beforeH3.sess.state_version));
    assert.equal(afterH3.sess.stage, beforeH3.sess.stage);
    assert.equal(afterH3.sess.last_submission_id, beforeH3.sess.last_submission_id);
    assert.equal(aiRunCalls, 0, "H3 must not call AI/evaluator");

    // H4: active processing submission => 202, no side effects
    // Use a fresh session; create a real completed submission first to get correct request_hash,
    // then reset it to processing+active lease to simulate in-flight.
    const sessionId2 = "sess_h4";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a',?4,?5,NULL,NULL,0,NULL,NULL,?5)`).bind(sessionId2, childId, competencyId, tokenHash, now).run();

    const h4Body = {
      child_id: childId,
      session_token: token,
      submission_id: "sub_h4_1",
      message: "Aku pilih 1/3 karena potongannya lebih besar.",
      activity_id: "prac_math_frac_1",
      selected_option: "A",
      reason: "Karena 1/3 potongannya lebih besar daripada 1/6."
    };

    const resH4Setup = await handleSessionMessage(makeReq(sessionId2, h4Body, token), env, cors, sessionId2);
    assert.equal(resH4Setup.status, 200, "H4 setup must complete");
    const setupSnap = await snap(db, sessionId2);
    const realHash = setupSnap.subs[0].request_hash;
    // Reset to in-flight processing state (simulate request still being handled)
    await db.prepare(`UPDATE learning_message_submissions SET status='processing', owner_token='owner-original', lease_expires_at='2099-01-01T00:00:00Z', attempt_count=1, response_snapshot_json=NULL, diagnostic_json=NULL, result_code=NULL, completed_at=NULL, updated_at=?2 WHERE submission_id='sub_h4_1'`).bind("sub_h4_1", now).run();
    await db.prepare(`UPDATE learning_sessions SET state_version=0, last_submission_id=NULL, last_activity_id='prac_math_frac_1', stage='practice', updated_at=?1 WHERE id=?2`).bind(now, sessionId2).run();
    await db.prepare(`DELETE FROM learning_turns WHERE session_id=?1`).bind(sessionId2).run();
    await db.prepare(`DELETE FROM learning_evidence WHERE session_id=?1`).bind(sessionId2).run();

    const beforeH4 = await snap(db, sessionId2);
    const aiCallsBeforeH4 = aiRunCalls;
    const resH4 = await handleSessionMessage(makeReq(sessionId2, h4Body, token), env, cors, sessionId2);
    const jsonH4 = await resH4.json();
    const afterH4 = await snap(db, sessionId2);

    assert.equal(resH4.status, 202, `H4 status ${resH4.status}: ${JSON.stringify(jsonH4)}`);
    assert.equal(jsonH4?.status, "processing");
    assert.equal(jsonH4?.submission_id, "sub_h4_1");
    assert.equal(afterH4.subs.length, 1);
    assert.equal(afterH4.subs[0].status, "processing");
    assert.equal(afterH4.subs[0].owner_token, "owner-original");
    assert.equal(afterH4.subs[0].request_hash, realHash);
    assert.equal(Number(afterH4.subs[0].expected_state_version), 0);
    assert.equal(afterH4.turns.length, 0);
    assert.equal(afterH4.ev.length, 0);
    assert.equal(Number(afterH4.sess.state_version), 0);
    assert.equal(afterH4.sess.last_submission_id, null);
    assert.equal(aiRunCalls, aiCallsBeforeH4, "H4 must not call AI/evaluator");
  } finally {
    if (proxy && typeof proxy.dispose === "function") await proxy.dispose();
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
    try { fs.unlinkSync(out); } catch {}
  }
});

test("A5.11a-H5 direct handler: invalid structured input no-op + replay", async () => {
  const getPlatformProxy = await loadPlatformProxy();
  const { out, mod } = await loadHandlerBundle();
  const { handleSessionMessage } = mod;
  assert.equal(typeof handleSessionMessage, "function");

  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-a511h5-"));
  const persistPath = path.join(base, "persist");
  fs.mkdirSync(persistPath, { recursive: true });
  let proxy;
  try {
    const mig = applyMigrationsLocal(persistPath);
    proxy = await getPlatformProxy({
      configPath: path.join(api, "wrangler.toml"),
      persist: { path: path.join(persistPath, "v3") },
      remoteBindings: false,
    });
    const db = proxy.env.DB;
    assert.ok(db);
    const tables = (await db.prepare(`SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`).all()).results.map(r => r.name);
    assert.ok(tables.includes("learning_message_submissions"), `migration missing; code=${mig.code}`);

    const token = "tok_test_1";
    const tokenHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, "0")).join("");
    const now = "2026-01-01T00:00:00Z";
    const sessionId = "sess_h5";
    const childId = "child1";
    const competencyId = "math_sd4_fractions_meaning_compare";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a',?4,?5,NULL,NULL,0,NULL,NULL,?5)`).bind(sessionId, childId, competencyId, tokenHash, now).run();

    let aiRunCalls = 0;
    const env = {
      ...proxy.env,
      DB: db,
      __TEST_AI_RUN__: async () => { aiRunCalls += 1; return { response: "should not be used" }; },
      AI: { run: async () => { throw new Error("production AI path should not be used for invalid structured no-op"); } },
    };
    const cors = new Headers();

    // Invalid structured input: multiple_choice_reason (prac_math_frac_1) requires selected_option.
    const h5Body = {
      child_id: childId,
      session_token: token,
      submission_id: "sub_h5_1",
      message: "saya jawab pakai teks saja",
      activity_id: "prac_math_frac_1",
      text_answer: "saya jawab pakai teks saja"
      // missing selected_option => invalid structured input
    };

    const before = await snap(db, sessionId);
    const res1 = await handleSessionMessage(makeReq(sessionId, h5Body, token), env, cors, sessionId);
    const text1 = await res1.text();
    let json1; try { json1 = JSON.parse(text1); } catch { json1 = { raw: text1 }; }
    const after1 = await snap(db, sessionId);

    assert.equal(res1.status, 200, `H5 status ${res1.status}: ${text1}`);
    assert.equal(json1?.session_id, sessionId);
    assert.ok(String(json1?.reply?.reply_text || "").length > 0);
    // no-op: session unchanged
    assert.equal(Number(after1.sess.state_version), 0);
    assert.equal(after1.sess.stage, "practice");
    assert.equal(after1.sess.last_submission_id, null);
    // submission completed with snapshot + diagnostic
    assert.equal(after1.subs.length, 1);
    assert.equal(after1.subs[0].submission_id, "sub_h5_1");
    assert.equal(after1.subs[0].status, "completed");
    assert.equal(after1.subs[0].has_snapshot, 1);
    assert.equal(after1.subs[0].result_code, "invalid_input");
    assert.ok(after1.subs[0].diagnostic_json, "diagnostic should be stored");
    // no turns/evidence
    assert.equal(after1.turns.length, 0);
    assert.equal(after1.ev.length, 0);
    assert.equal(aiRunCalls, 0, "invalid structured no-op must not call AI");

    // H5 replay
    const before2 = await snap(db, sessionId);
    const res2 = await handleSessionMessage(makeReq(sessionId, h5Body, token), env, cors, sessionId);
    const json2 = await res2.json();
    const after2 = await snap(db, sessionId);

    assert.equal(res2.status, 200);
    assert.deepEqual(json2, json1);
    assert.equal(after2.subs.length, 1);
    assert.equal(after2.turns.length, 0);
    assert.equal(after2.ev.length, 0);
    assert.equal(Number(after2.sess.state_version), 0);
    assert.equal(after2.sess.stage, "practice");
    assert.equal(after2.sess.last_submission_id, null);
    assert.equal(aiRunCalls, 0, "H5 replay must not call AI");
  } finally {
    if (proxy && typeof proxy.dispose === "function") await proxy.dispose();
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
    try { fs.unlinkSync(out); } catch {}
  }
});

test("A5.11a-H6 contract: empty-message no-answer is rejected before lifecycle (no side effects)", async () => {
  const getPlatformProxy = await loadPlatformProxy();
  const { out, mod } = await loadHandlerBundle();
  const { handleSessionMessage } = mod;
  assert.equal(typeof handleSessionMessage, "function");

  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-a511h6-"));
  const persistPath = path.join(base, "persist");
  fs.mkdirSync(persistPath, { recursive: true });
  let proxy;
  try {
    const mig = applyMigrationsLocal(persistPath);
    proxy = await getPlatformProxy({
      configPath: path.join(api, "wrangler.toml"),
      persist: { path: path.join(persistPath, "v3") },
      remoteBindings: false,
    });
    const db = proxy.env.DB;
    assert.ok(db);
    const tables = (await db.prepare(`SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`).all()).results.map(r => r.name);
    assert.ok(tables.includes("learning_message_submissions"), `migration missing; code=${mig.code}`);

    const token = "tok_test_1";
    const tokenHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, "0")).join("");
    const now = "2026-01-01T00:00:00Z";
    const sessionId = "sess_h6";
    const childId = "child1";
    const competencyId = "math_sd4_fractions_meaning_compare";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a',?4,?5,NULL,NULL,0,NULL,NULL,?5)`).bind(sessionId, childId, competencyId, tokenHash, now).run();

    let aiRunCalls = 0;
    const env = {
      ...proxy.env,
      DB: db,
      __TEST_AI_RUN__: async () => { aiRunCalls += 1; return { response: "should not be used" }; },
      AI: { run: async () => { throw new Error("production AI path should not be used for no-answer contract case"); } },
    };
    const cors = new Headers();

    // No-answer representation attempt: empty raw message and no structured answer fields.
    const noAnswerBody = {
      child_id: childId,
      session_token: token,
      submission_id: "sub_h6_1",
      message: "   ",
      activity_id: "prac_math_frac_1"
      // no selected_option / text_answer / selected_options / matching_answer / true_false_answers
    };

    const before = await snap(db, sessionId);
    const res = await handleSessionMessage(makeReq(sessionId, noAnswerBody, token), env, cors, sessionId);
    const json = await res.json();
    const after = await snap(db, sessionId);

    assert.equal(res.status, 400);
    assert.ok(String(json?.error || "").toLowerCase().includes("message") || String(json?.error || "").toLowerCase().includes("wajib"));
    // no lifecycle side effects
    assert.equal(after.subs.length, 0);
    assert.equal(after.turns.length, 0);
    assert.equal(after.ev.length, 0);
    assert.equal(Number(after.sess.state_version), 0);
    assert.equal(after.sess.stage, "practice");
    assert.equal(after.sess.last_submission_id, null);
    assert.equal(aiRunCalls, 0);
  } finally {
    if (proxy && typeof proxy.dispose === "function") await proxy.dispose();
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
    try { fs.unlinkSync(out); } catch {}
  }
});

test("A5.11a-H7 direct handler: unknown option (not in active activity options) => invalid_input no-op + replay (no AI)", async () => {
  const getPlatformProxy = await loadPlatformProxy();
  const { out, mod } = await loadHandlerBundle();
  const { handleSessionMessage } = mod;
  assert.equal(typeof handleSessionMessage, "function");

  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-a511h7-"));
  const persistPath = path.join(base, "persist");
  fs.mkdirSync(persistPath, { recursive: true });
  let proxy;
  try {
    const mig = applyMigrationsLocal(persistPath);
    proxy = await getPlatformProxy({
      configPath: path.join(api, "wrangler.toml"),
      persist: { path: path.join(persistPath, "v3") },
      remoteBindings: false,
    });
    const db = proxy.env.DB;
    assert.ok(db);
    const tables = (await db.prepare(`SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`).all()).results.map(r => r.name);
    assert.ok(tables.includes("learning_message_submissions"), `migration missing; code=${mig.code}`);

    const token = "tok_test_1";
    const tokenHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, "0")).join("");
    const now = "2026-01-01T00:00:00Z";
    const sessionId = "sess_h7";
    const childId = "child1";
    const competencyId = "math_sd4_fractions_meaning_compare";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a',?4,?5,NULL,NULL,0,NULL,NULL,?5)`).bind(sessionId, childId, competencyId, tokenHash, now).run();

    let aiRunCalls = 0;
    const env = {
      ...proxy.env,
      DB: db,
      __TEST_AI_RUN__: async () => { aiRunCalls += 1; return { response: "should not be used" }; },
      AI: { run: async () => { throw new Error("production AI path should not be used for invalid option"); } },
    };
    const cors = new Headers();

    // Non-empty request with selected_option not present in active activity options.
    // Contract (A5.11b): unknown option => invalid_input (no-op), not unknown_eval; no evidence/turn/mastery/advance.
    const h7Body = {
      child_id: childId,
      session_token: token,
      submission_id: "sub_h7_1",
      message: "Aku pilih Z karena bingung.",
      activity_id: "prac_math_frac_1",
      selected_option: "Z",
      reason: "bingung"
    };

    const before = await snap(db, sessionId);
    const res1 = await handleSessionMessage(makeReq(sessionId, h7Body, token), env, cors, sessionId);
    const text1 = await res1.text();
    let json1; try { json1 = JSON.parse(text1); } catch { json1 = { raw: text1 }; }
    const after1 = await snap(db, sessionId);

    assert.equal(res1.status, 200, `H7 status ${res1.status}: ${text1}`);
    assert.equal(json1?.session_id, sessionId);
    // no-op: session unchanged
    assert.equal(Number(after1.sess.state_version), 0);
    assert.equal(after1.sess.stage, "practice");
    assert.equal(after1.sess.last_submission_id, null);
    // submission completed with snapshot + diagnostic
    assert.equal(after1.subs.length, 1);
    assert.equal(after1.subs[0].submission_id, "sub_h7_1");
    assert.equal(after1.subs[0].status, "completed");
    assert.equal(after1.subs[0].has_snapshot, 1);
    assert.equal(after1.subs[0].result_code, "invalid_input");
    const diag1 = JSON.parse(after1.subs[0].diagnostic_json || "{}");
    assert.equal(diag1.code, "invalid_option");
    assert.ok(after1.subs[0].diagnostic_json, "diagnostic should be stored");
    // no turns/evidence
    assert.equal(after1.turns.length, 0);
    assert.equal(after1.ev.length, 0);
    // Invalid option is caught before AI (early short-circuit).
    assert.equal(aiRunCalls, 0, "invalid option must not call AI/evaluator");

    // Replay
    const before2 = await snap(db, sessionId);
    const res2 = await handleSessionMessage(makeReq(sessionId, h7Body, token), env, cors, sessionId);
    const json2 = await res2.json();
    const after2 = await snap(db, sessionId);

    assert.equal(res2.status, 200);
    assert.deepEqual(json2, json1);
    assert.equal(after2.subs.length, 1);
    assert.equal(after2.turns.length, 0);
    assert.equal(after2.ev.length, 0);
    assert.equal(Number(after2.sess.state_version), 0);
    assert.equal(after2.sess.stage, "practice");
    assert.equal(after2.sess.last_submission_id, null);
    assert.deepEqual(after2.subs, before2.subs);
    assert.equal(aiRunCalls, 0, "replay must not call AI/evaluator");
  } finally {
    if (proxy && typeof proxy.dispose === "function") await proxy.dispose();
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
    try { fs.unlinkSync(out); } catch {}
  }
});

test("A5.11a-H8A direct handler: stale state_version before finalization => 409, no partial finalization writes", async () => {
  const getPlatformProxy = await loadPlatformProxy();
  const { out, mod } = await loadHandlerBundle();
  const { handleSessionMessage } = mod;

  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-a511h8a-"));
  const persistPath = path.join(base, "persist");
  fs.mkdirSync(persistPath, { recursive: true });
  let proxy;
  try {
    const mig = applyMigrationsLocal(persistPath);
    proxy = await getPlatformProxy({ configPath: path.join(api, "wrangler.toml"), persist: { path: path.join(persistPath, "v3") }, remoteBindings: false });
    const db = proxy.env.DB;
    assert.ok(db);
    const tables = (await db.prepare(`SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`).all()).results.map(r => r.name);
    assert.ok(tables.includes("learning_message_submissions"), `migration missing; code=${mig.code}`);

    const token = "tok_test_1";
    const tokenHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, "0")).join("");
    const now = "2026-01-01T00:00:00Z";
    const sessionId = "sess_h8a";
    const childId = "child1";
    const competencyId = "math_sd4_fractions_meaning_compare";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a',?4,?5,NULL,NULL,0,NULL,NULL,?5)`).bind(sessionId, childId, competencyId, tokenHash, now).run();

    let aiRunCalls = 0;
    let bumpedVersion = null;
    const env = {
      ...proxy.env,
      DB: db,
      __TEST_AI_RUN__: async () => {
        aiRunCalls += 1;
        // Race injection point: after claim/auth/preflight, before finalization.
        const r = await db.prepare(`UPDATE learning_sessions SET state_version = COALESCE(state_version,0) + 1, updated_at='2026-01-01T00:00:01Z' WHERE id=?1`).bind(sessionId).run();
        bumpedVersion = (await db.prepare(`SELECT state_version FROM learning_sessions WHERE id=?1`).bind(sessionId).first()).state_version;
        return { response: JSON.stringify({ reply_text: "Bagus, kamu sudah menjawab. Sekarang lanjut.", mode: "practice", question_count: 0, evidence_signal: { answer_result: "correct", reasoning_quality: "adequate", evidence_quality: "none", misconception_tag: null, help_level: "none", confidence_signal: "high" }, next_stage_suggestion: "practice", safety_flags: [] }) };
      },
      AI: { run: async () => { throw new Error("production AI path should not be used"); } },
    };
    const cors = new Headers();
    const body = { child_id: childId, session_token: token, submission_id: "sub_h8a_1", message: "Aku pilih 1/3 karena bagiannya lebih besar.", activity_id: "prac_math_frac_1", selected_option: "A", reason: "Karena potongannya lebih besar." };

    const before = await snap(db, sessionId);
    const res = await handleSessionMessage(makeReq(sessionId, body, token), env, cors, sessionId);
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = { raw: text }; }
    const after = await snap(db, sessionId);

    assert.equal(aiRunCalls, 1, "AI seam should run once (race injected there)");
    assert.equal(Number(bumpedVersion), 1, "harness bump applied");
    assert.equal(res.status, 409, `expected 409, got ${res.status}: ${text}`);
    assert.ok(json?.error || json?.code);
    // External bump remains (harness change), but no handler-finalization bump beyond it.
    assert.equal(Number(after.sess.state_version), 1);
    assert.equal(after.sess.stage, "practice");
    // last_activity_id may be bootstrapped by handler pre-claim (metadata-only) or was already set; it must NOT be advanced by failed finalization.
    assert.equal(after.sess.last_activity_id, "prac_math_frac_1");
    // No partial finalization writes
    assert.equal(after.turns.length, 0);
    assert.equal(after.ev.length, 0);
    // Submission must NOT be completed with success snapshot
    assert.equal(after.subs.length, 1);
    assert.notEqual(after.subs[0].status, "completed");
    assert.equal(after.subs[0].has_snapshot, 0);
    // last_submission_id not set by failed finalization
    assert.equal(after.sess.last_submission_id, null);
  } finally {
    if (proxy && typeof proxy.dispose === "function") await proxy.dispose();
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
    try { fs.unlinkSync(out); } catch {}
  }
});

test("A5.11a-H8B direct handler: stale activity/stage before finalization => 409, no partial finalization writes", async () => {
  const getPlatformProxy = await loadPlatformProxy();
  const { out, mod } = await loadHandlerBundle();
  const { handleSessionMessage } = mod;

  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-a511h8b-"));
  const persistPath = path.join(base, "persist");
  fs.mkdirSync(persistPath, { recursive: true });
  let proxy;
  try {
    const mig = applyMigrationsLocal(persistPath);
    proxy = await getPlatformProxy({ configPath: path.join(api, "wrangler.toml"), persist: { path: path.join(persistPath, "v3") }, remoteBindings: false });
    const db = proxy.env.DB;
    assert.ok(db);

    const token = "tok_test_1";
    const tokenHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, "0")).join("");
    const now = "2026-01-01T00:00:00Z";
    const sessionId = "sess_h8b";
    const childId = "child1";
    const competencyId = "math_sd4_fractions_meaning_compare";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a',?4,?5,NULL,NULL,0,NULL,NULL,?5)`).bind(sessionId, childId, competencyId, tokenHash, now).run();

    let aiRunCalls = 0;
    const env = {
      ...proxy.env,
      DB: db,
      __TEST_AI_RUN__: async () => {
        aiRunCalls += 1;
        // Race: change active activity (and stage) before finalization.
        await db.prepare(`UPDATE learning_sessions SET last_activity_id='prac_math_frac_2', stage='practice', updated_at='2026-01-01T00:00:01Z' WHERE id=?1`).bind(sessionId).run();
        return { response: JSON.stringify({ reply_text: "Bagus, kamu sudah menjawab. Sekarang lanjut.", mode: "practice", question_count: 0, evidence_signal: { answer_result: "correct", reasoning_quality: "adequate", evidence_quality: "none", misconception_tag: null, help_level: "none", confidence_signal: "high" }, next_stage_suggestion: "practice", safety_flags: [] }) };
      },
      AI: { run: async () => { throw new Error("production AI path should not be used"); } },
    };
    const cors = new Headers();
    const body = { child_id: childId, session_token: token, submission_id: "sub_h8b_1", message: "Aku pilih 1/3 karena bagiannya lebih besar.", activity_id: "prac_math_frac_1", selected_option: "A", reason: "Karena potongannya lebih besar." };

    const before = await snap(db, sessionId);
    const res = await handleSessionMessage(makeReq(sessionId, body, token), env, cors, sessionId);
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = { raw: text }; }
    const after = await snap(db, sessionId);

    assert.equal(aiRunCalls, 1);
    assert.equal(res.status, 409, `expected 409, got ${res.status}: ${text}`);
    assert.ok(json?.error || json?.code);
    // Harness-changed activity remains (external change), no handler finalization writes
    assert.equal(after.sess.last_activity_id, "prac_math_frac_2");
    assert.equal(after.sess.stage, "practice");
    assert.equal(Number(after.sess.state_version), 0, "version must not be bumped by failed finalization");
    assert.equal(after.turns.length, 0);
    assert.equal(after.ev.length, 0);
    assert.equal(after.subs.length, 1);
    assert.notEqual(after.subs[0].status, "completed");
    assert.equal(after.subs[0].has_snapshot, 0);
    assert.equal(after.sess.last_submission_id, null);
  } finally {
    if (proxy && typeof proxy.dispose === "function") await proxy.dispose();
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
    try { fs.unlinkSync(out); } catch {}
  }
});

test("A5.11a-H8 negative control: valid request without race still succeeds", async () => {
  const getPlatformProxy = await loadPlatformProxy();
  const { out, mod } = await loadHandlerBundle();
  const { handleSessionMessage } = mod;

  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-a511h8c-"));
  const persistPath = path.join(base, "persist");
  fs.mkdirSync(persistPath, { recursive: true });
  let proxy;
  try {
    const mig = applyMigrationsLocal(persistPath);
    proxy = await getPlatformProxy({ configPath: path.join(api, "wrangler.toml"), persist: { path: path.join(persistPath, "v3") }, remoteBindings: false });
    const db = proxy.env.DB;
    assert.ok(db);

    const token = "tok_test_1";
    const tokenHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, "0")).join("");
    const now = "2026-01-01T00:00:00Z";
    const sessionId = "sess_h8c";
    const childId = "child1";
    const competencyId = "math_sd4_fractions_meaning_compare";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a',?4,?5,NULL,NULL,0,NULL,NULL,?5)`).bind(sessionId, childId, competencyId, tokenHash, now).run();

    let aiRunCalls = 0;
    const env = {
      ...proxy.env,
      DB: db,
      __TEST_AI_RUN__: async () => {
        aiRunCalls += 1;
        return { response: JSON.stringify({ reply_text: "Bagus, kamu sudah menjawab. Sekarang lanjut.", mode: "practice", question_count: 0, evidence_signal: { answer_result: "correct", reasoning_quality: "adequate", evidence_quality: "none", misconception_tag: null, help_level: "none", confidence_signal: "high" }, next_stage_suggestion: "practice", safety_flags: [] }) };
      },
      AI: { run: async () => { throw new Error("production AI path should not be used"); } },
    };
    const cors = new Headers();
    const body = { child_id: childId, session_token: token, submission_id: "sub_h8c_1", message: "Aku pilih 1/3 karena bagiannya lebih besar.", activity_id: "prac_math_frac_1", selected_option: "A", reason: "Karena potongannya lebih besar." };

    const res = await handleSessionMessage(makeReq(sessionId, body, token), env, cors, sessionId);
    const json = await res.json();
    const after = await snap(db, sessionId);

    assert.equal(res.status, 200, `negative control should succeed: ${JSON.stringify(json)}`);
    assert.equal(aiRunCalls, 1);
    assert.equal(after.subs.length, 1);
    assert.equal(after.subs[0].status, "completed");
    assert.equal(after.turns.length, 2);
    assert.equal(after.ev.length, 1);
    assert.equal(Number(after.sess.state_version), 1);
  } finally {
    if (proxy && typeof proxy.dispose === "function") await proxy.dispose();
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
    try { fs.unlinkSync(out); } catch {}
  }
});

test("A5.11a-H9A direct handler: reclaimed lease (owner B) blocks stale owner A finalization", async () => {
  const getPlatformProxy = await loadPlatformProxy();
  const { out, mod } = await loadHandlerBundle();
  const { out: subOut, mod: subMod } = await loadSubmissionBundle();
  const { handleSessionMessage } = mod;
  const { reclaimSubmission, getSubmission } = subMod;

  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-a511h9a-"));
  const persistPath = path.join(base, "persist");
  fs.mkdirSync(persistPath, { recursive: true });
  let proxy;
  try {
    const mig = applyMigrationsLocal(persistPath);
    proxy = await getPlatformProxy({ configPath: path.join(api, "wrangler.toml"), persist: { path: path.join(persistPath, "v3") }, remoteBindings: false });
    const db = proxy.env.DB;
    assert.ok(db);
    const tables = (await db.prepare(`SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`).all()).results.map(r => r.name);
    assert.ok(tables.includes("learning_message_submissions"), `migration missing; code=${mig.code}`);

    const token = "tok_test_1";
    const tokenHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, "0")).join("");
    const now = "2026-01-01T00:00:00Z";
    const sessionId = "sess_h9a";
    const childId = "child1";
    const competencyId = "math_sd4_fractions_meaning_compare";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a',?4,?5,NULL,NULL,0,NULL,NULL,?5)`).bind(sessionId, childId, competencyId, tokenHash, now).run();

    let aiRunCalls = 0;
    let ownerA = null;
    let ownerB = "owner-b-reclaim-token";
    let reclaimOk = null;
    let afterReclaimRow = null;
    const env = {
      ...proxy.env,
      DB: db,
      __TEST_AI_RUN__: async () => {
        aiRunCalls += 1;
        // Race point: A has claimed submission. Expire lease, then B reclaims via real function.
        const rowA = await getSubmission(db, "sub_h9a_1");
        ownerA = rowA?.owner_token || null;
        assert.ok(ownerA, "owner A token must exist");
        assert.equal(rowA.status, "claimed");
        // make lease expired
        await db.prepare(`UPDATE learning_message_submissions SET lease_expires_at='2000-01-01T00:00:00Z', updated_at='2026-01-01T00:00:01Z' WHERE submission_id=?1`).bind("sub_h9a_1").run();
        // B reclaims using real implementation
        reclaimOk = await reclaimSubmission(db, {
          submission_id: "sub_h9a_1",
          session_id: sessionId,
          child_id: childId,
          request_hash: rowA.request_hash,
          owner_token: ownerB,
          lease_expires_at: "2099-01-01T00:00:00Z",
          now: "2026-01-01T00:00:02Z",
        });
        afterReclaimRow = await getSubmission(db, "sub_h9a_1");
        return { response: JSON.stringify({ reply_text: "Bagus, kamu sudah menjawab. Sekarang lanjut.", mode: "practice", question_count: 0, evidence_signal: { answer_result: "correct", reasoning_quality: "adequate", evidence_quality: "none", misconception_tag: null, help_level: "none", confidence_signal: "high" }, next_stage_suggestion: "practice", safety_flags: [] }) };
      },
      AI: { run: async () => { throw new Error("production AI path should not be used"); } },
    };
    const cors = new Headers();
    const body = { child_id: childId, session_token: token, submission_id: "sub_h9a_1", message: "Aku pilih 1/3 karena bagiannya lebih besar.", activity_id: "prac_math_frac_1", selected_option: "A", reason: "Karena potongannya lebih besar." };

    const res = await handleSessionMessage(makeReq(sessionId, body, token), env, cors, sessionId);
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = { raw: text }; }
    const after = await snap(db, sessionId);
    const finalRow = await getSubmission(db, "sub_h9a_1");

    assert.equal(aiRunCalls, 1);
    assert.equal(reclaimOk, true, "B reclaim must succeed");
    assert.ok(ownerA && ownerA !== ownerB);
    assert.equal(afterReclaimRow.owner_token, ownerB);
    assert.equal(afterReclaimRow.status, "claimed");
    // A must be rejected
    assert.equal(res.status, 409, `expected 409, got ${res.status}: ${text}`);
    assert.ok(json?.error || json?.code);
    // B ownership preserved, no A overwrite
    assert.equal(finalRow.owner_token, ownerB);
    assert.equal(finalRow.status, "claimed");
    assert.equal(finalRow.response_snapshot_json, null);
    // no partial finalization writes
    assert.equal(after.turns.length, 0);
    assert.equal(after.ev.length, 0);
    assert.equal(Number(after.sess.state_version), 0);
    assert.equal(after.sess.last_submission_id, null);
    assert.equal(after.sess.stage, "practice");
  } finally {
    if (proxy && typeof proxy.dispose === "function") await proxy.dispose();
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
    try { fs.unlinkSync(out); } catch {}
    try { fs.unlinkSync(subOut); } catch {}
  }
});

test("A5.11a-H9B direct handler: expired lease WITHOUT reclaim does not revoke owner A (finalize succeeds)", async () => {
  const getPlatformProxy = await loadPlatformProxy();
  const { out, mod } = await loadHandlerBundle();
  const { out: subOut, mod: subMod } = await loadSubmissionBundle();
  const { handleSessionMessage } = mod;
  const { getSubmission } = subMod;

  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-a511h9b-"));
  const persistPath = path.join(base, "persist");
  fs.mkdirSync(persistPath, { recursive: true });
  let proxy;
  try {
    const mig = applyMigrationsLocal(persistPath);
    proxy = await getPlatformProxy({ configPath: path.join(api, "wrangler.toml"), persist: { path: path.join(persistPath, "v3") }, remoteBindings: false });
    const db = proxy.env.DB;
    assert.ok(db);

    const token = "tok_test_1";
    const tokenHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, "0")).join("");
    const now = "2026-01-01T00:00:00Z";
    const sessionId = "sess_h9b";
    const childId = "child1";
    const competencyId = "math_sd4_fractions_meaning_compare";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a',?4,?5,NULL,NULL,0,NULL,NULL,?5)`).bind(sessionId, childId, competencyId, tokenHash, now).run();

    let aiRunCalls = 0;
    let ownerA = null;
    const env = {
      ...proxy.env,
      DB: db,
      __TEST_AI_RUN__: async () => {
        aiRunCalls += 1;
        const rowA = await getSubmission(db, "sub_h9b_1");
        ownerA = rowA?.owner_token || null;
        // Expire lease only; NO reclaim, NO owner token change.
        await db.prepare(`UPDATE learning_message_submissions SET lease_expires_at='2000-01-01T00:00:00Z', updated_at='2026-01-01T00:00:01Z' WHERE submission_id=?1`).bind("sub_h9b_1").run();
        return { response: JSON.stringify({ reply_text: "Bagus, kamu sudah menjawab. Sekarang lanjut.", mode: "practice", question_count: 0, evidence_signal: { answer_result: "correct", reasoning_quality: "adequate", evidence_quality: "none", misconception_tag: null, help_level: "none", confidence_signal: "high" }, next_stage_suggestion: "practice", safety_flags: [] }) };
      },
      AI: { run: async () => { throw new Error("production AI path should not be used"); } },
    };
    const cors = new Headers();
    const body = { child_id: childId, session_token: token, submission_id: "sub_h9b_1", message: "Aku pilih 1/3 karena bagiannya lebih besar.", activity_id: "prac_math_frac_1", selected_option: "A", reason: "Karena potongannya lebih besar." };

    const res = await handleSessionMessage(makeReq(sessionId, body, token), env, cors, sessionId);
    const json = await res.json();
    const after = await snap(db, sessionId);
    const finalRow = await getSubmission(db, "sub_h9b_1");

    assert.equal(res.status, 200, `H9B should succeed: ${JSON.stringify(json)}`);
    assert.equal(aiRunCalls, 1);
    assert.ok(ownerA);
    // owner token unchanged (no reclaim happened)
    assert.equal(finalRow.owner_token, ownerA);
    assert.equal(finalRow.status, "completed");
    assert.ok(finalRow.response_snapshot_json);
    assert.equal(after.turns.length, 2);
    assert.equal(after.ev.length, 1);
    assert.equal(Number(after.sess.state_version), 1);
  } finally {
    if (proxy && typeof proxy.dispose === "function") await proxy.dispose();
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
    try { fs.unlinkSync(out); } catch {}
    try { fs.unlinkSync(subOut); } catch {}
  }
});

test("A5.11a-H9C negative control: valid owner with valid lease succeeds normally", async () => {
  const getPlatformProxy = await loadPlatformProxy();
  const { out, mod } = await loadHandlerBundle();
  const { handleSessionMessage } = mod;

  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-a511h9c-"));
  const persistPath = path.join(base, "persist");
  fs.mkdirSync(persistPath, { recursive: true });
  let proxy;
  try {
    const mig = applyMigrationsLocal(persistPath);
    proxy = await getPlatformProxy({ configPath: path.join(api, "wrangler.toml"), persist: { path: path.join(persistPath, "v3") }, remoteBindings: false });
    const db = proxy.env.DB;
    assert.ok(db);

    const token = "tok_test_1";
    const tokenHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, "0")).join("");
    const now = "2026-01-01T00:00:00Z";
    const sessionId = "sess_h9c";
    const childId = "child1";
    const competencyId = "math_sd4_fractions_meaning_compare";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a',?4,?5,NULL,NULL,0,NULL,NULL,?5)`).bind(sessionId, childId, competencyId, tokenHash, now).run();

    let aiRunCalls = 0;
    const env = {
      ...proxy.env, DB: db,
      __TEST_AI_RUN__: async () => { aiRunCalls += 1; return { response: JSON.stringify({ reply_text: "Bagus, kamu sudah menjawab. Sekarang lanjut.", mode: "practice", question_count: 0, evidence_signal: { answer_result: "correct", reasoning_quality: "adequate", evidence_quality: "none", misconception_tag: null, help_level: "none", confidence_signal: "high" }, next_stage_suggestion: "practice", safety_flags: [] }) }; },
      AI: { run: async () => { throw new Error("production AI path should not be used"); } },
    };
    const cors = new Headers();
    const body = { child_id: childId, session_token: token, submission_id: "sub_h9c_1", message: "Aku pilih 1/3 karena bagiannya lebih besar.", activity_id: "prac_math_frac_1", selected_option: "A", reason: "Karena potongannya lebih besar." };

    const res = await handleSessionMessage(makeReq(sessionId, body, token), env, cors, sessionId);
    const json = await res.json();
    const after = await snap(db, sessionId);

    assert.equal(res.status, 200, `H9C should succeed: ${JSON.stringify(json)}`);
    assert.equal(aiRunCalls, 1);
    assert.equal(after.subs.length, 1);
    assert.equal(after.subs[0].status, "completed");
    assert.equal(after.turns.length, 2);
    assert.equal(after.ev.length, 1);
    assert.equal(Number(after.sess.state_version), 1);
  } finally {
    if (proxy && typeof proxy.dispose === "function") await proxy.dispose();
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
    try { fs.unlinkSync(out); } catch {}
  }
});

test("A5.11a-H9 no-op ownership guard: real reclaimSubmission + finalizeNoOp reject stale owner A", async () => {
  const getPlatformProxy = await loadPlatformProxy();
  const { out: subOut, mod: subMod } = await loadSubmissionBundle();
  const { createClaimedSubmission, reclaimSubmission, finalizeNoOp, getSubmission } = subMod;

  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-a511h9noop-"));
  const persistPath = path.join(base, "persist");
  fs.mkdirSync(persistPath, { recursive: true });
  let proxy;
  try {
    const mig = applyMigrationsLocal(persistPath);
    proxy = await getPlatformProxy({ configPath: path.join(api, "wrangler.toml"), persist: { path: path.join(persistPath, "v3") }, remoteBindings: false });
    const db = proxy.env.DB;
    assert.ok(db);

    const now = "2026-01-01T00:00:00Z";
    const sessionId = "sess_h9noop";
    const childId = "child1";
    const competencyId = "math_sd4_fractions_meaning_compare";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a','tokhash',?4,NULL,NULL,0,NULL,'prac_math_frac_1',?4)`).bind(sessionId, childId, competencyId, now).run();

    const submissionId = "sub_h9_noop";
    const requestHash = "hash_same_1";
    const ownerA = "owner-a";
    const ownerB = "owner-b";
    await createClaimedSubmission(db, {
      submission_id: submissionId, session_id: sessionId, child_id: childId, activity_id: "prac_math_frac_1",
      request_hash: requestHash, input_kind: "invalid_input", status: "claimed", owner_token: ownerA,
      lease_expires_at: "2000-01-01T00:00:00Z", attempt_count: 1, expected_state_version: 0,
      created_at: now, updated_at: now,
    });

    // B reclaims with real function
    const reclaimed = await reclaimSubmission(db, { submission_id: submissionId, session_id: sessionId, child_id: childId, request_hash: requestHash, owner_token: ownerB, lease_expires_at: "2099-01-01T00:00:00Z", now: "2026-01-01T00:00:02Z" });
    assert.equal(reclaimed, true);
    const afterReclaim = await getSubmission(db, submissionId);
    assert.equal(afterReclaim.owner_token, ownerB);
    assert.equal(afterReclaim.status, "claimed");

    // A tries to finalize no-op with stale owner token
    const outA = await finalizeNoOp(db, {
      submission_id: submissionId, session_id: sessionId, child_id: childId, activity_id: "prac_math_frac_1",
      request_hash: requestHash, owner_token: ownerA, expected_state_version: 0, expected_stage: "practice",
      input_kind: "invalid_input",
      response_snapshot: { session_id: sessionId, reply: { reply_text: "stale" } },
      diagnostic: { code: "missing_option" },
      now: "2026-01-01T00:00:03Z",
    });
    assert.equal(outA.ok, false);
    assert.equal(outA.http, 409);

    const afterA = await getSubmission(db, submissionId);
    assert.equal(afterA.owner_token, ownerB, "B owner token must remain");
    assert.equal(afterA.status, "claimed", "must not be completed by A");
    assert.equal(afterA.response_snapshot_json, null, "A must not store snapshot");
    assert.equal(afterA.diagnostic_json, null);
    // session unchanged
    const sess = await db.prepare(`SELECT state_version,last_submission_id,stage FROM learning_sessions WHERE id=?1`).bind(sessionId).first();
    assert.equal(Number(sess.state_version), 0);
    assert.equal(sess.last_submission_id, null);
    assert.equal(sess.stage, "practice");
  } finally {
    if (proxy && typeof proxy.dispose === "function") await proxy.dispose();
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
    try { fs.unlinkSync(subOut); } catch {}
  }
});

test("A5.11a-H10A direct handler: commit succeeds then transport-lost response; retry returns identical snapshot (no side effects)", async () => {
  const getPlatformProxy = await loadPlatformProxy();
  const { out, mod } = await loadHandlerBundle();
  const { handleSessionMessage } = mod;

  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-a511h10a-"));
  const persistPath = path.join(base, "persist");
  fs.mkdirSync(persistPath, { recursive: true });
  let proxy;
  try {
    const mig = applyMigrationsLocal(persistPath);
    proxy = await getPlatformProxy({ configPath: path.join(api, "wrangler.toml"), persist: { path: path.join(persistPath, "v3") }, remoteBindings: false });
    const db = proxy.env.DB;
    assert.ok(db);
    const tables = (await db.prepare(`SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`).all()).results.map(r => r.name);
    assert.ok(tables.includes("learning_message_submissions"), `migration missing; code=${mig.code}`);

    const token = "tok_test_1";
    const tokenHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, "0")).join("");
    const now = "2026-01-01T00:00:00Z";
    const sessionId = "sess_h10a";
    const childId = "child1";
    const competencyId = "math_sd4_fractions_meaning_compare";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a',?4,?5,NULL,NULL,0,NULL,NULL,?5)`).bind(sessionId, childId, competencyId, tokenHash, now).run();

    let aiRunCalls = 0;
    const env = { ...proxy.env, DB: db,
      __TEST_AI_RUN__: async () => { aiRunCalls += 1; return { response: JSON.stringify({ reply_text: "Bagus, kamu sudah menjawab. Sekarang lanjut.", mode: "practice", question_count: 0, evidence_signal: { answer_result: "correct", reasoning_quality: "adequate", evidence_quality: "none", misconception_tag: null, help_level: "none", confidence_signal: "high" }, next_stage_suggestion: "practice", safety_flags: [] }) }; },
      AI: { run: async () => { throw new Error("production AI path should not be used"); } },
    };
    const cors = new Headers();
    const body = { child_id: childId, session_token: token, submission_id: "sub_h10a_1", message: "Aku pilih 1/3 karena bagiannya lebih besar.", activity_id: "prac_math_frac_1", selected_option: "A", reason: "Karena potongannya lebih besar." };

    // First request: handler completes and returns 200 (commit succeeded). Simulate transport loss by discarding response.
    const res1 = await handleSessionMessage(makeReq(sessionId, body, token), env, cors, sessionId);
    const json1 = await res1.json(); // handler did return 200; we "lose" it at transport/client layer after this point
    assert.equal(res1.status, 200, "first request should commit+return 200 (transport loss simulated after)");
    const afterCommit = await snap(db, sessionId);
    // Commit proof before retry
    assert.equal(afterCommit.subs.length, 1);
    assert.equal(afterCommit.subs[0].status, "completed");
    assert.equal(afterCommit.subs[0].has_snapshot, 1);
    assert.equal(afterCommit.turns.length, 2);
    assert.equal(afterCommit.ev.length, 1);
    assert.equal(Number(afterCommit.sess.state_version), 1);
    assert.equal(aiRunCalls, 1);

    // --- simulated response loss here (client never got json1) ---

    // Retry with same submission_id + same payload
    const res2 = await handleSessionMessage(makeReq(sessionId, body, token), env, cors, sessionId);
    const json2 = await res2.json();
    const afterRetry = await snap(db, sessionId);

    assert.equal(res2.status, 200);
    assert.deepEqual(json2, json1, "retry snapshot must be semantically identical");
    assert.equal(afterRetry.subs.length, 1, "no duplicate submission");
    assert.equal(afterRetry.turns.length, 2, "no duplicate turns");
    assert.equal(afterRetry.ev.length, 1, "no duplicate evidence");
    assert.equal(Number(afterRetry.sess.state_version), 1, "version bumped only once");
    assert.equal(afterRetry.sess.stage, afterCommit.sess.stage);
    assert.equal(afterRetry.sess.last_submission_id, afterCommit.sess.last_submission_id);
    assert.deepEqual(afterRetry.subs, afterCommit.subs);
    assert.equal(aiRunCalls, 1, "retry must not call AI/evaluator again");

    // Security regression: same submission_id, different payload => 409, no leak/overwrite
    // Note: after session moved on, P0 stale-activity may be surfaced before payload-conflict; both are safe 409s.
    const badPayload = { ...body, message: "Aku pilih 1/6 karena beda.", selected_option: "B", reason: "beda" };
    const resBad = await handleSessionMessage(makeReq(sessionId, badPayload, token), env, cors, sessionId);
    const badJson = await resBad.json();
    const afterBad = await snap(db, sessionId);
    assert.equal(resBad.status, 409);
    assert.ok(badJson?.error || badJson?.code, "must return conflict/stale error");
    // Must not leak completed snapshot and must not mutate state
    assert.notDeepEqual(badJson, json1);
    assert.deepEqual(afterBad.subs, afterCommit.subs);
    assert.equal(afterBad.turns.length, 2);
    assert.equal(afterBad.ev.length, 1);
    assert.equal(Number(afterBad.sess.state_version), 1);
    assert.equal(aiRunCalls, 1);

    // Security regression: different session cannot replay snapshot
    const sessionId2 = "sess_h10a_other";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a',?4,?5,NULL,NULL,0,NULL,NULL,?5)`).bind(sessionId2, childId, competencyId, tokenHash, now).run();
    const resOtherSession = await handleSessionMessage(makeReq(sessionId2, body, token), env, cors, sessionId2);
    const otherSessionJson = await resOtherSession.json();
    assert.notEqual(resOtherSession.status, 200, "must not replay across sessions");
    assert.notDeepEqual(otherSessionJson, json1);
    const afterOther = await snap(db, sessionId2);
    assert.equal(afterOther.subs.length === 0 || afterOther.subs[0]?.status !== "completed" || afterOther.subs[0]?.submission_id !== "sub_h10a_1", true);

    // Security regression: different child cannot replay
    const sessionId3 = "sess_h10a_child2";
    const child2 = "child2";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a',?4,?5,NULL,NULL,0,NULL,NULL,?5)`).bind(sessionId3, child2, competencyId, tokenHash, now).run();
    const bodyChild2 = { ...body, child_id: child2 };
    const resOtherChild = await handleSessionMessage(makeReq(sessionId3, bodyChild2, token), env, cors, sessionId3);
    const otherChildJson = await resOtherChild.json();
    assert.notEqual(resOtherChild.status, 200);
    assert.notDeepEqual(otherChildJson, json1);
  } finally {
    if (proxy && typeof proxy.dispose === "function") await proxy.dispose();
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
    try { fs.unlinkSync(out); } catch {}
  }
});

test("A5.11a-H10B direct handler: in-progress (claimed/active lease) => 202, then completed => 200 replay (no duplicate finalize)", async () => {
  const getPlatformProxy = await loadPlatformProxy();
  const { out, mod } = await loadHandlerBundle();
  const { handleSessionMessage } = mod;

  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-a511h10b-"));
  const persistPath = path.join(base, "persist");
  fs.mkdirSync(persistPath, { recursive: true });
  let proxy;
  try {
    const mig = applyMigrationsLocal(persistPath);
    proxy = await getPlatformProxy({ configPath: path.join(api, "wrangler.toml"), persist: { path: path.join(persistPath, "v3") }, remoteBindings: false });
    const db = proxy.env.DB;
    assert.ok(db);

    const token = "tok_test_1";
    const tokenHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, "0")).join("");
    const now = "2026-01-01T00:00:00Z";
    const sessionId = "sess_h10b";
    const childId = "child1";
    const competencyId = "math_sd4_fractions_meaning_compare";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a',?4,?5,NULL,NULL,0,NULL,NULL,?5)`).bind(sessionId, childId, competencyId, tokenHash, now).run();

    let aiRunCalls = 0;
    let sawProcessing202 = null;
    const cors = new Headers();
    const body = { child_id: childId, session_token: token, submission_id: "sub_h10b_1", message: "Aku pilih 1/3 karena bagiannya lebih besar.", activity_id: "prac_math_frac_1", selected_option: "A", reason: "Karena potongannya lebih besar." };
    const env = { ...proxy.env, DB: db,
      __TEST_AI_RUN__: async () => {
        aiRunCalls += 1;
        // While A is in-flight (claimed, active lease), B retries same submission => should get 202.
        const resB = await handleSessionMessage(makeReq(sessionId, body, token), env, cors, sessionId);
        const jsonB = await resB.json();
        sawProcessing202 = { status: resB.status, body: jsonB };
        return { response: JSON.stringify({ reply_text: "Bagus, kamu sudah menjawab. Sekarang lanjut.", mode: "practice", question_count: 0, evidence_signal: { answer_result: "correct", reasoning_quality: "adequate", evidence_quality: "none", misconception_tag: null, help_level: "none", confidence_signal: "high" }, next_stage_suggestion: "practice", safety_flags: [] }) };
      },
      AI: { run: async () => { throw new Error("production AI path should not be used"); } },
    };

    // A completes; during A's in-flight, B observed 202.
    const resA = await handleSessionMessage(makeReq(sessionId, body, token), env, cors, sessionId);
    const jsonA = await resA.json();
    const afterA = await snap(db, sessionId);

    assert.equal(resA.status, 200);
    assert.ok(sawProcessing202);
    assert.equal(sawProcessing202.status, 202, "in-progress duplicate should be 202");
    assert.equal(sawProcessing202.body?.status, "processing");
    assert.equal(sawProcessing202.body?.submission_id, "sub_h10b_1");
    // no snapshot returned on 202
    assert.equal(sawProcessing202.body?.reply, undefined);
    // A finalized once
    assert.equal(afterA.subs.length, 1);
    assert.equal(afterA.subs[0].status, "completed");
    assert.equal(afterA.turns.length, 2);
    assert.equal(afterA.ev.length, 1);
    assert.equal(Number(afterA.sess.state_version), 1);
    assert.equal(aiRunCalls, 1, "B's 202 must not trigger AI/finalize; only A ran");

    // After completed: same request becomes 200 replay
    const resC = await handleSessionMessage(makeReq(sessionId, body, token), env, cors, sessionId);
    const jsonC = await resC.json();
    const afterC = await snap(db, sessionId);
    assert.equal(resC.status, 200);
    assert.deepEqual(jsonC, jsonA);
    assert.deepEqual(afterC.subs, afterA.subs);
    assert.equal(afterC.turns.length, 2);
    assert.equal(afterC.ev.length, 1);
    assert.equal(Number(afterC.sess.state_version), 1);
    assert.equal(aiRunCalls, 1);

    // Negative control: different submission_id on a fresh session => normal new finalization
    const sessionId2 = "sess_h10b_nc";
    await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,state_version,last_submission_id,last_activity_id,updated_at)
      VALUES (?1,?2,'math',?3,'practice','active','m4_frac_a',?4,?5,NULL,NULL,0,NULL,NULL,?5)`).bind(sessionId2, childId, competencyId, tokenHash, now).run();
    const body2 = { ...body, submission_id: "sub_h10b_2" };
    const resNew = await handleSessionMessage(makeReq(sessionId2, body2, token), env, cors, sessionId2);
    const jsonNew = await resNew.json();
    const afterNew = await snap(db, sessionId2);
    assert.equal(resNew.status, 200, `negative control should succeed: ${JSON.stringify(jsonNew)}`);
    assert.ok(jsonNew?.session_id);
    assert.equal(afterNew.subs.length, 1);
    assert.equal(afterNew.turns.length, 2);
    assert.equal(afterNew.ev.length, 1);
    assert.equal(Number(afterNew.sess.state_version), 1);
    assert.equal(aiRunCalls, 2);
  } finally {
    if (proxy && typeof proxy.dispose === "function") await proxy.dispose();
    try { fs.rmSync(base, { recursive: true, force: true }); } catch {}
    try { fs.unlinkSync(out); } catch {}
  }
});
