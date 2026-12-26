import test from "node:test";
import assert from "node:assert/strict";
import { evaluateChoiceReason, evaluateGuidedResponse } from "../src/evaluation.ts";
import fs from "node:fs";

const base = {
  selectedOption: "A",
  correctOption: "A",
  requiresReason: true,
  subject: "math",
  competencyId: "math_sd4_fractions_meaning_compare",
  prompt: "Mana yang lebih besar, 1/2 atau 1/4?",
};

function ok(reason, prompt = base.prompt) {
  return evaluateChoiceReason({ ...base, reason, prompt });
}

test("LQ-04 A1: correct fraction + concise adequate explanation", () => {
  const r = ok("Karena potongan 1/2 lebih besar karena dibagi jadi 2 bagian saja.");
  assert.equal(r.answer_result, "correct");
  assert.equal(r.reasoning_quality, "adequate");
});

test("LQ-04 A2: correct fraction + natural child-language paraphrase", () => {
  const r = ok("karena dibagi empat sama besar jadi potongannya lebih kecil");
  assert.equal(r.answer_result, "correct");
  assert.equal(r.reasoning_quality, "adequate");
});

test("LQ-04 A3: correct fraction + different word order / natural phrasing", () => {
  const r = ok("kalau bagiannya lebih sedikit ukurannya jadi lebih besar");
  assert.equal(r.answer_result, "correct");
  assert.equal(r.reasoning_quality, "adequate");
});

test("LQ-04 A4: numerator/denominator explained in ordinary language (unit-fraction context)", () => {
  const r = evaluateChoiceReason({
    ...base,
    prompt: "Satu kue dipotong menjadi 4 bagian sama besar. Satu potong kue disebut ... A 1/2 B 1/4 C 4/1",
    selectedOption: "B",
    correctOption: "B",
    reason: "angka atas menunjukkan bagian yang diambil dan angka bawah menunjukkan jumlah semua potongan",
  });
  assert.equal(r.answer_result, "correct");
  assert.equal(r.reasoning_quality, "adequate");
});

test("LQ-04 B5: correct fraction symbol only is insufficient", () => {
  const r = ok("1/2");
  assert.equal(r.answer_result, "partial");
  assert.notEqual(r.reasoning_quality, "adequate");
});

test("LQ-04 B6: repeating option/question is insufficient", () => {
  const r = ok("karena 1/2 lebih besar");
  assert.equal(r.answer_result, "partial");
  assert.notEqual(r.reasoning_quality, "adequate");
});

test("LQ-04 B7: long response with no relevant conceptual explanation is insufficient", () => {
  const r = ok("saya memilih ini karena menurut saya ini benar dan saya sudah yakin sekali dengan jawaban saya tadi");
  assert.equal(r.answer_result, "partial");
  assert.notEqual(r.reasoning_quality, "adequate");
});

test("LQ-04 B8: isolated vocabulary without relationship is insufficient", () => {
  const r = ok("pembilang penyebut bagian satu empat");
  assert.equal(r.answer_result, "partial");
  assert.notEqual(r.reasoning_quality, "adequate");
});

test("LQ-04 C9: numerator/denominator reversed misconception tagged", () => {
  const r = evaluateChoiceReason({
    ...base,
    prompt: "Satu kue dipotong menjadi 4 bagian sama besar. Satu potong kue disebut ... A 1/2 B 1/4 C 4/1",
    selectedOption: "C",
    correctOption: "B",
    reason: "karena 4 pembilang dan 1 penyebut",
  });
  assert.equal(r.answer_result, "incorrect");
  assert.equal(r.misconception_tag, "fraction_numerator_denominator_inverted");
});

test("LQ-04 C10: confusion between count of parts and one part taken", () => {
  const r = evaluateChoiceReason({
    ...base,
    prompt: "Satu kue dipotong menjadi 4 bagian sama besar. Satu potong kue disebut ... A 1/2 B 1/4 C 4/1",
    selectedOption: "A",
    correctOption: "B",
    reason: "karena ada empat bagian",
  });
  assert.equal(r.answer_result, "incorrect");
  assert.equal(r.misconception_tag, "fraction_count_not_unit_part");
});

test("LQ-04 C11: unequal/wrong partition treated as wrong part-count misconception", () => {
  const r = evaluateChoiceReason({
    ...base,
    prompt: "Satu kue dipotong menjadi 4 bagian sama besar. Satu potong kue disebut ... A 1/2 B 1/4 C 4/1",
    selectedOption: "A",
    correctOption: "B",
    reason: "karena kue dipotong jadi dua bagian",
  });
  assert.equal(r.answer_result, "incorrect");
  assert.equal(r.misconception_tag, "fraction_wrong_part_count");
});

test("LQ-04 C12: incorrect answer with relevant but contradictory denominator reasoning", () => {
  const r = ok("karena penyebutnya lebih besar jadi lebih besar", base.prompt);
  const r2 = evaluateChoiceReason({ ...base, selectedOption: "B", correctOption: "A", reason: "karena penyebutnya lebih besar jadi lebih besar" });
  assert.equal(r2.answer_result, "incorrect");
  assert.equal(r2.misconception_tag, "denominator_bigger_means_bigger");
  // selection correct but contradictory reasoning should not be adequate
  const r3 = evaluateChoiceReason({ ...base, reason: "karena angka 4 lebih besar jadi 1/4 lebih besar" });
  assert.equal(r3.answer_result, "partial");
  assert.notEqual(r3.reasoning_quality, "adequate");
});

test("LQ-04 D13: irrelevant response is insufficient", () => {
  const r = ok("saya suka makan kue coklat");
  assert.equal(r.answer_result, "partial");
  assert.notEqual(r.reasoning_quality, "adequate");
});

test("LQ-04 D14: empty/no-answer behavior unchanged", () => {
  const r = ok("");
  assert.equal(r.answer_result, "partial");
  assert.equal(r.reasoning_quality, "none");
});

test("LQ-04 D15: existing fraction MCQ natural explanation still accepted", () => {
  const r = ok("Semakin banyak potongan, semakin kecil ukurannya.");
  assert.equal(r.answer_result, "correct");
  assert.equal(r.reasoning_quality, "adequate");
});

test("LQ-04 D16: LQ-03 guided fraction pilot remains valid (separate path)", () => {
  const cfg = JSON.parse(fs.readFileSync(new URL("../src/config/sd4_slice.json", import.meta.url), "utf8"));
  const math = cfg.competencies.find((c) => c.competency_id === "math_sd4_fractions_meaning_compare");
  const guided = (math.learn_flow?.steps || []).find((s) => s.id === "guided");
  const r = evaluateGuidedResponse({ message: "1/4", activity: { type: "guided_prompt", guided_rubric: guided.guided_rubric }, subject: "math", competencyId: math.competency_id });
  assert.equal(r.answer_result, "correct");
  assert.notEqual(r.evidence_quality, "adequate"); // symbol-only not over-credited
  const r2 = evaluateGuidedResponse({ message: "4/1", activity: { type: "guided_prompt", guided_rubric: guided.guided_rubric }, subject: "math", competencyId: math.competency_id });
  assert.equal(r2.misconception_tag, "fraction_numerator_denominator_inverted");
});

test("LQ-04 D18: no unintended mastery/evidence upgrade from weak/unknown reasoning", () => {
  const weak = ok("karena 1/2 lebih besar");
  assert.notEqual(weak.reasoning_quality, "adequate");
  assert.notEqual(weak.answer_result, "correct"); // partial, not correct
});
