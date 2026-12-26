import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { evaluateGuidedResponse } from "../src/evaluation.ts";
import { resolveServerLearnActivity } from "../src/evaluation.ts";

const config = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../src/config/sd4_slice.json"), "utf8"));
const comp = config.competencies.find((c) => c.competency_id === "math_sd4_place_value_10000");
const guided = comp.learn_flow.steps.find((s) => s.id === "guided");
const stimulus = comp.learn_flow.steps.find((s) => s.id === "stimulus");

function evalGuided(message) {
  return evaluateGuidedResponse({
    message,
    activity: { ...guided, type: "guided_prompt" },
    subject: "math",
    competencyId: comp.competency_id,
  });
}

test("LQ-10A config: guided question is answerable from 3.482 stimulus and has no unavailable references", () => {
  const p = String(guided.prompt || "");
  assert.match(p, /3\.?482/);
  assert.match(p, /8/);
  assert.doesNotMatch(p.toLowerCase(), /tabel|grafik|rak/);
  assert.equal(guided.indicator_id, "I2");
  assert.equal(guided.guided_rubric?.kind, "place_value_reason");
  assert.equal(guided.guided_rubric?.target_value, "80");
  assert.equal(guided.guided_rubric?.target_place, "puluhan");
  // stimulus still provides the 3.482 context
  assert.match(String(stimulus.text || ""), /3\.?482/);
});

test("LQ-10A resolver: guided activity carries indicator_id and prompt", () => {
  const resolved = resolveServerLearnActivity({ learnFlow: comp.learn_flow, diagnosis: comp.diagnosis, evidence: [], childTurnsCount: 0 });
  assert.equal(resolved.kind, "guided");
  assert.equal(resolved.activity.type, "guided_prompt");
  assert.equal(resolved.activity.indicator_id, "I2");
  assert.match(String(resolved.activity.prompt), /3\.?482/);
  assert.doesNotMatch(String(resolved.activity.prompt).toLowerCase(), /tabel|grafik|rak/);
});

test("LQ-10A: correct value + place reason is accepted as adequate", () => {
  const r = evalGuided("Nilai angka 8 adalah 80 karena berada di tempat puluhan.");
  assert.equal(r.answer_result, "correct");
  assert.equal(r.reasoning_quality, "adequate");
  assert.equal(r.evidence_quality, "adequate");
  assert.equal(r.misconception_tag, null);
});

test("LQ-10A: paraphrase correct answer is accepted", () => {
  const cases = [
    "80, soalnya angka 8 itu puluhan",
    "delapan puluh karena tempatnya puluhan",
    "Angka 8 nilainya 80. Itu di puluhan.",
  ];
  for (const msg of cases) {
    const r = evalGuided(msg);
    assert.equal(r.answer_result, "correct", msg);
    assert.equal(r.reasoning_quality, "adequate", msg);
  }
});

test("LQ-10A: correct value without reason is partial (not fully correct)", () => {
  const r = evalGuided("80");
  assert.equal(r.answer_result, "partial");
  assert.equal(r.reasoning_quality, "weak");
  assert.equal(r.evidence_quality, "weak");
});

test("LQ-10A: digit-value misconception is not accepted as correct", () => {
  const cases = ["8", "nilainya 8", "bernilai 8 saja"];
  for (const msg of cases) {
    const r = evalGuided(msg);
    assert.equal(r.answer_result, "incorrect", msg);
    assert.equal(r.misconception_tag, "digit_value_equals_digit", msg);
  }
});

test("LQ-10A: place confusion misconception is not accepted as correct", () => {
  const cases = ["800 karena ratusan", "nilainya 8000", "delapan ratus"];
  for (const msg of cases) {
    const r = evalGuided(msg);
    assert.equal(r.answer_result, "incorrect", msg);
  }
});

test("LQ-10A: irrelevant/insufficient answer is not correct", () => {
  const r = evalGuided("saya tidak tahu");
  assert.notEqual(r.answer_result, "correct");
  assert.notEqual(r.answer_result, "partial");
});
