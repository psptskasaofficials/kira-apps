import test from "node:test";
import assert from "node:assert/strict";
import { resolveResponseActivityControl } from "../src/evaluation.ts";

test("P0: missing activity_id + incorrect answer keeps retry on server-resolved active activity", () => {
  const out = resolveResponseActivityControl({
    clientActivityId: "",
    resolvedActiveActivityId: "learn_check",
    nextActivityId: "learn_check",
    answerResult: "incorrect",
  });
  assert.equal(out.isMissingClientActivityId, true);
  assert.equal(out.isStaleClientActivityId, false);
  assert.equal(out.activityChanged, false);
  assert.equal(out.sameActivityNeedsRetry, true);
});

test("P0: missing activity_id + partial answer keeps retry on server-resolved active activity", () => {
  const out = resolveResponseActivityControl({
    clientActivityId: undefined,
    resolvedActiveActivityId: "learn_check",
    nextActivityId: "learn_check",
    answerResult: "partial",
  });
  assert.equal(out.activityChanged, false);
  assert.equal(out.sameActivityNeedsRetry, true);
});

test("P0: stale activity_id on retry does not cause false transition", () => {
  const out = resolveResponseActivityControl({
    clientActivityId: "learn_guided",
    resolvedActiveActivityId: "learn_check",
    nextActivityId: "learn_check",
    answerResult: "incorrect",
  });
  assert.equal(out.isStaleClientActivityId, true);
  assert.equal(out.activityChanged, false);
  assert.equal(out.sameActivityNeedsRetry, true);
});

test("P0: stale activity_id on transition is evaluated against server-resolved activity", () => {
  const out = resolveResponseActivityControl({
    clientActivityId: "old_activity",
    resolvedActiveActivityId: "practice_1",
    nextActivityId: "practice_2",
    answerResult: "correct",
  });
  assert.equal(out.isStaleClientActivityId, true);
  assert.equal(out.activityChanged, true);
  assert.equal(out.sameActivityNeedsRetry, false);
});

test("P0: valid activity_id keeps normal same-activity retry behavior", () => {
  const out = resolveResponseActivityControl({
    clientActivityId: "practice_1",
    resolvedActiveActivityId: "practice_1",
    nextActivityId: "practice_1",
    answerResult: "incorrect",
  });
  assert.equal(out.isStaleClientActivityId, false);
  assert.equal(out.activityChanged, false);
  assert.equal(out.sameActivityNeedsRetry, true);
});

test("P0: guided-to-check transition is a real transition when answer is correct", () => {
  const out = resolveResponseActivityControl({
    clientActivityId: "learn_guided",
    resolvedActiveActivityId: "learn_guided",
    nextActivityId: "learn_check",
    answerResult: "correct",
  });
  assert.equal(out.activityChanged, true);
  assert.equal(out.sameActivityNeedsRetry, false);
});

test("P0: normal activity flow advances when server-resolved activity changes", () => {
  const out = resolveResponseActivityControl({
    clientActivityId: "practice_1",
    resolvedActiveActivityId: "practice_1",
    nextActivityId: "practice_2",
    answerResult: "correct",
  });
  assert.equal(out.activityChanged, true);
  assert.equal(out.sameActivityNeedsRetry, false);
});

test("P0: no false transition acknowledgement when client id is missing but server stays on same activity", () => {
  const out = resolveResponseActivityControl({
    clientActivityId: null,
    resolvedActiveActivityId: "learn_guided",
    nextActivityId: "learn_guided",
    answerResult: "partial",
  });
  assert.equal(out.activityChanged, false);
  assert.equal(out.sameActivityNeedsRetry, true);
});
