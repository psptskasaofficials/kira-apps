import test from "node:test";
import assert from "node:assert/strict";
import { getStructuredInputIssue, resolveServerPracticeActivity, resolveServerLearnActivity } from "../src/evaluation.ts";

const fillBlankOptionActivity = {
  type: "fill_blank",
  prompt: "Mira mengambil kertas. ____ ia melipat kertas menjadi dua.",
  options: [
    { id: "A", label: "Kemudian" },
    { id: "B", label: "Tetapi" },
    { id: "C", label: "Karena" },
  ],
  correct_option: "A",
};

test("unknown-input: fill_blank options + text_answer without selected_option is invalid shape", () => {
  const issue = getStructuredInputIssue(fillBlankOptionActivity, {
    selected_option: null,
    selected_options: null,
    true_false_answers: null,
    matching_answer: null,
    text_answer: "lalu",
  });
  assert.equal(issue, "missing_option");
});

test("unknown-input: fill_blank options with selected_option is valid shape", () => {
  const issue = getStructuredInputIssue(fillBlankOptionActivity, {
    selected_option: "A",
    selected_options: null,
    true_false_answers: null,
    matching_answer: null,
    text_answer: "",
  });
  assert.equal(issue, null);
});

test("unknown-input: multiple choice reason missing selected_option is invalid", () => {
  const issue = getStructuredInputIssue({ type: "multiple_choice_reason", options: [{id:"A"},{id:"B"}], correct_option: "B" }, {
    selected_option: "",
    text_answer: "jawaban bebas",
  });
  assert.equal(issue, "missing_option");
});

test("unknown-input: multi_select requires selected_options", () => {
  const issue = getStructuredInputIssue({ type: "multi_select", options:[{id:"A"}], correct_options:["A","C"] }, {
    selected_options: [],
    text_answer: "A",
  });
  assert.equal(issue, "missing_multi_select");
});

test("unknown-input: true_false requires true_false_answers", () => {
  const issue = getStructuredInputIssue({ type: "true_false", correct_answers:{s1:true} }, {
    true_false_answers: null,
    text_answer: "true",
  });
  assert.equal(issue, "missing_true_false");
});

test("unknown-input: matching requires matching_answer", () => {
  const issue = getStructuredInputIssue({ type: "matching", correct_pairs:{a:"1"} }, {
    matching_answer: null,
    text_answer: "a-1",
  });
  assert.equal(issue, "missing_matching");
});

test("unknown-input: short_answer requires text_answer", () => {
  const issue = getStructuredInputIssue({ type: "short_answer", accepted_answers:["kemudian"] }, {
    text_answer: "",
  });
  assert.equal(issue, "missing_text_answer");
});

test("unknown-input: guided_prompt/free response has no structured input issue", () => {
  const issue = getStructuredInputIssue({ type: "guided_prompt", prompt:"Apa?" }, {
    text_answer: "jawab",
  });
  assert.equal(issue, null);
});

test("unknown-input: unknown does not advance practice (correct-count resolver)", () => {
  const practiceItems = [
    { id: "p1", indicator_id: "I1", activity: { type: "fill_blank", prompt: "q1" } },
    { id: "p2", indicator_id: "I2", activity: { type: "matching", prompt: "q2" } },
  ];
  const resolved = resolveServerPracticeActivity({
    practiceItems,
    evidence: [{ answer_result: "unknown" }, { answer_result: "incorrect" }, { answer_result: "partial" }],
  });
  assert.equal(resolved.activityId, "p1");
});

test("unknown-input: no_answer does not advance practice (correct-count resolver)", () => {
  const practiceItems = [
    { id: "p1", indicator_id: "I1", activity: { type: "fill_blank", prompt: "q1" } },
    { id: "p2", indicator_id: "I2", activity: { type: "matching", prompt: "q2" } },
  ];
  const resolved = resolveServerPracticeActivity({ practiceItems, evidence: [{ answer_result: "no_answer" }] });
  assert.equal(resolved.activityId, "p1");
});

test("unknown-input: correct advances practice", () => {
  const practiceItems = [
    { id: "p1", indicator_id: "I1", activity: { type: "fill_blank", prompt: "q1" } },
    { id: "p2", indicator_id: "I2", activity: { type: "matching", prompt: "q2" } },
  ];
  const resolved = resolveServerPracticeActivity({ practiceItems, evidence: [{ answer_result: "correct" }] });
  assert.equal(resolved.activityId, "p2");
});

test("unknown-input: incorrect stays on same practice item", () => {
  const practiceItems = [
    { id: "p1", indicator_id: "I1", activity: { type: "fill_blank", prompt: "q1" } },
    { id: "p2", indicator_id: "I2", activity: { type: "matching", prompt: "q2" } },
  ];
  const resolved = resolveServerPracticeActivity({ practiceItems, evidence: [{ answer_result: "incorrect" }] });
  assert.equal(resolved.activityId, "p1");
});

test("unknown-input: partial stays on same practice item", () => {
  const practiceItems = [
    { id: "p1", indicator_id: "I1", activity: { type: "fill_blank", prompt: "q1" } },
    { id: "p2", indicator_id: "I2", activity: { type: "matching", prompt: "q2" } },
  ];
  const resolved = resolveServerPracticeActivity({ practiceItems, evidence: [{ answer_result: "partial" }] });
  assert.equal(resolved.activityId, "p1");
});

test("unknown-input: unknown does not advance learn check", () => {
  const learnFlow = {
    steps: [
      { id: "learn_stimulus", type: "stimulus", text: "s" },
      { id: "learn_guided", type: "guided_question", prompt: "p", expected: "x", indicator_id: "I1" },
      { id: "learn_check", type: "check_understanding", indicator_id: "I1", activity: { type: "multiple_choice_reason", prompt: "q", options: [] } },
    ],
  };
  const resolved = resolveServerLearnActivity({ learnFlow, diagnosis: { activity: { activity_id: "diag" } }, evidence: [{ answer_result: "unknown" }], childTurnsCount: 1 });
  assert.equal(resolved.activityId, "learn_guided");
});

test("unknown-input: mix unknown + correct means only correct counts for progress", () => {
  const practiceItems = [
    { id: "p1", indicator_id: "I1", activity: { type: "fill_blank", prompt: "q1" } },
    { id: "p2", indicator_id: "I2", activity: { type: "matching", prompt: "q2" } },
    { id: "p3", indicator_id: "I2", activity: { type: "short_answer", prompt: "q3" } },
  ];
  const resolved = resolveServerPracticeActivity({
    practiceItems,
    evidence: [
      { answer_result: "unknown" },
      { answer_result: "correct" }, // p1 passed
      { answer_result: "unknown" },
      { answer_result: "partial" },
    ],
  });
  // only 1 correct => active should be p2
  assert.equal(resolved.activityId, "p2");
});
