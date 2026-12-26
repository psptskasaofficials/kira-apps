import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { evaluateGuidedResponse, resolveServerLearnActivity } from "../src/evaluation.ts";

const config = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../src/config/sd4_slice.json"), "utf8"));
const comp = config.competencies.find((c) => c.competency_id === "bi_sd4_sequence_events");
const guided = comp.learn_flow.steps.find((s) => s.id === "guided");
const stimulus = comp.learn_flow.steps.find((s) => s.id === "stimulus");

function evalGuided(message) {
  return evaluateGuidedResponse({
    message,
    activity: { ...guided, type: "guided_prompt" },
    subject: "bahasa_indonesia",
    competencyId: comp.competency_id,
  });
}

test("LQ-10B config: guided prompt is grounded in Nisa stimulus and has explicit indicator/rubric", () => {
  const p = String(guided.prompt || "");
  assert.match(p.toLowerCase(), /nisa/);
  assert.match(p.toLowerCase(), /adonan/);
  assert.match(p.toLowerCase(), /cetak/);
  assert.doesNotMatch(p.toLowerCase(), /tabel|grafik|rak/);
  assert.equal(guided.indicator_id, "I1");
  assert.equal(guided.guided_rubric?.kind, "sequence_next_event");
  assert.ok(Array.isArray(guided.guided_rubric?.correct_patterns));
  // stimulus contains the actual sequence
  const s = String(stimulus.text || "").toLowerCase();
  assert.match(s, /nisa/);
  assert.match(s, /menuang adonan ke cetakan/);
  assert.match(s, /dipanggang/);
});

test("LQ-10B resolver: guided activity carries indicator_id and prompt", () => {
  const resolved = resolveServerLearnActivity({ learnFlow: comp.learn_flow, diagnosis: comp.diagnosis, evidence: [], childTurnsCount: 0 });
  assert.equal(resolved.activity.indicator_id, "I1");
  assert.match(String(resolved.activity.prompt).toLowerCase(), /setelah adonan dituangkan ke cetakan/);
});

test("LQ-10B: correct next event is accepted", () => {
  const r = evalGuided("Kue dipanggang oleh orang dewasa.");
  assert.equal(r.answer_result, "correct");
  assert.equal(r.reasoning_quality, "adequate");
  assert.equal(r.evidence_quality, "adequate");
  assert.equal(r.misconception_tag, null);
});

test("LQ-10B: paraphrase correct answer is accepted", () => {
  const cases = [
    "setelah itu kuenya dipanggang",
    "Adonan dipanggang oleh orang dewasa",
    "kue itu dipanggang di oven",
  ];
  for (const msg of cases) {
    const r = evalGuided(msg);
    assert.equal(r.answer_result, "correct", msg);
  }
});

test("LQ-10B: reversed/wrong earlier event is not correct", () => {
  const r = evalGuided("Nisa menyiapkan adonan");
  assert.equal(r.answer_result, "incorrect");
  assert.equal(r.misconception_tag, "sequence_reversal");
});

test("LQ-10B: skipped-to-end event is not correct", () => {
  const r = evalGuided("Kue siap disajikan sore hari");
  assert.equal(r.answer_result, "incorrect");
  assert.equal(r.misconception_tag, "skip_to_end");
});

test("LQ-10B: partial/related but not the asked event is partial", () => {
  const r = evalGuided("adonan dituangkan ke cetakan");
  assert.equal(r.answer_result, "partial");
  assert.equal(r.misconception_tag, null);
});

test("LQ-10B: irrelevant answer is not correct", () => {
  const r = evalGuided("aku suka kue coklat");
  assert.notEqual(r.answer_result, "correct");
  assert.notEqual(r.answer_result, "partial");
});
