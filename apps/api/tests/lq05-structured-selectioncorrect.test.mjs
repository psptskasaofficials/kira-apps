import test from "node:test";
import assert from "node:assert/strict";
import { evaluateTrueFalse, evaluateMatchingPairs, evaluateShortAnswer, buildPartialFeedback } from "../src/evaluation.ts";

function selCorrect(answerResult) {
  return answerResult === "correct" ? true : (answerResult === "incorrect" ? false : null);
}
function oneQuestion(text) {
  assert.equal((String(text).match(/\?/g) || []).length, 1, `expected 1 question: ${text}`);
}
function atMostOneQuestion(text) {
  assert.ok((String(text).match(/\?/g) || []).length <= 1, `expected <=1 question: ${text}`);
}
function noInternalLabels(text) {
  assert.doesNotMatch(text, /reasoning_quality|evidence_quality|correctAdequate|answer_result|misconception_tag/);
}
function noMasteryClaim(text) {
  assert.doesNotMatch(text, /kamu sudah paham|paham sepenuhnya/i);
}

// ---- TRUE/FALSE (deterministic key) ----
test("LQ-05 TF: jawaban inti benar + bukti/alasan belum cukup => akui benar, minta penjelasan, tidak klaim paham", () => {
  const ev = evaluateTrueFalse({ s1: true, s2: false, s3: true }, { s1: true, s2: false, s3: true });
  assert.equal(ev.answer_result, "correct");
  // feedback path when evidence/reason still needs support uses selectionCorrect=true
  const msg = buildPartialFeedback({
    competencyId: "bi_sd4_main_idea",
    activityPrompt: "Tentukan benar atau salah pernyataan tentang ide pokok paragraf.",
    selectionCorrect: selCorrect(ev.answer_result),
  });
  assert.match(msg, /Pilihanmu sudah benar|Jawabanmu benar/i);
  assert.doesNotMatch(msg, /Belum tepat/i);
  oneQuestion(msg);
  noInternalLabels(msg);
  noMasteryClaim(msg);
});

test("LQ-05 TF: jawaban inti salah => tidak mengakui benar, beri bimbingan", () => {
  const ev = evaluateTrueFalse({ s1: false, s2: true, s3: false }, { s1: true, s2: false, s3: true });
  assert.equal(ev.answer_result, "incorrect");
  const msg = buildPartialFeedback({
    competencyId: "bi_sd4_main_idea",
    activityPrompt: "Tentukan benar atau salah pernyataan tentang ide pokok paragraf.",
    selectionCorrect: selCorrect(ev.answer_result),
  });
  assert.doesNotMatch(msg, /Pilihanmu sudah benar|Jawabanmu benar/i);
  atMostOneQuestion(msg);
  noInternalLabels(msg);
});

test("LQ-05 TF: jawaban parsial/ambigu (sebagian benar) => tidak mengklaim benar", () => {
  const ev = evaluateTrueFalse({ s1: true, s2: true, s3: true }, { s1: true, s2: false, s3: true });
  assert.equal(ev.answer_result, "partial");
  const msg = buildPartialFeedback({
    competencyId: "bi_sd4_main_idea",
    activityPrompt: "Tentukan benar atau salah pernyataan tentang ide pokok paragraf.",
    selectionCorrect: selCorrect(ev.answer_result),
  });
  assert.doesNotMatch(msg, /Pilihanmu sudah benar/i); // parsial != inti benar penuh
  atMostOneQuestion(msg);
  noInternalLabels(msg);
});

// ---- MATCHING (deterministic key) ----
test("LQ-05 Matching: jawaban inti benar + alasan/bukti belum cukup => akui benar, minta penjelasan", () => {
  const ev = evaluateMatchingPairs({ "1": "B", "2": "C", "3": "A" }, { "1": "B", "2": "C", "3": "A" });
  assert.equal(ev.answer_result, "correct");
  const msg = buildPartialFeedback({
    competencyId: "math_sd4_fractions_meaning_compare",
    activityPrompt: "Pasangkan gambar pecahan dengan nilai yang tepat.",
    selectionCorrect: selCorrect(ev.answer_result),
  });
  assert.match(msg, /Pilihanmu sudah benar|Jawabanmu benar/i);
  assert.doesNotMatch(msg, /Belum tepat/i);
  oneQuestion(msg);
  noInternalLabels(msg);
  noMasteryClaim(msg);
});

test("LQ-05 Matching: jawaban inti salah => tidak mengakui benar", () => {
  const ev = evaluateMatchingPairs({ "1": "C", "2": "A", "3": "B" }, { "1": "B", "2": "C", "3": "A" });
  assert.equal(ev.answer_result, "incorrect");
  const msg = buildPartialFeedback({
    competencyId: "math_sd4_fractions_meaning_compare",
    activityPrompt: "Pasangkan gambar pecahan dengan nilai yang tepat.",
    selectionCorrect: selCorrect(ev.answer_result),
  });
  assert.doesNotMatch(msg, /Pilihanmu sudah benar|Jawabanmu benar/i);
  atMostOneQuestion(msg);
  noInternalLabels(msg);
});

test("LQ-05 Matching: sebagian pasangan benar (parsial) => tidak mengklaim benar penuh", () => {
  const ev = evaluateMatchingPairs({ "1": "B", "2": "A", "3": "A" }, { "1": "B", "2": "C", "3": "A" });
  assert.equal(ev.answer_result, "partial");
  const msg = buildPartialFeedback({
    competencyId: "math_sd4_fractions_meaning_compare",
    activityPrompt: "Pasangkan gambar pecahan dengan nilai yang tepat.",
    selectionCorrect: selCorrect(ev.answer_result),
  });
  assert.doesNotMatch(msg, /Pilihanmu sudah benar/i);
  atMostOneQuestion(msg);
  noInternalLabels(msg);
});

// ---- SHORT ANSWER (deterministic accepted_answers) ----
test("LQ-05 ShortAnswer: jawaban inti benar + alasan/bukti belum cukup => akui benar, minta penjelasan", () => {
  const ev = evaluateShortAnswer("memotong buah", ["memotongnya", "memotong buah", "memotong"]);
  assert.equal(ev.answer_result, "correct");
  const msg = buildPartialFeedback({
    competencyId: "bi_sd4_sequence_events",
    activityPrompt: "Apa yang dilakukan Rani setelah mencuci buah?",
    selectionCorrect: selCorrect(ev.answer_result),
  });
  assert.match(msg, /Pilihanmu sudah benar|Jawabanmu benar/i);
  assert.doesNotMatch(msg, /Belum tepat/i);
  oneQuestion(msg);
  noInternalLabels(msg);
  noMasteryClaim(msg);
});

test("LQ-05 ShortAnswer: jawaban inti salah => tidak mengakui benar", () => {
  const ev = evaluateShortAnswer("tidur", ["memotongnya", "memotong buah", "memotong"]);
  assert.equal(ev.answer_result, "incorrect");
  const msg = buildPartialFeedback({
    competencyId: "bi_sd4_sequence_events",
    activityPrompt: "Apa yang dilakukan Rani setelah mencuci buah?",
    selectionCorrect: selCorrect(ev.answer_result),
  });
  assert.doesNotMatch(msg, /Pilihanmu sudah benar|Jawabanmu benar/i);
  oneQuestion(msg);
  noInternalLabels(msg);
});

test("LQ-05 ShortAnswer: jawaban kosong/ambigu => tidak mengklaim benar, tidak fabrikasi", () => {
  const ev = evaluateShortAnswer("", ["memotongnya", "memotong buah", "memotong"]);
  assert.equal(ev.answer_result, "incorrect");
  const msg = buildPartialFeedback({
    competencyId: "bi_sd4_sequence_events",
    activityPrompt: "Apa yang dilakukan Rani setelah mencuci buah?",
    selectionCorrect: selCorrect(ev.answer_result),
  });
  assert.doesNotMatch(msg, /Pilihanmu sudah benar|Jawabanmu benar/i);
  oneQuestion(msg);
  noInternalLabels(msg);
});
