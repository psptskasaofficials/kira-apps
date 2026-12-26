import test from "node:test";
import assert from "node:assert/strict";
import { scoreEvidence, levelForIndicator, aggregateMastery, buildSummaryAndNextStep } from "../src/learning.ts";

const comp = {
  competency_id: "math_sd4_fractions_meaning_compare",
  title: "Makna dan perbandingan pecahan sederhana",
  subcompetencies: [
    { subcompetency_id: "SC1", title: "Makna pecahan", indicators: [{ indicator_id: "I1", text: "..." }, { indicator_id: "I2", text: "..." }] }
  ]
};

function ev(overrides = {}) {
  return {
    answer_result: "correct",
    reasoning_quality: "adequate",
    evidence_quality: "adequate",
    misconception_tag: null,
    help_level: "none",
    confidence_signal: "high",
    is_transfer: 0,
    ...overrides,
  };
}

test("LQ-07: unknown/no_answer are not mastery-valid evidence (not fake zero)", () => {
  const unk = levelForIndicator([ev({ answer_result: "unknown", reasoning_quality: "unknown", evidence_quality: "unknown" })]);
  const noAns = levelForIndicator([ev({ answer_result: "no_answer", reasoning_quality: "none", evidence_quality: "none" })]);
  assert.equal(unk.level, "belum_cukup_bukti");
  assert.equal(unk.n, 0);
  assert.equal(noAns.level, "belum_cukup_bukti");
  assert.equal(noAns.n, 0);
});

test("LQ-07: diagnosis benar tunggal tanpa bukti lanjutan => low confidence, tidak cakap/mahir", () => {
  // single correct+adequate evidence (e.g. diagnosis only)
  const one = levelForIndicator([ev()]);
  assert.equal(one.n, 1);
  assert.equal(one.confidence, "low");
  assert.notEqual(one.level, "cakap");
  assert.notEqual(one.level, "mahir");
  // actual current behavior: becomes berkembang (mean 2.0, quality adequate) but still low confidence.
  assert.equal(one.level, "berkembang");
});

test("LQ-07: jawaban benar tanpa alasan/bukti memadai (quality weak/none) tidak cukup jadi bukti pemahaman", () => {
  const oneWeak = levelForIndicator([ev({ reasoning_quality: "weak", evidence_quality: "none" })]);
  assert.equal(oneWeak.level, "belum_cukup_bukti");
  assert.equal(oneWeak.confidence, "low");
  const score = scoreEvidence({ answer_result: "correct", reasoning_quality: "weak", evidence_quality: "none" });
  assert.equal(score.accuracy, 1);
  assert.equal(score.quality, 0);
  assert.equal(score.total, 1);
});

test("LQ-07: jawaban salah dengan miskonsepsi teridentifikasi tidak menaikkan mastery", () => {
  const wrong = levelForIndicator([ev({ answer_result: "incorrect", reasoning_quality: "weak", evidence_quality: "none", misconception_tag: "denominator_bigger_means_bigger" })]);
  assert.equal(wrong.level, "belum_cukup_bukti");
  // score uses evidence_quality when not "unknown" (even if "none"), so weak reasoning + none evidence => quality 0
  assert.equal(wrong.mean, 0);
});

test("LQ-07: jawaban benar dengan bantuan penuh tidak sama dengan mandiri (tidak bisa mahir)", () => {
  const helped = levelForIndicator([
    ev({ help_level: "full_explanation", is_transfer: 0 }),
    ev({ help_level: "full_explanation", is_transfer: 0 }),
    ev({ help_level: "full_explanation", is_transfer: 1 }),
  ]);
  // helped gets cakap at best (no lowHelp>=2) and low confidence due to highHelp>=2
  assert.equal(helped.level, "cakap");
  assert.equal(helped.confidence, "low");

  const independent = levelForIndicator([
    ev({ help_level: "none", is_transfer: 0 }),
    ev({ help_level: "hint_light", is_transfer: 0 }),
    ev({ help_level: "none", is_transfer: 1 }),
  ]);
  assert.equal(independent.level, "mahir");
  assert.equal(independent.confidence, "medium");
});

test("LQ-07: jawaban parsial tidak disetarakan dengan penguasaan penuh/cakap/mahir", () => {
  const partials = levelForIndicator([
    ev({ answer_result: "partial", reasoning_quality: "weak", evidence_quality: "weak" }),
    ev({ answer_result: "partial", reasoning_quality: "weak", evidence_quality: "weak" }),
    ev({ answer_result: "partial", reasoning_quality: "weak", evidence_quality: "weak", is_transfer: 1 }),
  ]);
  assert.notEqual(partials.level, "cakap");
  assert.notEqual(partials.level, "mahir");
  // bounded: can be berkembang, but not higher
  assert.equal(partials.level, "berkembang");
});

test("LQ-07: pengulangan evidence identik (aktivitas sama) dapat menginflasi count (risiko diketahui)", () => {
  // same-shaped evidence repeated (no activity_id dedupe in evidence record)
  const repeated = levelForIndicator([
    ev({ is_transfer: 0 }),
    ev({ is_transfer: 0 }),
    ev({ is_transfer: 0 }), // repeated same-quality correct evidence, no transfer
  ]);
  // proves inflation risk: n grows and mean stays high even without transfer/variety
  assert.equal(repeated.n, 3);
  assert.equal(repeated.mean, 2);
  // but cakap/mahir still blocked without transfer
  assert.notEqual(repeated.level, "cakap");
  assert.notEqual(repeated.level, "mahir");
});

test("LQ-07: penerapan/transfer dibutuhkan untuk cakap/mahir", () => {
  const noTransfer = levelForIndicator([
    ev({ is_transfer: 0 }),
    ev({ is_transfer: 0 }),
    ev({ is_transfer: 0 }),
  ]);
  assert.equal(noTransfer.level, "berkembang"); // blocked by hasTransfer gate

  const withTransfer = levelForIndicator([
    ev({ is_transfer: 0 }),
    ev({ is_transfer: 0 }),
    ev({ is_transfer: 1 }),
  ]);
  assert.equal(withTransfer.level, "mahir");
});

test("LQ-07: bukti saling bertentangan menurunkan cakap/mahir menjadi berkembang", () => {
  const contradiction = levelForIndicator([
    ev({ is_transfer: 1 }),
    ev({ is_transfer: 0 }),
    ev({ is_transfer: 1 }),
    ev({ answer_result: "incorrect", reasoning_quality: "none", evidence_quality: "none", is_transfer: 0 }),
  ]);
  assert.equal(contradiction.level, "berkembang");
  assert.equal(contradiction.confidence, "low");
});

test("LQ-07: evidence tidak cukup => Belum cukup bukti", () => {
  assert.equal(levelForIndicator([]).level, "belum_cukup_bukti");
  assert.equal(levelForIndicator([ev({ answer_result: "unknown", reasoning_quality: "unknown", evidence_quality: "unknown" })]).level, "belum_cukup_bukti");
});

test("LQ-07: aggregateMastery menggabungkan indikator via median dan mempropagasi confidence rendah", () => {
  const agg = aggregateMastery("child1", comp.competency_id, comp, {
    I1: [ev({ is_transfer: 0 }), ev({ is_transfer: 0 }), ev({ is_transfer: 1 })], // strong
    I2: [ev({ answer_result: "incorrect", reasoning_quality: "none", evidence_quality: "none" })], // weak
  });
  assert.equal(agg.competency_id, comp.competency_id);
  const sc1 = agg.subcompetencies[0];
  const i1 = sc1.indicators.find((i) => i.indicator_id === "I1");
  const i2 = sc1.indicators.find((i) => i.indicator_id === "I2");
  assert.equal(i1.level, "mahir");
  assert.equal(i2.level, "belum_cukup_bukti");
  // median of [mahir, belum_cukup_bukti] => sorted [0,4], lower-middle => belum_cukup_bukti (conservative)
  assert.equal(sc1.level, "belum_cukup_bukti");
  assert.equal(sc1.confidence, "low");
  assert.equal(agg.level, "belum_cukup_bukti");
});

test("LQ-07: buildSummaryAndNextStep konsisten dengan level agregasi (tidak mengarang level)", () => {
  const agg = aggregateMastery("child1", comp.competency_id, comp, {
    I1: [ev({ is_transfer: 0 }), ev({ is_transfer: 0 }), ev({ is_transfer: 1 })],
    I2: [ev({ is_transfer: 0 }), ev({ is_transfer: 0 }), ev({ is_transfer: 1 })],
  });
  const out = buildSummaryAndNextStep(comp, agg);
  assert.match(out.summary_text, /mahir/i);
  assert.ok(typeof out.next_step === "string" && out.next_step.length > 10);
  assert.doesNotMatch(out.summary_text, /unggul/i);
});
