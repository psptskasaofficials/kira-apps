import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSequenceRetryReply,
  buildRetryEscalationFeedback,
  countActivityRetryReplies,
  countTrailingFailedAttempts,
  resolveRetryEscalationDecision,
} from "../src/evaluation.ts";

function composeIncorrectReply({ baseReply, decision }) {
  return decision.escalated && decision.feedback ? decision.feedback : baseReply;
}

test("B-02: guided failure does not raise check retry counter (same indicator)", () => {
  const decision = resolveRetryEscalationDecision({
    competencyId: "bi_sd4_sequence_events",
    activityPrompt: "Apa kegiatan paling akhir dalam cerita Nisa?",
    recentTurns: [
      { role: "kira", content: "Benar, jawabanmu sudah tepat. Aktivitas berikutnya sudah tampil di bawah." },
      { role: "child", content: "Pilihan saya: B. Alasan: karena setelah adonan dituangkan" },
    ],
    evidence: [
      { indicator_id: "I1", answer_result: "incorrect" }, // guided wrong
      { indicator_id: "I1", answer_result: "correct" },   // guided correct -> transition
    ],
    activeIndicatorId: "I1",
    activeActivityId: "learn_check",
    checkActivityId: "learn_check",
  });
  assert.equal(decision.transcriptRetryCount, 0);
  assert.equal(decision.priorFailedCheckAttempts, 0);
  assert.equal(decision.retryAttempt, 0);
  assert.equal(decision.escalated, false);
});

test("B-01: RISK1-04 after guided I1 failure stays prompt-aware (combined decision)", () => {
  const prompt = "Apa kegiatan paling akhir dalam cerita Nisa?";
  const baseReply = buildSequenceRetryReply(prompt);
  const decision = resolveRetryEscalationDecision({
    competencyId: "bi_sd4_sequence_events",
    activityPrompt: prompt,
    recentTurns: [
      { role: "kira", content: "Benar, jawabanmu sudah tepat. Aktivitas berikutnya sudah tampil di bawah." },
      { role: "child", content: "Pilihan saya: B. Menuang adonan ke cetakan. Alasan: karena setelah adonan dituangkan" },
    ],
    evidence: [
      { indicator_id: "I1", answer_result: "incorrect" }, // guided wrong
      { indicator_id: "I1", answer_result: "correct" },   // guided correct
    ],
    activeIndicatorId: "I1",
    activeActivityId: "learn_check",
    checkActivityId: "learn_check",
  });
  const finalReply = composeIncorrectReply({ baseReply, decision });
  assert.equal(decision.escalated, false);
  assert.match(finalReply, /kegiatan paling akhir/i);
  assert.match(finalReply, /bukan kegiatan.*tengah|bukan kegiatan berikutnya/i);
  assert.match(finalReply, /penanda waktu|terakhir|sore hari/i);
  assert.doesNotMatch(finalReply, /Cari kata yang menunjukkan waktu dalam cerita\. Susun peristiwa sesuai urutan kata-kata itu/i);
  assert.doesNotMatch(finalReply, /menuang adonan ke cetakan/i); // no answer leak
});

test("B-01: RISK1-01 first guided wrong attempt keeps prompt-aware feedback", () => {
  const prompt = "Dalam cerita Nisa, kegiatan apa yang tertulis setelah adonan dituangkan ke cetakan?";
  const baseReply = buildSequenceRetryReply(prompt);
  const decision = resolveRetryEscalationDecision({
    competencyId: "bi_sd4_sequence_events",
    activityPrompt: prompt,
    recentTurns: [
      { role: "kira", content: "Pertanyaan: Dalam cerita Nisa, kegiatan apa yang tertulis setelah adonan dituangkan ke cetakan?" },
      { role: "child", content: "menunggu kue matang" },
    ],
    evidence: [],
    activeIndicatorId: "I1",
    activeActivityId: "learn_guided",
    checkActivityId: "learn_check",
  });
  const finalReply = composeIncorrectReply({ baseReply, decision });
  assert.equal(decision.retryAttempt, 0);
  assert.equal(decision.escalated, false);
  assert.match(finalReply, /^Belum tepat\./);
  assert.match(finalReply, /setelah adonan dituangkan ke cetakan/i);
  assert.doesNotMatch(finalReply, /menunggu kue matang|kue dipanggang/i);
});

test("B-02: repeated check wrong on same activity escalates gradually (activity-scoped)", () => {
  const prompt = "Apa kegiatan paling akhir dalam cerita Nisa?";
  const baseReply = buildSequenceRetryReply(prompt);
  const decision = resolveRetryEscalationDecision({
    competencyId: "bi_sd4_sequence_events",
    activityPrompt: prompt,
    recentTurns: [
      { role: "kira", content: "Benar, jawabanmu sudah tepat. Aktivitas berikutnya sudah tampil di bawah." },
      { role: "child", content: "B" },
      { role: "kira", content: baseReply }, // first retry reply (already saved)
      { role: "child", content: "A" },
    ],
    evidence: [
      { indicator_id: "I1", answer_result: "incorrect" }, // guided wrong
      { indicator_id: "I1", answer_result: "correct" },   // guided correct
      { indicator_id: "I1", answer_result: "incorrect" }, // check wrong #1
    ],
    activeIndicatorId: "I1",
    activeActivityId: "learn_check",
    checkActivityId: "learn_check",
  });
  const finalReply = composeIncorrectReply({ baseReply, decision });
  assert.equal(decision.priorFailedCheckAttempts, 1);
  assert.equal(decision.transcriptRetryCount, 1);
  assert.equal(decision.retryAttempt, 1);
  assert.equal(decision.escalated, true);
  assert.match(finalReply, /paling akhir/i);
  assert.match(finalReply, /bedakan kegiatan terakhir|bukan kegiatan.*tengah|bukan kegiatan yang muncul setelah|terakhir dari kegiatan/i);
  assert.doesNotMatch(finalReply, /menuang adonan ke cetakan|kue siap disajikan/i);
});

test("B-02: new activity with same indicator starts fresh when transition marker exists", () => {
  const decision = resolveRetryEscalationDecision({
    competencyId: "bi_sd4_sequence_events",
    activityPrompt: "Apa kegiatan paling akhir dalam cerita Nisa?",
    recentTurns: [
      { role: "kira", content: "Belum tepat. Pertanyaan menanyakan kegiatan setelah adonan dituangkan ke cetakan..." },
      { role: "child", content: "jawaban benar" },
      { role: "kira", content: "Tepat. Urutan peristiwa ... Aktivitas berikutnya sudah tampil di bawah." },
      { role: "child", content: "jawaban salah di aktivitas baru" },
    ],
    evidence: [
      { indicator_id: "I1", answer_result: "incorrect" },
      { indicator_id: "I1", answer_result: "correct" },
      // no check failure saved yet for this new attempt
    ],
    activeIndicatorId: "I1",
    activeActivityId: "learn_check",
    checkActivityId: "learn_check",
  });
  assert.equal(decision.transcriptRetryCount, 0);
  assert.equal(decision.retryAttempt, 0);
  assert.equal(decision.escalated, false);
});

test("B-01: sequence escalation feedback is prompt-aware and does not leak answers", () => {
  const last = buildRetryEscalationFeedback({ competencyId: "bi_sd4_sequence_events", activityPrompt: "Apa kegiatan paling akhir dalam cerita Nisa?" }, 1);
  const last2 = buildRetryEscalationFeedback({ competencyId: "bi_sd4_sequence_events", activityPrompt: "Apa kegiatan paling akhir dalam cerita Nisa?" }, 2);
  const after = buildRetryEscalationFeedback({ competencyId: "bi_sd4_sequence_events", activityPrompt: "Apa yang tertulis setelah adonan dituangkan ke cetakan?" }, 1);
  assert.match(last, /paling akhir/i);
  assert.match(last, /bedakan kegiatan terakhir|bukan kegiatan/i);
  assert.match(last2, /paling akhir/i);
  assert.match(after, /setelah peristiwa yang disebutkan|tepat setelah/i);
  assert.doesNotMatch(last, /kue siap disajikan|menuang adonan/i);
  assert.doesNotMatch(after, /kue dipanggang|menunggu kue matang/i);
});

test("B-02: trailing failed-attempt counter resets after correct (activity-scoped fallback)", () => {
  const evidence = [
    { indicator_id: "I1", answer_result: "incorrect" }, // guided wrong
    { indicator_id: "I1", answer_result: "correct" },   // guided correct
    { indicator_id: "I1", answer_result: "incorrect" }, // check wrong
    { indicator_id: "I1", answer_result: "incorrect" }, // check wrong
  ];
  assert.equal(countTrailingFailedAttempts(evidence, "I1"), 2);
  assert.equal(countTrailingFailedAttempts([{ indicator_id: "I1", answer_result: "incorrect" }, { indicator_id: "I1", answer_result: "correct" }], "I1"), 0);
});

test("Normal: no transition marker fallback uses prior count only when no marker present", () => {
  // transcript lost marker but we have same-activity trailing failures
  const attempt = countActivityRetryReplies([
    { role: "kira", content: "Belum tepat. Coba lagi." },
    { role: "child", content: "x" },
  ], 2);
  assert.equal(attempt, 2);
});

