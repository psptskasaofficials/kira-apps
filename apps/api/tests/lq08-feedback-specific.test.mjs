import test from "node:test";
import assert from "node:assert/strict";
import { buildPartialFeedback, buildAnswerResultPrefix } from "../src/evaluation.ts";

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
  assert.doesNotMatch(text, /kamu sudah paham|paham sepenuhnya|hebat sekali/i);
}

test("LQ-08: jawaban benar + alasan belum cukup (MCQ pecahan) merujuk jawaban benar dan minta alasan spesifik", () => {
  const msg = buildPartialFeedback({
    competencyId: "math_sd4_fractions_meaning_compare",
    activityPrompt: "Mana yang lebih besar, 1/2 atau 1/4?",
    selectionCorrect: true,
    selectedOptionId: "A",
  });
  assert.match(msg, /Pilihanmu sudah benar/i);
  assert.match(msg, /alasan/i);
  assert.doesNotMatch(msg, /Belum tepat/i);
  oneQuestion(msg);
  noInternalLabels(msg);
  noMasteryClaim(msg);
});

test("LQ-08: jawaban salah + miskonsepsi pecahan diketahui memberi bimbingan spesifik (bukan generik)", () => {
  const msg = buildPartialFeedback({
    competencyId: "math_sd4_fractions_meaning_compare",
    activityPrompt: "Mana yang lebih besar, 1/2 atau 1/4?",
    selectionCorrect: false,
    misconceptionTag: "denominator_bigger_means_bigger",
    selectedOptionId: "B",
  });
  assert.match(msg, /penyebut|bagian sama besar|makin kecil/i);
  assert.doesNotMatch(msg, /Pilihanmu sudah benar/i);
  noInternalLabels(msg);
  // references the misconception concretely, not generic "coba lagi"
  assert.doesNotMatch(msg.toLowerCase(), /^belum tepat\. coba pikirkan lagi/);
});

test("LQ-08: jawaban parsial (bukan benar penuh) tidak diklaim benar", () => {
  const msg = buildPartialFeedback({
    competencyId: "bi_sd4_main_idea",
    activityPrompt: "Apa ide pokok paragraf itu?",
    selectionCorrect: null,
  });
  assert.doesNotMatch(msg, /Pilihanmu sudah benar|Jawabanmu benar/i);
  atMostOneQuestion(msg);
  noInternalLabels(msg);
  noMasteryClaim(msg);
});

test("LQ-08: jawaban ambigu/unknown tidak mengarang kebenaran", () => {
  const msg = buildPartialFeedback({
    competencyId: "bi_sd4_sequence_events",
    activityPrompt: "Urutan peristiwa yang tepat adalah...",
    selectionCorrect: null,
  });
  assert.doesNotMatch(msg, /Pilihanmu sudah benar|Jawabanmu benar|Bagus|Hebat/i);
  assert.match(msg, /petunjuk waktu|kalimat mana/i);
  atMostOneQuestion(msg);
  noInternalLabels(msg);
});

test("LQ-08: prefix merujuk jawaban aktual anak (option id) saat salah", () => {
  const prefix = buildAnswerResultPrefix({ answerResult: "incorrect", selectionCorrect: false, selectedOptionId: "B" });
  assert.match(prefix || "", /Pilihan B belum tepat/);
  assert.doesNotMatch(prefix || "", /Pilihanmu sudah benar/);
});

test("LQ-08: prefix merujuk jawaban aktual anak saat parsial tapi pilihan tidak confirmed benar", () => {
  const prefix = buildAnswerResultPrefix({ answerResult: "partial", selectionCorrect: null, selectedOptionId: "C" });
  assert.match(prefix || "", /Pilihan C/);
  assert.doesNotMatch(prefix || "", /Pilihanmu sudah benar/);
});

test("LQ-08: prefix benar + evidence belum cukup tidak klaim paham", () => {
  const prefix = buildAnswerResultPrefix({ answerResult: "correct", selectionCorrect: true, evidenceAdequate: false, selectedOptionId: "A" });
  assert.equal(prefix, "Jawabanmu benar. ");
  assert.doesNotMatch(prefix, /sudah paham|paham penuh/i);
});

test("LQ-08: prefix benar + evidence cukup mengakui tepat", () => {
  const prefix = buildAnswerResultPrefix({ answerResult: "correct", selectionCorrect: true, evidenceAdequate: true, selectedOptionId: "A" });
  assert.equal(prefix, "Benar, jawabanmu sudah tepat. ");
});

test("LQ-08: feedback benar+tanpa bukti minta bukti spesifik (bukan generik)", () => {
  const msg = buildPartialFeedback({
    competencyId: "bi_sd4_main_idea",
    activityPrompt: "Apa ide pokok paragraf itu?",
    selectionCorrect: true,
    evidenceRequired: true,
    evidenceProvided: false,
    misconceptionTag: "jawaban_tanpa_bukti",
  });
  assert.match(msg, /Pilihanmu sudah benar/);
  assert.match(msg, /kalimat/i);
  assert.match(msg, /bukti/i);
  oneQuestion(msg);
  noInternalLabels(msg);
  noMasteryClaim(msg);
});

test("LQ-08: tidak ada label internal di prefix/feedback", () => {
  const cases = [
    buildAnswerResultPrefix({ answerResult: "incorrect", selectionCorrect: false, selectedOptionId: "A" }),
    buildAnswerResultPrefix({ answerResult: "partial", selectionCorrect: null, selectedOptionId: "B" }),
    buildPartialFeedback({ competencyId: "math_sd4_fractions_meaning_compare", activityPrompt: "Mana yang lebih besar, 1/2 atau 1/4?", selectionCorrect: false, misconceptionTag: "denominator_bigger_means_bigger" }),
  ];
  for (const msg of cases) {
    noInternalLabels(String(msg || ""));
  }
});
