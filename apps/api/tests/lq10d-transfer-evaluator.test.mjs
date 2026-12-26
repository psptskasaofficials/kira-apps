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

async function loadPlatformProxy() { return (await import(pathToFileURL(wranglerCli).href)).getPlatformProxy; }
async function loadIndexBundle() {
  const out = path.join(os.tmpdir(), `kira-lq10d-${Date.now()}-${Math.random().toString(16).slice(2)}.mjs`);
  execFileSync(esbuild, [path.join(api, "src/index.ts"), "--bundle", "--platform=node", "--format=esm", "--target=node22", `--outfile=${out}`], { stdio: "pipe" });
  return await import(pathToFileURL(out).href + `?t=${Date.now()}`);
}
function applyMigrationsLocal(persistPath) {
  try { execFileSync(process.execPath, [wranglerJs, "d1", "migrations", "apply", "DB", "--local", "--persist-to", persistPath, "--config", path.join(api, "wrangler.toml")], { cwd: api, encoding: "utf8", stdio: ["ignore","pipe","pipe"] }); } catch {}
}
async function sha256Hex(input) {
  const bytes = new TextEncoder().encode(input);
  const h = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(h)).map((b)=>b.toString(16).padStart(2,"0")).join("");
}
function req(url, body) {
  return new Request(url, { method: "POST", headers: { "content-type": "application/json", "origin": "http://localhost:3000" }, body: JSON.stringify(body) });
}
async function setup() {
  const getPlatformProxy = await loadPlatformProxy();
  const mod = await loadIndexBundle();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-lq10d-"));
  const persistPath = path.join(base, "persist"); fs.mkdirSync(persistPath, { recursive: true });
  applyMigrationsLocal(persistPath);
  const proxy = await getPlatformProxy({ configPath: path.join(api, "wrangler.toml"), persist: { path: path.join(persistPath, "v3") }, remoteBindings: false });
  const env = { ...proxy.env, PLAYGROUND_ACCESS_CODE: "test", ALLOWED_ORIGIN: "http://localhost:3000", __TEST_AI_RUN__: async () => ({ response: JSON.stringify({ reply_text: "Coba jelaskan lagi ya.", next_prompt: null, emotion_label: "neutral", confidence: 0.7, evidence_signal: {} }) }) };
  return { proxy, env, fetcher: mod.default };
}
async function seedActiveSessionAtTransfer(db, { sessionId, childId, token, competencyId }) {
  const hash = await sha256Hex(token);
  const items = transferItems(competencyId);
  const tIndex = items.findIndex((p) => p.type === "transfer");
  await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text,last_activity_id,state_version)
    VALUES (?1,?2,?3,?4,'practice','active',NULL,?5,'2026-12-20T00:00:00Z',NULL,NULL,?6,0)`).bind(sessionId, childId, competencyId.startsWith('bi_') ? 'bahasa_indonesia' : 'math', competencyId, hash, transferId(competencyId)).run();
  // seed prior correct evidence so transfer item is the active practice activity
  const prior = items.slice(0, tIndex);
  for (let i = 0; i < prior.length; i++) {
    await db.prepare(`INSERT INTO learning_evidence (id,session_id,child_id,indicator_id,answer_result,reasoning_quality,evidence_quality,misconception_tag,help_level,confidence_signal,is_transfer,created_at)
      VALUES (?1,?2,?3,?4,'correct','adequate','adequate',NULL,'none','high',0,?5)`).bind(`evp_${sessionId}_${i}`, sessionId, childId, prior[i].indicator_id || prior[i].activity?.indicator_id || 'I1', `2026-12-20T00:0${i}:00Z`).run();
  }
}
function transferItems(competencyId) {
  const config = JSON.parse(fs.readFileSync(path.resolve(api, "src/config/sd4_slice.json"), "utf8"));
  return config.competencies.find(c=>c.competency_id===competencyId).practice_items;
}
function transferId(competencyId) {
  const items = transferItems(competencyId);
  return items.find(p=>p.type==='transfer').id;
}
async function postTransfer({ fetcher, env, sessionId, childId, token, competencyId, submissionId, reason, selected_option }) {
  const activity_id = transferId(competencyId);
  const res = await fetcher.fetch(req(`https://local/v1/learning/sessions/${sessionId}/message`, {
    child_id: childId, session_token: token, submission_id: submissionId, message: reason || selected_option || "", activity_id, selected_option, reason
  }), env);
  const body = await res.json();
  return { res, body };
}

const CHILD = "c1"; const TOKEN = "tok";

test("LQ-10D fraction transfer: paraphrase correct concept accepted (not keyword-exact)", async () => {
  const { proxy, env, fetcher } = await setup();
  try {
    await seedActiveSessionAtTransfer(env.DB, { sessionId: "sF", childId: CHILD, token: TOKEN, competencyId: "math_sd4_fractions_meaning_compare" });
    const { res, body } = await postTransfer({ fetcher, env, sessionId: "sF", childId: CHILD, token: TOKEN, competencyId: "math_sd4_fractions_meaning_compare", submissionId: "subF1", selected_option: "B", reason: "Karena kalau dipotong jadi 8 potong, tiap potongnya jadi lebih kecil daripada dipotong 2." });
    assert.equal(res.status, 200, JSON.stringify(body));
    const ev = (await env.DB.prepare(`SELECT answer_result,reasoning_quality,evidence_quality,misconception_tag FROM learning_evidence WHERE session_id='sF' ORDER BY rowid DESC LIMIT 1`).bind().all()).results[0];
    assert.equal(ev.answer_result, "correct");
    assert.notEqual(ev.reasoning_quality, "none");
    assert.equal(ev.misconception_tag, null);
  } finally { await proxy.dispose(); }
});

test("LQ-10D fraction transfer: correct choice but no/weak reason is partial, not full evidence", async () => {
  const { proxy, env, fetcher } = await setup();
  try {
    await seedActiveSessionAtTransfer(env.DB, { sessionId: "sF2", childId: CHILD, token: TOKEN, competencyId: "math_sd4_fractions_meaning_compare" });
    const { res, body } = await postTransfer({ fetcher, env, sessionId: "sF2", childId: CHILD, token: TOKEN, competencyId: "math_sd4_fractions_meaning_compare", submissionId: "subF2", selected_option: "B", reason: "karena lebih kecil" });
    assert.equal(res.status, 200, JSON.stringify(body));
    const ev = (await env.DB.prepare(`SELECT answer_result,reasoning_quality,evidence_quality FROM learning_evidence WHERE session_id='sF2' ORDER BY rowid DESC LIMIT 1`).bind().all()).results[0];
    assert.equal(ev.answer_result, "partial");
    assert.notEqual(ev.evidence_quality, "adequate");
  } finally { await proxy.dispose(); }
});

test("LQ-10D fraction transfer: known misconception stays incorrect", async () => {
  const { proxy, env, fetcher } = await setup();
  try {
    await seedActiveSessionAtTransfer(env.DB, { sessionId: "sF3", childId: CHILD, token: TOKEN, competencyId: "math_sd4_fractions_meaning_compare" });
    const { res, body } = await postTransfer({ fetcher, env, sessionId: "sF3", childId: CHILD, token: TOKEN, competencyId: "math_sd4_fractions_meaning_compare", submissionId: "subF3", selected_option: "A", reason: "karena 8 lebih besar dari 2 jadi 1/8 lebih besar" });
    assert.equal(res.status, 200, JSON.stringify(body));
    const ev = (await env.DB.prepare(`SELECT answer_result,misconception_tag FROM learning_evidence WHERE session_id='sF3' ORDER BY rowid DESC LIMIT 1`).bind().all()).results[0];
    assert.equal(ev.answer_result, "incorrect");
    assert.equal(ev.misconception_tag, "denominator_bigger_means_bigger");
  } finally { await proxy.dispose(); }
});

test("LQ-10D place value transfer: paraphrase place-value reasoning accepted", async () => {
  const { proxy, env, fetcher } = await setup();
  try {
    await seedActiveSessionAtTransfer(env.DB, { sessionId: "sP", childId: CHILD, token: TOKEN, competencyId: "math_sd4_place_value_10000" });
    const { res, body } = await postTransfer({ fetcher, env, sessionId: "sP", childId: CHILD, token: TOKEN, competencyId: "math_sd4_place_value_10000", submissionId: "subP1", selected_option: "B", reason: "Ribuan dan ratusannya sama, tapi puluhannya 8 lebih besar dari 0." });
    assert.equal(res.status, 200, JSON.stringify(body));
    const ev = (await env.DB.prepare(`SELECT answer_result,reasoning_quality,misconception_tag FROM learning_evidence WHERE session_id='sP' ORDER BY rowid DESC LIMIT 1`).bind().all()).results[0];
    assert.equal(ev.answer_result, "correct");
    assert.notEqual(ev.reasoning_quality, "none");
    assert.equal(ev.misconception_tag, null);
  } finally { await proxy.dispose(); }
});

test("LQ-10D place value transfer: correct choice but no place-value reasoning is partial", async () => {
  const { proxy, env, fetcher } = await setup();
  try {
    await seedActiveSessionAtTransfer(env.DB, { sessionId: "sP2", childId: CHILD, token: TOKEN, competencyId: "math_sd4_place_value_10000" });
    const { res, body } = await postTransfer({ fetcher, env, sessionId: "sP2", childId: CHILD, token: TOKEN, competencyId: "math_sd4_place_value_10000", submissionId: "subP2", selected_option: "B", reason: "karena lebih banyak" });
    assert.equal(res.status, 200, JSON.stringify(body));
    const ev = (await env.DB.prepare(`SELECT answer_result,evidence_quality FROM learning_evidence WHERE session_id='sP2' ORDER BY rowid DESC LIMIT 1`).bind().all()).results[0];
    assert.equal(ev.answer_result, "partial");
  } finally { await proxy.dispose(); }
});

test("LQ-10D BI transfer: missing text evidence downgrades (no full evidence)", async () => {
  const { proxy, env, fetcher } = await setup();
  try {
    await seedActiveSessionAtTransfer(env.DB, { sessionId: "sB", childId: CHILD, token: TOKEN, competencyId: "bi_sd4_main_idea" });
    const { res, body } = await postTransfer({ fetcher, env, sessionId: "sB", childId: CHILD, token: TOKEN, competencyId: "bi_sd4_main_idea", submissionId: "subB1", selected_option: "C", reason: "karena itu intinya" });
    assert.equal(res.status, 200, JSON.stringify(body));
    const ev = (await env.DB.prepare(`SELECT answer_result,evidence_quality,misconception_tag FROM learning_evidence WHERE session_id='sB' ORDER BY rowid DESC LIMIT 1`).bind().all()).results[0];
    assert.notEqual(ev.answer_result, "correct");
    assert.equal(ev.evidence_quality, "none");
  } finally { await proxy.dispose(); }
});

test("LQ-10D BI transfer: text evidence present supports adequate evidence", async () => {
  const { proxy, env, fetcher } = await setup();
  try {
    await seedActiveSessionAtTransfer(env.DB, { sessionId: "sB2", childId: CHILD, token: TOKEN, competencyId: "bi_sd4_main_idea" });
    const { res, body } = await postTransfer({ fetcher, env, sessionId: "sB2", childId: CHILD, token: TOKEN, competencyId: "bi_sd4_main_idea", submissionId: "subB2", selected_option: "C", reason: "Karena semua kalimat menunjukkan Siti merawat tanaman: menyiram, membersihkan daun, memberi pupuk." });
    assert.equal(res.status, 200, JSON.stringify(body));
    const ev = (await env.DB.prepare(`SELECT answer_result,evidence_quality,misconception_tag FROM learning_evidence WHERE session_id='sB2' ORDER BY rowid DESC LIMIT 1`).bind().all()).results[0];
    assert.equal(ev.answer_result, "correct");
    assert.equal(ev.evidence_quality, "adequate");
    assert.equal(ev.misconception_tag, null);
  } finally { await proxy.dispose(); }
});

test("LQ-10D BI sequence transfer: irrelevant/no-evidence answer does not get full credit", async () => {
  const { proxy, env, fetcher } = await setup();
  try {
    await seedActiveSessionAtTransfer(env.DB, { sessionId: "sBS", childId: CHILD, token: TOKEN, competencyId: "bi_sd4_sequence_events" });
    const { res, body } = await postTransfer({ fetcher, env, sessionId: "sBS", childId: CHILD, token: TOKEN, competencyId: "bi_sd4_sequence_events", submissionId: "subBS1", selected_option: "A", reason: "karena dia haus" });
    assert.equal(res.status, 200, JSON.stringify(body));
    const ev = (await env.DB.prepare(`SELECT answer_result,evidence_quality FROM learning_evidence WHERE session_id='sBS' ORDER BY rowid DESC LIMIT 1`).bind().all()).results[0];
    // no textual evidence quoted from text => should not be full adequate
    assert.notEqual(ev.evidence_quality, "adequate");
  } finally { await proxy.dispose(); }
});
