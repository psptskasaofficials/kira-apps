import test from "node:test";
import assert from "node:assert/strict";
import { buildPartialFeedback } from "../src/evaluation.ts";

test("LQ-05: correct selection + insufficient reasoning acknowledges correct choice and asks to explain (fraction)", () => {
  const msg = buildPartialFeedback({
    competencyId: "math_sd4_fractions_meaning_compare",
    activityPrompt: "Mana yang lebih besar, 1/2 atau 1/4?",
    selectionCorrect: true,
  });
  assert.match(msg, /Pilihanmu sudah benar/i);
  assert.match(msg, /jelaskan alasanmu|alasan/i);
  assert.doesNotMatch(msg, /Belum tepat/i);
  assert.equal((msg.match(/\?/g) || []).length, 1);
});

test("LQ-05: correct selection + missing evidence asks for bukti without calling wrong", () => {
  const msg = buildPartialFeedback({
    competencyId: "bi_sd4_main_idea",
    activityPrompt: "Apa ide pokok paragraf itu?",
    selectionCorrect: true,
    evidenceRequired: true,
    evidenceProvided: false,
    misconceptionTag: "jawaban_tanpa_bukti",
  });
  assert.match(msg, /Pilihanmu sudah benar/i);
  assert.match(msg, /kalimat/i);
  assert.doesNotMatch(msg, /Belum tepat/i);
});

test("LQ-05: correct selection + BI main idea insufficient reason asks to summarize whole paragraph", () => {
  const msg = buildPartialFeedback({
    competencyId: "bi_sd4_main_idea",
    activityPrompt: "Apa ide pokok paragraf itu?",
    selectionCorrect: true,
  });
  assert.match(msg, /Pilihanmu sudah benar/i);
  assert.match(msg, /seluruh isi paragraf|merangkum/i);
});

test("LQ-05: unknown/ambiguous selection keeps neutral guidance (no fabricated correctness)", () => {
  const msg = buildPartialFeedback({
    competencyId: "bi_sd4_sequence_events",
    activityPrompt: "Urutan peristiwa yang tepat adalah...",
    selectionCorrect: null,
  });
  assert.doesNotMatch(msg, /Pilihanmu sudah benar/i);
  assert.match(msg, /Petunjuk waktu|kalimat mana/i);
});

test("LQ-05: incorrect/unknown selection does not claim correct", () => {
  const msg = buildPartialFeedback({
    competencyId: "math_sd4_fractions_meaning_compare",
    activityPrompt: "Mana yang lebih besar, 1/2 atau 1/4?",
    selectionCorrect: false,
  });
  assert.doesNotMatch(msg, /Pilihanmu sudah benar/i);
});

test("LQ-05: misconception feedback still specific (denominator)", () => {
  const msg = buildPartialFeedback({
    competencyId: "math_sd4_fractions_meaning_compare",
    activityPrompt: "Mana yang lebih besar, 1/2 atau 1/4?",
    misconceptionTag: "denominator_bigger_means_bigger",
    selectionCorrect: false,
  });
  assert.match(msg, /penyebut|bagian sama besar|lebih kecil/i);
});

test("LQ-05: does not expose internal labels", () => {
  const msg = buildPartialFeedback({
    competencyId: "math_sd4_fractions_meaning_compare",
    activityPrompt: "Mana yang lebih besar, 1/2 atau 1/4?",
    selectionCorrect: true,
  });
  assert.doesNotMatch(msg, /reasoning_quality|evidence_quality|correctAdequate|answer_result/);
});
