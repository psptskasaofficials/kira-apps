import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveServerLearnActivity,
  resolveServerPracticeActivity,
  validateClientActivityId,
  resolveResponseActivityControl,
} from "../src/evaluation.ts";

const learnFlow = {
  steps: [
    { id: "learn_stimulus", type: "stimulus", text: "Cerita..." },
    { id: "learn_guided", type: "guided_question", prompt: "Apa setelah adonan dituangkan?", expected: "dipanggang", indicator_id: "I1" },
    { id: "learn_check", type: "check_understanding", indicator_id: "I1", activity: { type: "multiple_choice_reason", prompt: "Apa kegiatan paling akhir?", options: [] } },
  ],
};
const diagnosis = { activity: { activity_id: "diag", type: "multiple_choice_reason", prompt: "diag" } };
const practiceItems = [
  { id: "p1", indicator_id: "I1", activity: { type: "multiple_choice_reason", prompt: "q1" } },
  { id: "p2", indicator_id: "I1", activity: { type: "short_answer", prompt: "q2" } },
  { id: "p3", indicator_id: "I2", activity: { type: "matching", prompt: "q3" } },
];

test("P0-R01: learn first turn resolves to guided (client cannot skip to check)", () => {
  const resolved = resolveServerLearnActivity({ learnFlow, diagnosis, evidence: [], childTurnsCount: 0 });
  assert.equal(resolved.activityId, "learn_guided");
  assert.equal(resolved.kind, "guided");
  const v = validateClientActivityId({ clientActivityId: "learn_check", serverActivityId: resolved.activityId, allowMissing: false });
  assert.equal(v.ok, false);
  assert.equal(v.reason, "mismatch");
});

test("P0-R02: learn later turn with missing id - server anchor is recoverable but missing client id is rejected by strict policy", () => {
  const resolved = resolveServerLearnActivity({ learnFlow, diagnosis, evidence: [{ answer_result: "correct" }], childTurnsCount: 1 });
  assert.equal(resolved.activityId, "learn_check");
  const v = validateClientActivityId({ clientActivityId: "", serverActivityId: resolved.activityId, allowMissing: false });
  assert.equal(v.ok, false);
  assert.equal(v.reason, "missing");
});

test("P0-R03: learn later turn with empty id does not evaluate without anchor match", () => {
  const resolved = resolveServerLearnActivity({ learnFlow, diagnosis, evidence: [{ answer_result: "correct" }], childTurnsCount: 2 });
  assert.equal(resolved.activityId, "learn_check");
  const v = validateClientActivityId({ clientActivityId: "   ", serverActivityId: resolved.activityId, allowMissing: false });
  assert.equal(v.ok, false);
  assert.equal(v.reason, "missing");
});

test("P0-R04: learn stale guided id after check active is rejected", () => {
  const resolved = resolveServerLearnActivity({ learnFlow, diagnosis, evidence: [{ answer_result: "correct" }], childTurnsCount: 1 });
  assert.equal(resolved.activityId, "learn_check");
  const v = validateClientActivityId({ clientActivityId: "learn_guided", serverActivityId: resolved.activityId, allowMissing: false });
  assert.equal(v.ok, false);
  assert.equal(v.reason, "mismatch");
});

test("P0-R05: practice missing id rejected", () => {
  const resolved = resolveServerPracticeActivity({ practiceItems, evidence: [] });
  assert.equal(resolved.activityId, "p1");
  const v = validateClientActivityId({ clientActivityId: undefined, serverActivityId: resolved.activityId, allowMissing: false });
  assert.equal(v.ok, false);
  assert.equal(v.reason, "missing");
});

test("P0-R06: practice unknown id rejected", () => {
  const resolved = resolveServerPracticeActivity({ practiceItems, evidence: [] });
  assert.equal(resolved.activityId, "p1");
  const v = validateClientActivityId({ clientActivityId: "p999", serverActivityId: resolved.activityId, allowMissing: false });
  assert.equal(v.ok, false);
  assert.equal(v.reason, "mismatch");
});

test("P0-R07: practice stale-but-valid future/past item rejected when not active", () => {
  const resolved = resolveServerPracticeActivity({ practiceItems, evidence: [] });
  assert.equal(resolved.activityId, "p1");
  const v = validateClientActivityId({ clientActivityId: "p2", serverActivityId: resolved.activityId, allowMissing: false });
  assert.equal(v.ok, false);
  assert.equal(v.reason, "mismatch");
});

test("P0-R08: client sending future activity is rejected", () => {
  const resolved = resolveServerPracticeActivity({ practiceItems, evidence: [{ answer_result: "correct" }] });
  assert.equal(resolved.activityId, "p2");
  const vFuture = validateClientActivityId({ clientActivityId: "p3", serverActivityId: resolved.activityId, allowMissing: false });
  const vPast = validateClientActivityId({ clientActivityId: "p1", serverActivityId: resolved.activityId, allowMissing: false });
  assert.equal(vFuture.ok, false);
  assert.equal(vPast.ok, false);
});

test("P0-R09: server resolver null + client id non-empty => no fallback, no transition/retry", () => {
  const resolved = resolveServerPracticeActivity({ practiceItems: [], evidence: [] });
  assert.equal(resolved.activityId, null);
  const v = validateClientActivityId({ clientActivityId: "p1", serverActivityId: resolved.activityId, allowMissing: false });
  assert.equal(v.ok, false);
  assert.equal(v.reason, "no_server_anchor");
  const control = resolveResponseActivityControl({
    clientActivityId: "p1",
    resolvedActiveActivityId: null,
    nextActivityId: "p1",
    answerResult: "incorrect",
  });
  // No fallback to client: with no server anchor, control must not claim same-activity retry.
  assert.equal(control.sameActivityNeedsRetry, false);
  assert.equal(control.activityChanged, false);
});

test("P0-R10: normal guided->check transition resolves to check after guided passed", () => {
  const guided = resolveServerLearnActivity({ learnFlow, diagnosis, evidence: [], childTurnsCount: 0 });
  assert.equal(guided.activityId, "learn_guided");
  const check = resolveServerLearnActivity({ learnFlow, diagnosis, evidence: [{ answer_result: "correct" }], childTurnsCount: 1 });
  assert.equal(check.activityId, "learn_check");
  assert.equal(check.kind, "check");
});

test("P0-R11: normal practice item transition advances by correct evidence count", () => {
  const p1 = resolveServerPracticeActivity({ practiceItems, evidence: [] });
  const p2 = resolveServerPracticeActivity({ practiceItems, evidence: [{ answer_result: "correct" }] });
  const p3 = resolveServerPracticeActivity({ practiceItems, evidence: [{ answer_result: "correct" }, { answer_result: "correct" }] });
  assert.equal(p1.activityId, "p1");
  assert.equal(p2.activityId, "p2");
  assert.equal(p3.activityId, "p3");
});

test("P0-R12: retry on same activity keeps same server anchor (incorrect/partial evidence does not advance practice)", () => {
  const resolved = resolveServerPracticeActivity({ practiceItems, evidence: [{ answer_result: "incorrect" }, { answer_result: "partial" }] });
  assert.equal(resolved.activityId, "p1");
  const v = validateClientActivityId({ clientActivityId: "p1", serverActivityId: resolved.activityId, allowMissing: false });
  assert.equal(v.ok, true);
  const control = resolveResponseActivityControl({
    clientActivityId: "p1",
    resolvedActiveActivityId: resolved.activityId,
    nextActivityId: "p1",
    answerResult: "incorrect",
  });
  assert.equal(control.sameActivityNeedsRetry, true);
  assert.equal(control.activityChanged, false);
});

test("P0: learn wrong answer does not advance to check (no correct evidence)", () => {
  const resolved = resolveServerLearnActivity({ learnFlow, diagnosis, evidence: [{ answer_result: "incorrect" }], childTurnsCount: 1 });
  assert.equal(resolved.activityId, "learn_guided");
});

test("P0: control never falls back to raw client id when server anchor is null", () => {
  const control = resolveResponseActivityControl({
    clientActivityId: "stale",
    resolvedActiveActivityId: "",
    nextActivityId: "check",
    answerResult: "correct",
  });
  assert.equal(control.sameActivityNeedsRetry, false);
  assert.equal(control.activityChanged, false);
});
