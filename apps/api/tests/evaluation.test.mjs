import test from "node:test";
import assert from "node:assert/strict";
import { evaluateChoiceReason, applyTextEvidenceRequirement, evaluateGuidedExpectedAnswer, evaluateMainIdeaOpenResponse, buildPartialFeedback, buildSequenceRetryFeedback, buildSequenceRetryReply, buildLearnCompletionReply, enforceLearnCompletionReply, buildRetryEscalationFeedback, countActivityRetryReplies } from "../src/evaluation.ts";

const base = {
  selectedOption: "A",
  correctOption: "A",
  requiresReason: true,
  subject: "math",
  prompt: "Mana yang lebih besar, 1/2 atau 1/4?",
};

test("fraction comparison accepts natural Indonesian explanation that more pieces are smaller", () => {
  const result = evaluateChoiceReason({
    ...base,
    prompt: "Mana yang lebih besar? A. 1/2 B. 1/4",
    selectedOption: "A",
    correctOption: "A",
    reason: "Semakin banyak potongan, semakin kecil ukurannya.",
  });
  assert.equal(result.answer_result, "correct");
  assert.equal(result.reasoning_quality, "adequate");
});

test("retry count advances even when escalation text differs from base feedback", () => {
  const turns = [
    { role: "kira", content: "Aktivitas berikutnya sudah tampil di bawah." },
    { role: "child", content: "Pilihan A tanpa alasan." },
    { role: "kira", content: "Umpan balik awal." },
    { role: "child", content: "Alasan masih belum lengkap." },
    { role: "kira", content: "Hint eskalasi level satu." },
  ];
  assert.equal(countActivityRetryReplies(turns), 2);
  const first = buildRetryEscalationFeedback({ competencyId: "math_sd4_fractions_meaning_compare", activityPrompt: "Mana yang lebih besar?" }, 1);
  const second = buildRetryEscalationFeedback({ competencyId: "math_sd4_fractions_meaning_compare", activityPrompt: "Mana yang lebih besar?" }, 2);
  assert.notEqual(first, second);
});

test("place-value escalation is competency-aware even when prompt omits place-value keywords", () => {
  const first = buildRetryEscalationFeedback({ competencyId: "math_sd4_place_value_10000", activityPrompt: "Pada bilangan 4.271, angka 2 bernilai ..." }, 1);
  const second = buildRetryEscalationFeedback({ competencyId: "math_sd4_place_value_10000", activityPrompt: "Pada bilangan 4.271, angka 2 bernilai ..." }, 2);
  assert.notEqual(first, second);
  assert.match(first, /posisi digit/i);
});

test("fraction: correct choice with conceptually sound reason is correct", () => {
  const result = evaluateChoiceReason({ ...base, reason: "Karena satu benda dibagi 2 bagian sama besar, potongannya lebih besar." });
  assert.equal(result.answer_result, "correct");
  assert.equal(result.reasoning_quality, "adequate");
});

test("fraction: one-of-four definition is accepted for a fill-in fraction prompt", () => {
  for (const reason of [
    "Karena satu kue dibagi 4 bagian sama besar jadi satu potong bernilai 1/4.",
    "Karena satu potong adalah satu dari empat bagian yang sama besar.",
    "Pembilang 1 artinya satu bagian, penyebut 4 artinya jumlah empat bagian sama besar.",
    "Penyebut 4 menunjukkan empat bagian sama besar dan pembilang 1 menunjukkan satu bagian.",
  ]) {
    const result = evaluateChoiceReason({
      ...base,
      prompt: "Satu kue dipotong menjadi 4 bagian sama besar. Satu potong kue disebut ... A 1/2 B 1/4 C 4/1",
      selectedOption: "B",
      correctOption: "B",
      reason,
    });
    assert.equal(result.answer_result, "correct", reason);
  }
});

test("fraction: a tautological unit-fraction answer without part-whole reasoning stays partial", () => {
  const result = evaluateChoiceReason({
    ...base,
    prompt: "Satu kue dipotong menjadi 4 bagian sama besar. Satu potong kue disebut ... A 1/2 B 1/4 C 4/1",
    selectedOption: "B",
    correctOption: "B",
    reason: "Karena jawabannya 1/4.",
  });
  assert.equal(result.answer_result, "partial");
});


test("fraction: generic learning prompt is recognized from the visible option labels", () => {
  const result = evaluateChoiceReason({
    ...base,
    prompt: "Mana yang lebih besar? 1/2 1/4",
    reason: "Karena satu benda dibagi menjadi 2 bagian sama besar, jadi satu potongannya lebih besar daripada jika dibagi 4.",
  });
  assert.equal(result.answer_result, "correct");
  assert.equal(result.reasoning_quality, "adequate");
});

test("fraction: correct choice with contradictory denominator reasoning is only partial", () => {
  const result = evaluateChoiceReason({ ...base, reason: "Karena angka 4 lebih besar, maka 1/4 lebih besar." });
  assert.equal(result.answer_result, "partial");
  assert.equal(result.reasoning_quality, "weak");
});

test("fraction: correct choice with tautological reason is only partial", () => {
  const result = evaluateChoiceReason({ ...base, reason: "Karena 1/2 lebih besar." });
  assert.equal(result.answer_result, "partial");
});

test("fraction: correct choice with no reason is partial", () => {
  const result = evaluateChoiceReason({ ...base, reason: "" });
  assert.equal(result.answer_result, "partial");
  assert.equal(result.reasoning_quality, "none");
});

test("fraction: incorrect choice tags common denominator misconception phrasings", () => {
  for (const reason of [
    "Karena angka 4 lebih besar.",
    "Karena angka bawah lebih besar.",
    "Karena penyebut lebih besar.",
  ]) {
    const result = evaluateChoiceReason({ ...base, selectedOption: "B", reason });
    assert.equal(result.answer_result, "incorrect");
    assert.equal(result.misconception_tag, "denominator_bigger_means_bigger", reason);
  }
});


test("fraction: wrong 4/1 notation preserves correct part-whole understanding", () => {
  const result = evaluateChoiceReason({
    ...base,
    prompt: "Satu kue dipotong menjadi 4 bagian sama besar. Satu potong kue disebut ... A 1/2 B 1/4 C 4/1",
    selectedOption: "C",
    correctOption: "B",
    reason: "Karena satu kue dibagi 4 bagian sama besar, jadi satu bagiannya disebut 4/1.",
  });
  assert.equal(result.answer_result, "incorrect");
  assert.equal(result.reasoning_quality, "adequate");
  assert.equal(result.misconception_tag, "fraction_numerator_denominator_inverted");
});

test("fraction: verbal one-of-four explanation is recognized when option text is not in prompt", () => {
  const result = evaluateChoiceReason({
    ...base,
    prompt: "Satu kue dipotong menjadi 4 bagian sama besar. Satu potong kue disebut ...",
    selectedOption: "C",
    correctOption: "B",
    reason: "Karena satu kue dibagi 4 bagian sama besar jadi itu satu bagian dari empat bagian.",
  });
  assert.equal(result.answer_result, "incorrect");
  assert.equal(result.reasoning_quality, "adequate");
  assert.equal(result.misconception_tag, "fraction_numerator_denominator_inverted");
  assert.match(buildPartialFeedback({ misconceptionTag: result.misconception_tag }), /urutan penulisannya/);
});

test("fraction: four-part count without unit-part reasoning gets a distinct tag", () => {
  const result = evaluateChoiceReason({
    ...base,
    prompt: "Satu kue dipotong menjadi 4 bagian sama besar. Satu potong kue disebut ... A 1/2 B 1/4 C 4/1",
    selectedOption: "C",
    correctOption: "B",
    reason: "Karena ada 4 bagian.",
  });
  assert.equal(result.answer_result, "incorrect");
  assert.equal(result.misconception_tag, "fraction_count_not_unit_part");
});

test("fraction: confusing two parts with the four parts in the prompt gets a distinct tag", () => {
  const result = evaluateChoiceReason({
    ...base,
    prompt: "Satu kue dipotong menjadi 4 bagian sama besar. Satu potong kue disebut ... A 1/2 B 1/4 C 4/1",
    selectedOption: "A",
    correctOption: "B",
    reason: "Karena kue dipotong jadi dua bagian.",
  });
  assert.equal(result.answer_result, "incorrect");
  assert.equal(result.misconception_tag, "fraction_wrong_part_count");
});

test("fraction: correct choice with denominator misconception keeps a specific partial tag", () => {
  const result = evaluateChoiceReason({
    ...base,
    prompt: "Satu kue dipotong menjadi 4 bagian sama besar. Satu potong kue disebut ... A 1/2 B 1/4 C 4/1",
    selectedOption: "B",
    correctOption: "B",
    reason: "Karena angka 4 lebih besar.",
  });
  assert.equal(result.answer_result, "partial");
  assert.equal(result.misconception_tag, "denominator_bigger_means_bigger");
});

test("non-fraction prompt does not receive a fraction misconception tag", () => {
  const result = evaluateChoiceReason({
    ...base,
    selectedOption: "B",
    prompt: "Bilangan mana yang nilainya lebih besar?",
    reason: "Karena angka 4 lebih besar.",
  });
  assert.equal(result.misconception_tag, null);
});

test("non-reason activity is evaluated by the selected option", () => {
  const result = evaluateChoiceReason({ ...base, requiresReason: false, reason: "" });
  assert.equal(result.answer_result, "correct");
});

import { evaluateMatchingPairs } from "../src/evaluation.ts";

const matchingKey = { "1": "C", "2": "A", "3": "B" };

test("matching: all exact pairs are correct", () => {
  const result = evaluateMatchingPairs({ "1": "C", "2": "A", "3": "B" }, matchingKey);
  assert.equal(result.answer_result, "correct");
});

test("matching: some correct pairs are partial", () => {
  const result = evaluateMatchingPairs({ "1": "C", "2": "B", "3": "B" }, matchingKey);
  assert.equal(result.answer_result, "partial");
});

test("matching: no correct pairs are incorrect", () => {
  const result = evaluateMatchingPairs({ "1": "A", "2": "B", "3": "C" }, matchingKey);
  assert.equal(result.answer_result, "incorrect");
});

test("matching: missing or extra pairs are rejected", () => {
  assert.equal(evaluateMatchingPairs({ "1": "C", "2": "A" }, matchingKey).answer_result, "incorrect");
  assert.equal(evaluateMatchingPairs({ "1": "C", "2": "A", "3": "B", "4": "D" }, matchingKey).answer_result, "incorrect");
});

test("matching: invalid payloads are rejected safely", () => {
  assert.equal(evaluateMatchingPairs(null, matchingKey).answer_result, "incorrect");
  assert.equal(evaluateMatchingPairs(["C", "A", "B"], matchingKey).answer_result, "incorrect");
});

import { evaluateMultipleSelect, evaluateTrueFalse, evaluateShortAnswer } from "../src/evaluation.ts";

test("multiple select: exact set is correct and partial overlap is partial", () => {
  assert.equal(evaluateMultipleSelect(["A", "C"], ["A", "C"]).answer_result, "correct");
  assert.equal(evaluateMultipleSelect(["A", "B"], ["A", "C"]).answer_result, "partial");
  assert.equal(evaluateMultipleSelect(["B"], ["A", "C"]).answer_result, "incorrect");
});
test("multiple select: duplicate and malformed values are rejected", () => {
  assert.equal(evaluateMultipleSelect(["A", "A"], ["A", "C"]).answer_result, "incorrect");
  assert.equal(evaluateMultipleSelect(["a", "A"], ["A", "C"]).answer_result, "incorrect");
  assert.equal(evaluateMultipleSelect("A", ["A", "C"]).answer_result, "incorrect");
});
test("true false: all statements, partial, and malformed sets are distinguished", () => {
  const key = { s1: true, s2: false, s3: true };
  assert.equal(evaluateTrueFalse({ s1: true, s2: false, s3: true }, key).answer_result, "correct");
  assert.equal(evaluateTrueFalse({ s1: true, s2: true, s3: false }, key).answer_result, "partial");
  assert.equal(evaluateTrueFalse({ s1: false, s2: true, s3: false }, key).answer_result, "incorrect");
  assert.equal(evaluateTrueFalse({ s1: true }, key).answer_result, "incorrect");
});
test("short answer: accepted variants are normalized but unrelated answers fail", () => {
  assert.equal(evaluateShortAnswer("  IDE POKOK ", ["ide pokok", "gagasan utama"]).answer_result, "correct");
  assert.equal(evaluateShortAnswer("  GAGASÁN   UTAMA! ", ["gagasan utama"]).answer_result, "correct");
  assert.equal(evaluateShortAnswer("kalimat contoh", ["ide pokok", "gagasan utama"]).answer_result, "incorrect");
  assert.equal(evaluateShortAnswer("", ["ide pokok"]).answer_result, "incorrect");
});

test("choice with required but unvalidated generic reasoning stays partial and does not fabricate weak judgement", () => {
  const result = evaluateChoiceReason({
    ...base,
    prompt: "Bilangan mana yang nilainya lebih besar?",
    reason: "Karena menurut saya pilihan ini benar sekali.",
  });
  assert.equal(result.answer_result, "partial");
  // No rubric available: adequacy unverified (honest unknown), not fabricated weak.
  assert.equal(result.reasoning_quality, "unknown");
});


test("guided expected answer preserves fraction tokens", () => {
  assert.equal(evaluateGuidedExpectedAnswer("1/4", "1/4"), "correct");
  assert.equal(evaluateGuidedExpectedAnswer("1/2", "1/4"), "incorrect");
});
test("guided expected answer validates multi-part place value without splitting digits", () => {
  assert.equal(evaluateGuidedExpectedAnswer("ratusan dan 600", "ratusan; 600"), "correct");
  assert.equal(evaluateGuidedExpectedAnswer("ratusan", "ratusan; 600"), "partial");
});


test("curated non-fraction reasoning rubric accepts complete concept evidence", () => {
  const result = evaluateChoiceReason({
    ...base,
    prompt: "Pada bilangan 4.271, angka 2 bernilai ...",
    reason: "Karena angka 2 berada di tempat ratusan, nilainya 200.",
    reasonRubric: [["ratusan", "tempat ratusan", "nilai tempat"]],
  });
  assert.equal(result.answer_result, "correct");
  assert.equal(result.reasoning_quality, "adequate");
});

test("curated non-fraction reasoning rubric keeps incomplete reason partial", () => {
  const result = evaluateChoiceReason({
    ...base,
    prompt: "Pada bilangan 4.271, angka 2 bernilai ...",
    reason: "Karena angka 2.",
    reasonRubric: [["ratusan", "tempat ratusan", "nilai tempat"]],
  });
  assert.equal(result.answer_result, "partial");
});

test("wrong choice remains incorrect even when a reason rubric is configured", () => {
  const result = evaluateChoiceReason({
    ...base,
    selectedOption: "A",
    correctOption: "C",
    prompt: "Apa kegiatan terakhir dalam cerita?",
    reason: "Karena itu yang saya pilih.",
    reasonRubric: [["sore hari", "terakhir"]],
  });
  assert.equal(result.answer_result, "incorrect");
});


test("text evidence requirement downgrades correct to partial when evidence is missing", () => {
  assert.equal(applyTextEvidenceRequirement("correct", true, false), "partial");
  assert.equal(applyTextEvidenceRequirement("correct", true, true), "correct");
});

test("text evidence requirement never softens an incorrect answer", () => {
  assert.equal(applyTextEvidenceRequirement("incorrect", true, false), "incorrect");
  assert.equal(applyTextEvidenceRequirement("incorrect", true, true), "incorrect");
});


test("guided expected answer: one generic overlapping word does not soften a wrong event", () => {
  assert.equal(evaluateGuidedExpectedAnswer("Kue siap disajikan", "Kue dipanggang oleh orang dewasa"), "incorrect");
  assert.equal(evaluateGuidedExpectedAnswer("Kue dipanggang oleh orang", "Kue dipanggang oleh orang dewasa"), "partial");
});


test("main idea open response: a single paragraph detail is incorrect, not partial", () => {
  const r = evaluateMainIdeaOpenResponse("Rina menyapu kamar setiap pagi.");
  assert.equal(r?.answer_result, "incorrect");
  assert.equal(r?.misconception_tag, "detail_as_main_idea");
  assert.notEqual(r?.evidence_quality, "adequate");
});

test("main idea open response: a character trait guess is incorrect, not partial", () => {
  const r = evaluateMainIdeaOpenResponse("Siti rajin.");
  assert.equal(r?.answer_result, "incorrect");
  assert.equal(r?.misconception_tag, "trait_guess_instead_of_main_idea");
  assert.notEqual(r?.evidence_quality, "adequate");
});

test("main idea open response: a whole-paragraph idea is not flagged as a detail", () => {
  const r = evaluateMainIdeaOpenResponse("Ide pokoknya adalah kebiasaan Rina merapikan kamar.");
  assert.notEqual(r?.answer_result, "incorrect");
  assert.notEqual(r?.misconception_tag, "detail_as_main_idea");
  // LQ-02: correct main idea is recognized; adequacy depends on basis.
  assert.equal(r?.answer_result, "correct");
});


test("sequence retry feedback follows the active question after dough is poured", () => {
  const message = buildSequenceRetryFeedback("Dalam cerita Nisa, kegiatan apa yang tertulis setelah adonan dituangkan ke cetakan?");
  assert.match(message, /setelah adonan dituangkan ke cetakan/);
  assert.doesNotMatch(message, /^Belum tepat\./);
  assert.doesNotMatch(message, /Pertanyaan menanyakan kegiatan paling akhir/);
});
test("sequence retry feedback asks for the final event only when the prompt asks for it and leaves prefixing to the API", () => {
  const message = buildSequenceRetryFeedback("Apa kegiatan terakhir dalam cerita Nisa?");
  assert.match(message, /kegiatan paling akhir/);
  assert.doesNotMatch(message, /^Belum tepat\./);
});

test("sequence retry feedback generic after-event branch leaves prefixing to the API", () => {
  const message = buildSequenceRetryFeedback("Apa yang terjadi setelah Nisa mencampur bahan?");
  assert.match(message, /peristiwa setelah kejadian yang disebutkan/);
  assert.doesNotMatch(message, /^Belum tepat\./);
});

test("sequence retry feedback default branch leaves prefixing to the API", () => {
  const message = buildSequenceRetryFeedback("Jelaskan urutan peristiwa dalam cerita.");
  assert.match(message, /urutan peristiwa dan penanda waktu/);
  assert.doesNotMatch(message, /^Belum tepat\./);
});

test("partial feedback is specific to main-idea detail misconception", () => {
  const message = buildPartialFeedback({ competencyId: "bi_sd4_main_idea", misconceptionTag: "detail_as_main_idea" });
  assert.match(message, /satu informasi dari paragraf/);
  assert.doesNotMatch(message, /bukti yang diminta belum lengkap/);
});
test("partial feedback asks for textual support when evidence is missing", () => {
  const message = buildPartialFeedback({ competencyId: "bi_sd4_main_idea", evidenceRequired: true, evidenceProvided: false });
  assert.match(message, /satu kalimat pada teks/);
});
test("partial feedback explains inverted fraction notation and acknowledges the correct concept", () => {
  const message = buildPartialFeedback({ competencyId: "math_sd4_fractions_meaning_compare", misconceptionTag: "fraction_numerator_denominator_inverted" });
  assert.match(message, /satu bagian berasal dari empat bagian sama besar/);
  assert.match(message, /angka 1 menunjukkan satu bagian/);
});

test("partial feedback distinguishes wrong part count", () => {
  const message = buildPartialFeedback({ competencyId: "math_sd4_fractions_meaning_compare", misconceptionTag: "fraction_wrong_part_count" });
  assert.match(message, /empat bagian sama besar, bukan dua/);
});

test("partial feedback for fractions targets the concept, not generic evidence", () => {
  const message = buildPartialFeedback({
    competencyId: "math_sd4_fractions_meaning_compare",
    activityPrompt: "Satu kue dipotong menjadi 4 bagian sama besar. Satu potong kue disebut ...",
  });
  assert.match(message, /bagian sama besar/);
});
test("partial feedback fallback remains a single focused question", () => {
  const message = buildPartialFeedback({ competencyId: "unknown" });
  assert.equal((message.match(/\?/g) || []).length, 1);
});


test("sequence retry reply composes exactly one prefix for every helper branch", () => {
  const cases = [
    {
      prompt: "Dalam cerita Nisa, kegiatan apa yang tertulis setelah adonan dituangkan ke cetakan?",
      expected: /setelah adonan dituangkan ke cetakan/,
    },
    {
      prompt: "Apa kegiatan terakhir dalam cerita Nisa?",
      expected: /kegiatan paling akhir/,
    },
    {
      prompt: "Apa yang terjadi setelah Nisa mencampur bahan?",
      expected: /peristiwa setelah kejadian yang disebutkan/,
    },
    {
      prompt: "Jelaskan urutan peristiwa dalam cerita.",
      expected: /urutan peristiwa dan penanda waktu/,
    },
  ];
  for (const item of cases) {
    const reply = buildSequenceRetryReply(item.prompt);
    assert.match(reply, /^Belum tepat\. /);
    assert.equal((reply.match(/Belum tepat\./g) || []).length, 1);
    assert.match(reply, item.expected);
  }
});


test("fraction: wrong 4/1 option with verbal one-of-four reasoning gets inversion feedback", () => {
  const prompt = "Satu kue dipotong menjadi 4 bagian sama besar. Satu potong kue disebut ... A 1/2 B 1/4 C 4/1";
  const result = evaluateChoiceReason({
    ...base, prompt, selectedOption: "C", correctOption: "B",
    reason: "Karena satu kue dibagi 4 bagian sama besar jadi itu satu bagian dari empat bagian.",
  });
  assert.equal(result.answer_result, "incorrect");
  assert.equal(result.reasoning_quality, "adequate");
  assert.equal(result.misconception_tag, "fraction_numerator_denominator_inverted");
  assert.match(buildPartialFeedback({ misconceptionTag: result.misconception_tag }), /urutan penulisannya/);
});

test("fraction: two-part wording without the word bagian gets wrong-part-count feedback", () => {
  const result = evaluateChoiceReason({
    ...base,
    prompt: "Satu kue dipotong menjadi 4 bagian sama besar. Satu potong kue disebut ... A 1/2 B 1/4 C 4/1",
    selectedOption: "A", correctOption: "B",
    reason: "Karena kue dipotong menjadi dua.",
  });
  assert.equal(result.answer_result, "incorrect");
  assert.equal(result.misconception_tag, "fraction_wrong_part_count");
  assert.match(buildPartialFeedback({ misconceptionTag: result.misconception_tag }), /bukan dua/);
});

test("fraction: reversed numerator and denominator labels remain partial with explicit feedback", () => {
  const result = evaluateChoiceReason({
    ...base,
    prompt: "Satu kue dipotong menjadi 4 bagian sama besar. Satu potong kue disebut ... A 1/2 B 1/4 C 4/1",
    selectedOption: "B", correctOption: "B",
    reason: "Karena 4 pembilang dan 1 penyebut.",
  });
  assert.equal(result.answer_result, "partial");
  assert.equal(result.misconception_tag, "fraction_numerator_denominator_inverted");
  assert.match(buildPartialFeedback({ misconceptionTag: result.misconception_tag }), /urutan penulisannya/);
});


import { isCompetencyPrompt } from "../src/evaluation.ts";

test("activity-grounded feedback does not apply place-value hints to an unrelated rack question", () => {
  const prompt = "Berdasarkan tabel dan grafik jumlah buku pada setiap rak, rak mana yang memiliki buku terbanyak? Sebutkan jumlahnya sebagai bukti.";
  assert.equal(isCompetencyPrompt("math_sd4_place_value_10000", prompt), false);
  assert.doesNotMatch(
    buildPartialFeedback({ competencyId: "math_sd4_place_value_10000", activityPrompt: prompt }),
    /nilai digit|tempat ribuan|tempat ratusan|tempat puluhan|tempat satuan/i,
  );
});

test("activity-grounded feedback keeps place-value hints for an actual place-value question", () => {
  const prompt = "Pada bilangan 4.271, angka 2 bernilai ...";
  assert.equal(isCompetencyPrompt("math_sd4_place_value_10000", prompt), true);
  assert.match(
    buildPartialFeedback({ competencyId: "math_sd4_place_value_10000", activityPrompt: prompt }),
    /posisi digit/i,
  );
});


import { isRackComparisonPrompt } from "../src/evaluation.ts";

test("rack comparison feedback is grounded in the table and chart without revealing the answer", () => {
  const prompt = "Berdasarkan tabel dan grafik jumlah buku pada setiap rak, rak mana yang memiliki buku terbanyak? Sebutkan jumlahnya sebagai bukti.";
  assert.equal(isRackComparisonPrompt(prompt), true);
  const feedback = buildPartialFeedback({ competencyId: "math_sd4_place_value_10000", activityPrompt: prompt });
  assert.match(feedback, /bandingkan jumlah buku/i);
  assert.match(feedback, /grafik/i);
  assert.match(feedback, /tabel/i);
  assert.doesNotMatch(feedback, /Rak C|1\.332/i);
});

test("rack comparison feedback does not match unrelated place-value activities", () => {
  assert.equal(isRackComparisonPrompt("Pada bilangan 4.271, angka 2 bernilai ..."), false);
  assert.equal(isRackComparisonPrompt("Baca paragraf berikut dan tentukan ide pokoknya."), false);
});


test("completed Learn response does not ask another question", () => {
  const reply = buildLearnCompletionReply();
  assert.match(reply, /Tahap Belajar .* selesai/i);
  assert.match(reply, /Lihat ringkasan belajar/i);
  assert.doesNotMatch(reply, /\?/);
});

test("final Learn completion guard overrides a later model question only when complete", () => {
  const modelReply = "Benar. Menurutmu, apa nilai angka 7 berikutnya?";
  const completedReply = enforceLearnCompletionReply(modelReply, true);
  assert.match(completedReply, /Tahap Belajar .* selesai/i);
  assert.match(completedReply, /Lihat ringkasan belajar/i);
  assert.doesNotMatch(completedReply, /\?/);
  assert.equal(enforceLearnCompletionReply(modelReply, false), modelReply);
});


test("repeated partial feedback escalates instead of repeating the same fraction follow-up", async () => {
  const { buildRetryEscalationFeedback } = await import("../src/evaluation.ts");
  const input = {
    competencyId: "math_sd4_fractions_meaning_compare",
    activityPrompt: "Jelaskan bagaimana banyaknya bagian sama besar memengaruhi ukuran setiap bagian.",
  };
  const firstEscalation = buildRetryEscalationFeedback(input, 1);
  const secondEscalation = buildRetryEscalationFeedback(input, 2);
  assert.notEqual(firstEscalation, secondEscalation);
  assert.match(firstEscalation, /2 bagian sama besar/);
  assert.match(secondEscalation, /jumlah potongan dan ukuran satu potong/);
});

test("repeated place-value feedback changes to a different scaffold", async () => {
  const { buildRetryEscalationFeedback } = await import("../src/evaluation.ts");
  const input = {
    competencyId: "math_sd4_place_value_10000",
    activityPrompt: "Tentukan nilai digit pada posisi ratusan.",
  };
  assert.notEqual(
    buildRetryEscalationFeedback(input, 1),
    buildRetryEscalationFeedback(input, 2),
  );
});


test("fraction comparison uses the curated competency even when runtime prompt text is generic", () => {
  const result = evaluateChoiceReason({
    selectedOption: "A",
    correctOption: "A",
    requiresReason: true,
    subject: "math",
    competencyId: "math_sd4_fractions_meaning_compare",
    prompt: "Mana yang lebih besar?",
    reason: "Semakin banyak potongan, semakin kecil ukurannya.",
  });
  assert.equal(result.answer_result, "correct");
  assert.equal(result.reasoning_quality, "adequate");
});

test("retry count falls back to prior failed evidence when transition marker is absent", () => {
  const turns = [
    { role: "child", content: "Pilihan A." },
    { role: "kira", content: "Petunjuk awal." },
  ];
  assert.equal(countActivityRetryReplies(turns, 1), 1);
  assert.equal(countActivityRetryReplies(turns, 2), 2);
});

test("retry count ignores cross-activity evidence fallback when transition marker is present (B-02)", () => {
  const turns = [
    { role: "kira", content: "Aktivitas berikutnya sudah tampil di bawah." },
    { role: "child", content: "Pilihan A." },
    { role: "kira", content: "Petunjuk pertama." },
  ];
  // Transcript marker scopes to active activity; stale cross-activity evidence must not leak.
  assert.equal(countActivityRetryReplies(turns, 2), 1);
});

test("Bahasa Indonesia competency IDs are authoritative when prompt wording omits rubric keywords", () => {
  const mainIdea = buildRetryEscalationFeedback({
    competencyId: "bi_sd4_main_idea",
    activityPrompt: "Apa pesan utama yang disampaikan penulis?",
  }, 1);
  const sequence = buildRetryEscalationFeedback({
    competencyId: "bi_sd4_sequence_events",
    activityPrompt: "Apa yang terjadi setelah adonan dituangkan?",
  }, 1);
  assert.match(mainIdea, /baca semua kalimat/i);
  // B-01: sequence escalation remains prompt-aware (asks "setelah") rather than generic time-word hint.
  assert.match(sequence, /tepat setelah peristiwa|setelah peristiwa yang disebutkan/i);
});

test("Bahasa Indonesia retry escalation handles main-idea and sequence competencies", () => {
  const mainIdea = buildRetryEscalationFeedback({
    competencyId: "bi_sd4_main_idea",
    activityPrompt: "Apa gagasan utama paragraf ini?",
  }, 1);
  const sequence = buildRetryEscalationFeedback({
    competencyId: "bi_sd4_sequence_events",
    activityPrompt: "Apa yang terjadi setelah adonan dituangkan?",
  }, 1);
  assert.match(mainIdea, /baca semua kalimat/i);
  // B-01: prompt-aware sequence escalation (after-event) instead of generic fallback.
  assert.match(sequence, /tepat setelah peristiwa|setelah peristiwa yang disebutkan/i);
});
