import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  resolveServerLearnActivity,
  resolveServerPracticeActivity,
  validateClientActivityId,
  evaluateChoiceReason,
  evaluateGuidedResponse,
  evaluateMainIdeaOpenResponse,
  evaluateMultipleSelect,
  evaluateTrueFalse,
  evaluateMatchingPairs,
  evaluateShortAnswer,
  getStructuredInputIssue,
  buildPartialFeedback,
  buildAnswerResultPrefix,
} from "../src/evaluation.ts";

const config = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../src/config/sd4_slice.json"), "utf8"));
const scopedIds = [
  "math_sd4_fractions_meaning_compare",
  "math_sd4_place_value_10000",
  "bi_sd4_main_idea",
  "bi_sd4_sequence_events",
];
const comps = scopedIds.map((id) => config.competencies.find((c) => c.competency_id === id));

function indicatorIds(comp) {
  return new Set((comp.subcompetencies || []).flatMap((s) => (s.indicators || []).map((i) => i.indicator_id)));
}

function collectAssessableActivities(comp) {
  const out = [];
  for (const s of comp.learn_flow?.steps || []) {
    if (s.type === "guided_question") out.push({ kind: "guided", id: s.id, indicator_id: s.indicator_id, obj: s });
    if (s.type === "check_understanding") out.push({ kind: "check", id: s.id, indicator_id: s.activity?.indicator_id || s.indicator_id, obj: s.activity || s });
  }
  for (const f of comp.diagnosis?.follow_up_prompts || []) {
    if (f.activity) out.push({ kind: "diagnosis_follow_up", id: f.id, indicator_id: f.activity?.indicator_id, obj: f.activity });
  }
  for (const p of comp.practice_items || []) {
    out.push({ kind: p.type === "transfer" ? "transfer" : "practice", id: p.id, indicator_id: p.indicator_id || p.activity?.indicator_id, obj: p.activity || p, item: p });
  }
  return out;
}

test("LQ-10E guard: all assessable SD4 activities have explicit indicator_id and valid indicator mapping", () => {
  let count = 0;
  for (const comp of comps) {
    const valid = indicatorIds(comp);
    for (const a of collectAssessableActivities(comp)) {
      count++;
      assert.ok(a.indicator_id, `${comp.competency_id}:${a.kind}:${a.id} missing indicator_id`);
      assert.ok(valid.has(a.indicator_id), `${comp.competency_id}:${a.kind}:${a.id} invalid indicator ${a.indicator_id}`);
    }
  }
  // 4 guided + 4 check + 2 diagnosis follow-ups + 24 practice/transfer = 34
  assert.equal(count, 34);
});

test("LQ-10E guard: no silent I1 fallback in guided resolvers", () => {
  const evalSrc = fs.readFileSync(path.resolve(import.meta.dirname, "../src/evaluation.ts"), "utf8");
  const learnSrc = fs.readFileSync(path.resolve(import.meta.dirname, "../src/learning.ts"), "utf8");
  assert.doesNotMatch(evalSrc, /indicator_id:\s*guided\.indicator_id\s*\|\|\s*"I1"/);
  assert.doesNotMatch(learnSrc, /indicator_id:\s*\(guided as any\)\.indicator_id\s*\|\|\s*"I1"/);
});

test("LQ-10E integration: resolver propagates indicator_id for guided/check/practice/transfer", () => {
  for (const comp of comps) {
    const guided = resolveServerLearnActivity({ learnFlow: comp.learn_flow, diagnosis: comp.diagnosis, evidence: [], childTurnsCount: 0 });
    const guidedStep = comp.learn_flow.steps.find((s) => s.type === "guided_question");
    assert.equal(guided.activity.indicator_id, guidedStep.indicator_id, `${comp.competency_id} guided`);

    const check = resolveServerLearnActivity({ learnFlow: comp.learn_flow, diagnosis: comp.diagnosis, evidence: [{ answer_result: "correct" }], childTurnsCount: 1 });
    const checkStep = comp.learn_flow.steps.find((s) => s.type === "check_understanding");
    assert.equal(check.kind, "check");
    assert.equal(check.activity.indicator_id, checkStep.activity.indicator_id, `${comp.competency_id} check`);

    const practice = resolveServerPracticeActivity({ practiceItems: comp.practice_items, evidence: [] });
    assert.equal(practice.activity.indicator_id, comp.practice_items[0].indicator_id || comp.practice_items[0].activity.indicator_id);

    // transfer is index 3 for all scoped comps
    const transfer = resolveServerPracticeActivity({ practiceItems: comp.practice_items, evidence: [{answer_result:"correct"},{answer_result:"correct"},{answer_result:"correct"}] });
    assert.equal(transfer.item.type, "transfer");
    assert.equal(transfer.activity.indicator_id, transfer.item.indicator_id);
  }
});

test("LQ-10E contract: correct+adequate reason yields correct/adequate evidence", () => {
  const r = evaluateChoiceReason({
    selectedOption: "A", correctOption: "A", reason: "karena satu dari empat bagian sama besar",
    requiresReason: true, reasonRubric: [], subject: "math", competencyId: "math_sd4_fractions_meaning_compare",
    prompt: "A 1/4 B 2/4 C 4/1",
  });
  assert.equal(r.answer_result, "correct");
  assert.equal(r.reasoning_quality, "adequate");
});

test("LQ-10E contract: correct choice but missing reason is partial (not full understanding)", () => {
  const r = evaluateChoiceReason({
    selectedOption: "A", correctOption: "A", reason: "",
    requiresReason: true, reasonRubric: [], subject: "math", competencyId: "math_sd4_fractions_meaning_compare",
    prompt: "A 1/4 B 2/4 C 4/1",
  });
  assert.equal(r.answer_result, "partial");
  assert.notEqual(r.reasoning_quality, "adequate");
});

test("LQ-10E contract: known fraction misconception is incorrect (tagging may come from map/evaluator)", () => {
  const r = evaluateChoiceReason({
    selectedOption: "A", correctOption: "B", reason: "karena 8 lebih besar",
    requiresReason: true, reasonRubric: [], subject: "math", competencyId: "math_sd4_fractions_meaning_compare",
    prompt: "A 1/2 B 1/8 C sama",
  });
  assert.equal(r.answer_result, "incorrect");
  // misconception tag may be supplied by evaluator or by activity misconception_map in handler path
  assert.ok(r.misconception_tag === null || typeof r.misconception_tag === "string");
});

test("LQ-10E contract: irrelevant guided/math/BI answers are not treated as adequate", () => {
  const frac = config.competencies.find(c=>c.competency_id==="math_sd4_fractions_meaning_compare").learn_flow.steps.find(s=>s.id==="guided");
  const fracRes = evaluateGuidedResponse({ message: "aku suka pizza", activity: frac, subject: "math", competencyId: "math_sd4_fractions_meaning_compare" });
  assert.equal(fracRes.answer_result, "incorrect");
  assert.notEqual(fracRes.evidence_quality, "adequate");

  const bi = evaluateMainIdeaOpenResponse("aku suka main bola");
  assert.equal(bi, null); // no fabricated evidence
});

test("LQ-10E contract: invalid/no-answer structural inputs are detected (no-op path)", () => {
  const mc = { type: "multiple_choice", options: [{id:"A"},{id:"B"}], correct_option: "A" };
  assert.equal(getStructuredInputIssue(mc, { selected_option: "" }), "missing_option");
  assert.equal(getStructuredInputIssue(mc, { selected_option: "Z" }), "invalid_option");
  const ms = { type: "multi_select", correct_options: ["A","B"] };
  assert.equal(getStructuredInputIssue(ms, { selected_options: [] }), "missing_multi_select");
  const tf = { type: "true_false", correct_answers: {s1:true} };
  assert.equal(getStructuredInputIssue(tf, { true_false_answers: {} }), "missing_true_false");
  const match = { type: "matching", correct_pairs: {a:"1"} };
  assert.equal(getStructuredInputIssue(match, { matching_answer: {} }), "missing_matching");
  const sa = { type: "short_answer", accepted_answers: ["x"] };
  assert.equal(getStructuredInputIssue(sa, { text_answer: " " }), "missing_text_answer");
});

test("LQ-10E contract: evaluator outputs stay consistent across structured types", () => {
  const multi = evaluateMultipleSelect(["A","B"], ["A","B"]);
  assert.deepEqual([multi.answer_result, multi.reasoning_quality, multi.evidence_quality], ["correct","adequate","adequate"]);
  const multiPartial = evaluateMultipleSelect(["A"], ["A","B"]);
  assert.equal(multiPartial.answer_result, "partial");
  assert.notEqual(multiPartial.evidence_quality, "adequate");

  const tf = evaluateTrueFalse({a:true,b:false}, {a:true,b:false});
  assert.equal(tf.answer_result, "correct");
  const tfBad = evaluateTrueFalse({a:false,b:true}, {a:true,b:false});
  assert.equal(tfBad.answer_result, "incorrect");

  const m = evaluateMatchingPairs({a:"1",b:"2"}, {a:"1",b:"2"});
  assert.equal(m.answer_result, "correct");
  const mBad = evaluateMatchingPairs({a:"2",b:"1"}, {a:"1",b:"2"});
  assert.equal(mBad.answer_result, "incorrect");

  const s = evaluateShortAnswer("80", ["80", "delapan puluh"]);
  assert.equal(s.answer_result, "correct");
  const sBad = evaluateShortAnswer("pizza", ["80"]);
  assert.equal(sBad.answer_result, "incorrect");
});

test("LQ-10E feedback contract: partial feedback does not claim full understanding", () => {
  const p = buildPartialFeedback({
    competencyId: "math_sd4_fractions_meaning_compare",
    prompt: "Mana yang lebih besar, 1/2 atau 1/4?",
    selectedOption: "A",
    correctOption: "A",
    reason: "",
    answerResult: "partial",
    reasoningQuality: "weak",
    misconceptionTag: null,
    selectionCorrect: true,
  });
  assert.match(p, /Pilihanmu sudah benar/);
  assert.doesNotMatch(p.toLowerCase(), /kamu sudah paham/);
  assert.doesNotMatch(p.toLowerCase(), /pemahamanmu sudah/);

  const prefix = buildAnswerResultPrefix({ answerResult: "partial", selectionCorrect: true, selectedOptionLabel: "1/2" });
  assert.match(prefix, /Pilihanmu .*sudah benar/);
});
