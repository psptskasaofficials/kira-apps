import test from "node:test";
import assert from "node:assert/strict";
import { evaluateMultipleSelect, buildPartialFeedback, buildAnswerResultPrefix } from "../src/evaluation.ts";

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

const correct = ["A", "C"];

test("LQ-05B multiple_select: semua pilihan benar => selectionCorrect true, feedback tidak menyatakan salah", () => {
  const ev = evaluateMultipleSelect(["A", "C"], correct);
  assert.equal(ev.answer_result, "correct");
  const sc = selCorrect(ev.answer_result);
  assert.equal(sc, true);
  const msg = buildPartialFeedback({
    competencyId: "math_sd4_fractions_meaning_compare",
    activityPrompt: "Pilih semua pecahan yang senilai dengan 1/2.",
    selectionCorrect: sc,
  });
  assert.match(msg, /Pilihanmu sudah benar|Jawabanmu benar/i);
  assert.doesNotMatch(msg, /Belum tepat|belum sepenuhnya tepat/i);
  oneQuestion(msg);
  noInternalLabels(msg);
  noMasteryClaim(msg);
});

test("LQ-05B multiple_select: ada pilihan berlebih/salah => tidak mengklaim benar", () => {
  const ev = evaluateMultipleSelect(["A", "B", "C"], correct); // includes wrong extra B
  assert.equal(ev.answer_result, "partial"); // overlap exists but not exact
  const sc = selCorrect(ev.answer_result);
  assert.equal(sc, null); // parsial => jangan klaim benar
  const prefix = buildAnswerResultPrefix({ answerResult: ev.answer_result, selectionCorrect: sc, selectedOptionId: null });
  const msg = buildPartialFeedback({
    competencyId: "math_sd4_fractions_meaning_compare",
    activityPrompt: "Pilih semua pecahan yang senilai dengan 1/2.",
    selectionCorrect: sc,
  });
  assert.doesNotMatch(String(prefix || "") + msg, /Pilihanmu sudah benar|Jawabanmu benar/i);
  assert.doesNotMatch(String(prefix || ""), /sudah paham/i);
  atMostOneQuestion(msg);
  noInternalLabels(msg);
});

test("LQ-05B multiple_select: pilihan salah total => selectionCorrect false, tidak mengklaim benar", () => {
  const ev = evaluateMultipleSelect(["B", "D"], correct);
  assert.equal(ev.answer_result, "incorrect");
  const sc = selCorrect(ev.answer_result);
  assert.equal(sc, false);
  const prefix = buildAnswerResultPrefix({ answerResult: ev.answer_result, selectionCorrect: sc, selectedOptionId: null });
  assert.match(String(prefix), /Belum tepat/);
  assert.doesNotMatch(String(prefix), /Pilihanmu sudah benar/);
  noInternalLabels(String(prefix));
});

test("LQ-05B multiple_select: jawaban parsial (kurang satu) => tidak mengklaim benar / tidak klaim paham", () => {
  const ev = evaluateMultipleSelect(["A"], correct); // missing C
  assert.equal(ev.answer_result, "partial");
  const sc = selCorrect(ev.answer_result);
  assert.equal(sc, null);
  const msg = buildPartialFeedback({
    competencyId: "math_sd4_fractions_meaning_compare",
    activityPrompt: "Pilih semua pecahan yang senilai dengan 1/2.",
    selectionCorrect: sc,
  });
  assert.doesNotMatch(msg, /Pilihanmu sudah benar/i);
  atMostOneQuestion(msg);
  noInternalLabels(msg);
  noMasteryClaim(msg);
});

test("LQ-05B multiple_select: kosong/malformed => evaluator deterministik incorrect, tidak klaim benar", () => {
  const empty = evaluateMultipleSelect([], correct);
  const malformed = evaluateMultipleSelect("A", correct);
  const dup = evaluateMultipleSelect(["A", "A"], correct);
  assert.equal(empty.answer_result, "incorrect");
  assert.equal(malformed.answer_result, "incorrect");
  assert.equal(dup.answer_result, "incorrect");
  for (const ev of [empty, malformed, dup]) {
    const sc = selCorrect(ev.answer_result);
    assert.equal(sc, false);
    const prefix = buildAnswerResultPrefix({ answerResult: ev.answer_result, selectionCorrect: sc, selectedOptionId: null });
    assert.doesNotMatch(String(prefix || ""), /Pilihanmu sudah benar/);
    noInternalLabels(String(prefix || ""));
  }
});
