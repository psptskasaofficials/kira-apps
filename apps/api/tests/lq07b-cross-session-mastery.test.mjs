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
async function loadLearningBundle() {
  const out = path.join(os.tmpdir(), `kira-lq07b-${Date.now()}-${Math.random().toString(16).slice(2)}.mjs`);
  execFileSync(esbuild, [path.join(api, "src/learning.ts"), "--bundle", "--platform=node", "--format=esm", "--target=node22", `--outfile=${out}`], { stdio: "pipe" });
  return await import(pathToFileURL(out).href + `?t=${Date.now()}`);
}
function applyMigrationsLocal(persistPath) {
  try {
    execFileSync(process.execPath, [wranglerJs, "d1", "migrations", "apply", "DB", "--local", "--persist-to", persistPath, "--config", path.join(api, "wrangler.toml")], { cwd: api, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) { /* verify via DB below */ }
}

const comp = {
  competency_id: "math_sd4_fractions_meaning_compare",
  title: "Makna dan perbandingan pecahan sederhana",
  subcompetencies: [
    { subcompetency_id: "SC1", title: "Makna pecahan", indicators: [{ indicator_id: "I1", text: "i1" }, { indicator_id: "I2", text: "i2" }] }
  ]
};

async function seedSession(db, { id, child, competency, status, created_at, completed_at = null }) {
  await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text)
    VALUES (?1,?2,'math',?3,'learn',?4,NULL,'tokhash',?5,?6,NULL)`).bind(id, child, competency, status, created_at, completed_at).run();
}
async function seedEv(db, { id, session, child, indicator, answer, reasoning, evidence, is_transfer = 0, help = "none", created_at }) {
  await db.prepare(`INSERT INTO learning_evidence (id,session_id,child_id,indicator_id,answer_result,reasoning_quality,evidence_quality,misconception_tag,help_level,confidence_signal,is_transfer,created_at)
    VALUES (?1,?2,?3,?4,?5,?6,?7,NULL,?8,'high',?9,?10)`).bind(id, session, child, indicator, answer, reasoning, evidence, help, is_transfer, created_at).run();
}

test("LQ-07B: cross-session aggregation preserves history and is idempotent on recompletion", async () => {
  const getPlatformProxy = await loadPlatformProxy();
  const learning = await loadLearningBundle();
  const { getEvidenceByChildCompetency, getEvidenceBySession, aggregateMastery, saveMastery } = learning;
  assert.equal(typeof getEvidenceByChildCompetency, "function");

  const base = fs.mkdtempSync(path.join(os.tmpdir(), "kira-lq07b-"));
  const persistPath = path.join(base, "persist");
  fs.mkdirSync(persistPath, { recursive: true });
  applyMigrationsLocal(persistPath);
  const proxy = await getPlatformProxy({ configPath: path.join(api, "wrangler.toml"), persist: { path: path.join(persistPath, "v3") }, remoteBindings: false });
  const db = proxy.env.DB;
  assert.ok(db);

  // Session 1 (completed, good evidence with transfer) - child A, target competency
  await seedSession(db, { id: "s1", child: "cA", competency: comp.competency_id, status: "completed", created_at: "2026-12-01T00:00:00Z", completed_at: "2026-12-01T00:10:00Z" });
  await seedEv(db, { id: "e1", session: "s1", child: "cA", indicator: "I1", answer: "correct", reasoning: "adequate", evidence: "adequate", is_transfer: 0, created_at: "2026-12-01T00:01:00Z" });
  await seedEv(db, { id: "e2", session: "s1", child: "cA", indicator: "I1", answer: "correct", reasoning: "adequate", evidence: "adequate", is_transfer: 0, created_at: "2026-12-01T00:02:00Z" });
  await seedEv(db, { id: "e3", session: "s1", child: "cA", indicator: "I1", answer: "correct", reasoning: "adequate", evidence: "adequate", is_transfer: 1, created_at: "2026-12-01T00:03:00Z" });
  await seedEv(db, { id: "e4", session: "s1", child: "cA", indicator: "I2", answer: "correct", reasoning: "adequate", evidence: "adequate", is_transfer: 0, created_at: "2026-12-01T00:04:00Z" });
  await seedEv(db, { id: "e5", session: "s1", child: "cA", indicator: "I2", answer: "correct", reasoning: "adequate", evidence: "adequate", is_transfer: 0, created_at: "2026-12-01T00:05:00Z" });
  await seedEv(db, { id: "e6", session: "s1", child: "cA", indicator: "I2", answer: "correct", reasoning: "adequate", evidence: "adequate", is_transfer: 1, created_at: "2026-12-01T00:06:00Z" });

  // Session 2 (completed, worse/partial) - same child+competency
  await seedSession(db, { id: "s2", child: "cA", competency: comp.competency_id, status: "completed", created_at: "2026-12-02T00:00:00Z", completed_at: "2026-12-02T00:10:00Z" });
  await seedEv(db, { id: "e7", session: "s2", child: "cA", indicator: "I1", answer: "partial", reasoning: "weak", evidence: "weak", is_transfer: 0, created_at: "2026-12-02T00:01:00Z" });
  await seedEv(db, { id: "e8", session: "s2", child: "cA", indicator: "I2", answer: "incorrect", reasoning: "none", evidence: "none", is_transfer: 0, created_at: "2026-12-02T00:02:00Z" });

  // Session 3 (ACTIVE, should NOT be counted) - same child+competency
  await seedSession(db, { id: "s3", child: "cA", competency: comp.competency_id, status: "active", created_at: "2026-12-03T00:00:00Z", completed_at: null });
  await seedEv(db, { id: "e9", session: "s3", child: "cA", indicator: "I1", answer: "incorrect", reasoning: "none", evidence: "none", is_transfer: 0, created_at: "2026-12-03T00:01:00Z" });

  // Different competency (completed) - must not mix
  await seedSession(db, { id: "sOtherComp", child: "cA", competency: "bi_sd4_main_idea", status: "completed", created_at: "2026-12-02T00:00:00Z", completed_at: "2026-12-02T00:10:00Z" });
  await seedEv(db, { id: "e10", session: "sOtherComp", child: "cA", indicator: "I1", answer: "incorrect", reasoning: "none", evidence: "none", is_transfer: 0, created_at: "2026-12-02T00:01:00Z" });

  // Different child (completed) - must not mix
  await seedSession(db, { id: "sOtherChild", child: "cB", competency: comp.competency_id, status: "completed", created_at: "2026-12-02T00:00:00Z", completed_at: "2026-12-02T00:10:00Z" });
  await seedEv(db, { id: "e11", session: "sOtherChild", child: "cB", indicator: "I1", answer: "incorrect", reasoning: "none", evidence: "none", is_transfer: 0, created_at: "2026-12-02T00:01:00Z" });

  // Cross-session evidence for completing session s2 should include s1+s2, exclude s3(active), other comp, other child.
  const cross = await getEvidenceByChildCompetency(db, "cA", comp.competency_id, "s2");
  assert.deepEqual(cross.map((e) => e.id), ["e1","e2","e3","e4","e5","e6","e7","e8"]);

  // Session-only (old behavior) would see only s2
  const s2Only = await getEvidenceBySession(db, "s2");
  assert.deepEqual(s2Only.map((e) => e.id), ["e7","e8"]);

  const byIndCross = {};
  for (const e of cross) (byIndCross[e.indicator_id] ||= []).push(e);
  const crossAgg = aggregateMastery("cA", comp.competency_id, comp, byIndCross);

  const byIndS2 = {};
  for (const e of s2Only) (byIndS2[e.indicator_id] ||= []).push(e);
  const s2Agg = aggregateMastery("cA", comp.competency_id, comp, byIndS2);

  // Cross-session preserves proven history: should NOT collapse to s2-only poor result.
  // s2-only has partial/incorrect => not cakap/mahir. Cross-session includes strong s1 history.
  assert.notEqual(crossAgg.level, "belum_cukup_bukti");
  assert.notEqual(s2Agg.level, "mahir");
  // Key property: cross-session is not worse than session-only in this case (history preserved)
  const order = ["belum_cukup_bukti","pengenalan","berkembang","cakap","mahir"];
  assert.ok(order.indexOf(crossAgg.level) >= order.indexOf(s2Agg.level), `cross ${crossAgg.level} should be >= s2-only ${s2Agg.level}`);

  // Persist and verify mastery_state reflects cross-session aggregation
  await saveMastery(db, "cA", comp.competency_id, crossAgg);
  const rows = (await db.prepare(`SELECT subcompetency_id,level,evidence_count FROM mastery_state WHERE child_id=?1 AND competency_id=?2 ORDER BY subcompetency_id`).bind("cA", comp.competency_id).all()).results;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].level, crossAgg.level);
  assert.equal(rows[0].evidence_count, 8); // 4 I1 + 4 I2 evidence rows across s1+s2

  // Re-completion (idempotent): recompute from same completed evidence => same result
  const cross2 = await getEvidenceByChildCompetency(db, "cA", comp.competency_id, "s2");
  const byIndCross2 = {};
  for (const e of cross2) (byIndCross2[e.indicator_id] ||= []).push(e);
  const crossAgg2 = aggregateMastery("cA", comp.competency_id, comp, byIndCross2);
  assert.deepEqual(crossAgg2, crossAgg);

  await proxy.dispose();
});
