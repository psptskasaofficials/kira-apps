import test from "node:test";
import assert from "node:assert/strict";
import { buildSequenceRetryFeedback, buildSequenceRetryReply, resolveResponseActivityControl } from "../src/evaluation.ts";

test("P1 RISK1-01: wrong answer after poured-dough event gets prompt-aware feedback without giving answer", () => {
  const prompt = "Dalam cerita Nisa, kegiatan apa yang tertulis setelah adonan dituangkan ke cetakan?";
  const reply = buildSequenceRetryReply(prompt);
  assert.match(reply, /^Belum tepat\./);
  assert.match(reply, /setelah adonan dituangkan ke cetakan/);
  assert.match(reply, /tepat sesudah|kalimat.*sesudah|peristiwa itu/i);
  assert.doesNotMatch(reply, /menunggu kue matang/i); // must not give the answer
  assert.doesNotMatch(reply, /memanggang|paling akhir/i);
});

test("P1 RISK1-04: wrong final-event answer distinguishes next event from last event", () => {
  const prompt = "Apa kegiatan paling akhir dalam cerita Nisa?";
  const reply = buildSequenceRetryReply(prompt);
  assert.match(reply, /^Belum tepat\./);
  assert.match(reply, /kegiatan paling akhir/i);
  assert.match(reply, /bukan kegiatan berikutnya|bukan kegiatan di tengah/i);
  assert.match(reply, /penanda waktu|terakhir|sore hari/i);
  assert.doesNotMatch(reply, /menuang adonan ke cetakan/i); // must not echo wrong answer as the answer
});

test("P1 sequence correct answer does not trigger retry routing", () => {
  const control = resolveResponseActivityControl({
    clientActivityId: "learn_check",
    resolvedActiveActivityId: "learn_check",
    nextActivityId: "learn_guided",
    answerResult: "correct",
  });
  assert.equal(control.sameActivityNeedsRetry, false);
  assert.equal(control.activityChanged, true);
});

test("P1 other sequence ordering error gets prompt-aware deterministic fallback", () => {
  const prompt = "Apa yang terjadi setelah Nisa mencampur bahan?";
  const feedback = buildSequenceRetryFeedback(prompt);
  const reply = buildSequenceRetryReply(prompt);
  assert.match(feedback, /peristiwa setelah kejadian yang disebutkan/i);
  assert.doesNotMatch(feedback, /^Belum tepat\./);
  assert.match(reply, /^Belum tepat\. Pertanyaan menanyakan peristiwa setelah kejadian yang disebutkan/);
});

test("P1 insufficient sequence context does not invent story details", () => {
  const feedback = buildSequenceRetryFeedback("");
  const reply = buildSequenceRetryReply("   ");
  assert.match(feedback, /urutan peristiwa dan penanda waktu/i);
  assert.doesNotMatch(feedback, /adonan|Nisa|cetakan|memanggang/i);
  assert.equal(reply, "Belum tepat. " + feedback);
});

test("P1 deterministic sequence feedback remains single-prefixed and stable (not generic overwrite shape)", () => {
  const prompt = "Apa kegiatan paling akhir dalam cerita Nisa?";
  const reply = buildSequenceRetryReply(prompt);
  // single prefix only
  assert.equal(reply.startsWith("Belum tepat. "), true);
  assert.equal(reply.replace(/^Belum tepat\. /, "").startsWith("Belum tepat."), false);
  // deterministic for same prompt
  assert.equal(buildSequenceRetryReply(prompt), reply);
});

test("P1 routing: wrong sequence answer on same active activity routes to deterministic retry (not transition)", () => {
  const control = resolveResponseActivityControl({
    clientActivityId: "seq_q2",
    resolvedActiveActivityId: "seq_q2",
    nextActivityId: "seq_q2",
    answerResult: "incorrect",
  });
  // routing should stay on same activity (retry path), not advance
  assert.equal(control.activityChanged, false);
  assert.equal(control.sameActivityNeedsRetry, true);
  // and deterministic feedback for that active prompt is prompt-aware
  const reply = buildSequenceRetryReply("Apa kegiatan paling akhir dalam cerita Nisa?");
  assert.match(reply, /bukan kegiatan berikutnya/i);
});

test("P1 routing: missing/stale client id does not bypass deterministic sequence retry on resolved activity", () => {
  const control = resolveResponseActivityControl({
    clientActivityId: "stale_id",
    resolvedActiveActivityId: "seq_q1",
    nextActivityId: "seq_q1",
    answerResult: "incorrect",
  });
  assert.equal(control.isStaleClientActivityId, true);
  assert.equal(control.sameActivityNeedsRetry, true);
  const reply = buildSequenceRetryReply("Dalam cerita Nisa, kegiatan apa yang tertulis setelah adonan dituangkan ke cetakan?");
  assert.match(reply, /setelah adonan dituangkan ke cetakan/);
});
