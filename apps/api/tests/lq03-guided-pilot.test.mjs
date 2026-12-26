import test from "node:test";
import assert from "node:assert/strict";
import { evaluateGuidedResponse, evaluateGuidedExpectedAnswer, evaluateChoiceReason } from "../src/evaluation.ts";
import fs from "node:fs";

const cfg = JSON.parse(fs.readFileSync(new URL("../src/config/sd4_slice.json", import.meta.url), "utf8"));
const math = cfg.competencies.find((c) => c.competency_id === "math_sd4_fractions_meaning_compare");
const bi = cfg.competencies.find((c) => c.competency_id === "bi_sd4_main_idea");
const mathGuided = (math.learn_flow?.steps || []).find((s) => s.id === "guided");
const biGuided = (bi.learn_flow?.steps || []).find((s) => s.id === "guided");

function evalMath(msg) {
  return evaluateGuidedResponse({
    message: msg,
    activity: { type: "guided_prompt", prompt: mathGuided.prompt, expected: mathGuided.expected, guided_rubric: mathGuided.guided_rubric },
    subject: "math",
    competencyId: math.competency_id,
  });
}
function evalBi(msg) {
  return evaluateGuidedResponse({
    message: msg,
    activity: { type: "guided_prompt", prompt: biGuided.prompt, guided_rubric: biGuided.guided_rubric },
    subject: "bahasa_indonesia",
    competencyId: bi.competency_id,
  });
}

test("LQ-03 math guided: correct concise fraction answer", () => {
  const r = evalMath("1/4");
  assert.equal(r.answer_result, "correct");
  assert.notEqual(r.reasoning_quality, "adequate"); // no explanation shown
  assert.notEqual(r.evidence_quality, "adequate");
});

test("LQ-03 math guided: correct child-language paraphrase", () => {
  for (const msg of ["satu per empat", "seperempat", "1 dari 4 bagian", "satu bagian dari empat bagian"]) {
    const r = evalMath(msg);
    assert.equal(r.answer_result, "correct", msg);
  }
});

test("LQ-03 math guided: correct answer with part-whole meaning can be adequate evidence", () => {
  const r = evalMath("1/4 karena satu bagian dari empat bagian sama besar");
  assert.equal(r.answer_result, "correct");
  assert.equal(r.reasoning_quality, "adequate");
  assert.equal(r.evidence_quality, "adequate");
});

test("LQ-03 math guided: partial understanding (mentions one part but no fraction)", () => {
  const r = evalMath("satu bagian");
  assert.equal(r.answer_result, "partial");
  assert.notEqual(r.evidence_quality, "adequate");
});

test("LQ-03 math guided: known misconception inverted numerator/denominator", () => {
  const r = evalMath("4/1");
  assert.equal(r.answer_result, "incorrect");
  assert.equal(r.misconception_tag, "fraction_numerator_denominator_inverted");
});

test("LQ-03 math guided: known misconception wrong part count", () => {
  const r = evalMath("1/2");
  assert.equal(r.answer_result, "incorrect");
  assert.equal(r.misconception_tag, "fraction_wrong_part_count");
});

test("LQ-03 math guided: count-not-unit-part misconception", () => {
  const r = evalMath("4");
  assert.equal(r.answer_result, "incorrect");
  assert.equal(r.misconception_tag, "fraction_count_not_unit_part");
});

test("LQ-03 math guided: irrelevant response is not adequate", () => {
  const r = evalMath("pizza itu enak sekali saya suka");
  assert.equal(r.answer_result, "incorrect");
  assert.notEqual(r.evidence_quality, "adequate");
});

test("LQ-03 math guided: long irrelevant response does not get false adequate evidence", () => {
  const r = evalMath("saya pikir pizza itu sangat enak dan saya suka sekali makan pizza bersama keluarga karena rasanya lezat dan banyak sekali");
  assert.notEqual(r.answer_result, "correct");
  assert.notEqual(r.evidence_quality, "adequate");
});

test("LQ-03 BI guided: correct concise answer with sufficient basis is adequate", () => {
  const r = evalBi("Ide pokoknya Rina rajin merapikan kamar karena semua kalimat menceritakan kegiatan merapikan kamar.");
  assert.equal(r.answer_result, "correct");
  assert.equal(r.reasoning_quality, "adequate");
});

test("LQ-03 BI guided: correct child-language paraphrase", () => {
  const r = evalBi("kebiasaan Rina merapikan kamarnya");
  assert.equal(r.answer_result, "correct");
});

test("LQ-03 BI guided: correct core answer but insufficient explanation is not adequate", () => {
  const r = evalBi("Rina merapikan kamar");
  assert.equal(r.answer_result, "correct");
  assert.notEqual(r.reasoning_quality, "adequate");
  assert.notEqual(r.evidence_quality, "adequate");
});

test("LQ-03 BI guided: detail-only is misconception, not adequate", () => {
  const r = evalBi("Rina menyapu kamar setiap pagi");
  assert.equal(r.answer_result, "incorrect");
  assert.equal(r.misconception_tag, "detail_as_main_idea");
});

test("LQ-03 BI guided: irrelevant response does not fabricate adequate evidence", () => {
  const r = evalBi("aku suka main bola");
  assert.equal(r, null); // no deterministic match -> honest unknown/no fabricated evidence
});

test("LQ-03/LQ-10 guided rubric present on known guided steps", () => {
  const rubricSteps = [];
  for (const c of cfg.competencies) {
    for (const s of (c.learn_flow?.steps || [])) {
      if (s.guided_rubric) rubricSteps.push(`${c.competency_id}:${s.id}:${s.guided_rubric.kind}`);
    }
  }
  assert.deepEqual(rubricSteps.sort(), [
    "bi_sd4_main_idea:guided:main_idea_open",
    "bi_sd4_sequence_events:guided:sequence_next_event",
    "math_sd4_fractions_meaning_compare:guided:fraction_unit_part",
    "math_sd4_place_value_10000:guided:place_value_reason",
  ]);
});

test("LQ-03 regression: existing guided expected evaluator still works for place value/sequence style", () => {
  assert.equal(evaluateGuidedExpectedAnswer("Rak C 1.332 buku", "Rak C; 1.332 buku"), "correct");
  assert.equal(evaluateGuidedExpectedAnswer("Kue dipanggang oleh orang dewasa", "Kue dipanggang oleh orang dewasa"), "correct");
});
