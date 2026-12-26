import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { resolveServerLearnActivity, resolveServerPracticeActivity } from "../src/evaluation.ts";

const config = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../src/config/sd4_slice.json"), "utf8"));
const byId = Object.fromEntries(config.competencies.map((c) => [c.competency_id, c]));

function allIndicatorIds(comp) {
  const ids = new Set();
  for (const sub of comp.subcompetencies || []) for (const ind of sub.indicators || []) ids.add(ind.indicator_id);
  return ids;
}

const scoped = [
  "math_sd4_fractions_meaning_compare",
  "math_sd4_place_value_10000",
  "bi_sd4_main_idea",
  "bi_sd4_sequence_events",
];

test("LQ-10C: all guided steps in scoped competencies have explicit indicator_id present in competency", () => {
  for (const id of scoped) {
    const c = byId[id];
    const valid = allIndicatorIds(c);
    for (const s of c.learn_flow?.steps || []) {
      if (s.type !== "guided_question") continue;
      assert.ok(s.indicator_id, `${id} guided missing indicator_id`);
      assert.ok(valid.has(s.indicator_id), `${id} guided indicator_id ${s.indicator_id} not in competency`);
    }
  }
});

test("LQ-10C: all check/practice/diagnosis activities have explicit indicator_id present in competency", () => {
  for (const id of scoped) {
    const c = byId[id];
    const valid = allIndicatorIds(c);
    for (const s of c.learn_flow?.steps || []) {
      if (s.type === "check_understanding") {
        const ind = s.activity?.indicator_id || s.indicator_id;
        assert.ok(ind, `${id} check missing indicator_id`);
        assert.ok(valid.has(ind), `${id} check indicator ${ind} invalid`);
      }
    }
    for (const p of c.practice_items || []) {
      const ind = p.indicator_id || p.activity?.indicator_id;
      assert.ok(ind, `${id} ${p.id} missing indicator_id`);
      assert.ok(valid.has(ind), `${id} ${p.id} indicator ${ind} invalid`);
    }
    for (const f of c.diagnosis?.follow_up_prompts || []) {
      const ind = f.activity?.indicator_id;
      if (f.activity) { // only if it is an assessable activity
        assert.ok(ind, `${id} ${f.id} missing indicator_id`);
        assert.ok(valid.has(ind), `${id} ${f.id} indicator ${ind} invalid`);
      }
    }
  }
});

test("LQ-10C: guided resolver propagates explicit indicator_id (no wrong default needed)", () => {
  const cases = [
    ["math_sd4_fractions_meaning_compare", "I1"],
    ["math_sd4_place_value_10000", "I2"],
    ["bi_sd4_main_idea", "I1"],
    ["bi_sd4_sequence_events", "I1"],
  ];
  for (const [id, expected] of cases) {
    const c = byId[id];
    const resolved = resolveServerLearnActivity({ learnFlow: c.learn_flow, diagnosis: c.diagnosis, evidence: [], childTurnsCount: 0 });
    assert.equal(resolved.kind, "guided", id);
    assert.equal(resolved.activity.indicator_id, expected, `${id} guided indicator`);
  }
});

test("LQ-10C: practice resolver propagates indicator_id into activity", () => {
  for (const id of scoped) {
    const c = byId[id];
    const resolved = resolveServerPracticeActivity({ practiceItems: c.practice_items || [], evidence: [] });
    assert.ok(resolved.activity);
    const expected = resolved.item.indicator_id || resolved.item.activity?.indicator_id;
    assert.equal(resolved.activity.indicator_id, expected, `${id} first practice indicator`);
  }
});

test("LQ-10C: specific key indicator mappings remain correct", () => {
  // LQ-10A
  assert.equal(byId.math_sd4_place_value_10000.learn_flow.steps.find(s=>s.id==="guided").indicator_id, "I2");
  // LQ-10B
  assert.equal(byId.bi_sd4_sequence_events.learn_flow.steps.find(s=>s.id==="guided").indicator_id, "I1");
  // fraction meaning (guided writes 1/4) = I1 makna pecahan
  assert.equal(byId.math_sd4_fractions_meaning_compare.learn_flow.steps.find(s=>s.id==="guided").indicator_id, "I1");
  // main idea guided = I1 menentukan ide pokok
  assert.equal(byId.bi_sd4_main_idea.learn_flow.steps.find(s=>s.id==="guided").indicator_id, "I1");
  // checks
  assert.equal(byId.math_sd4_fractions_meaning_compare.learn_flow.steps.find(s=>s.id==="check").activity.indicator_id, "I2");
  assert.equal(byId.bi_sd4_main_idea.learn_flow.steps.find(s=>s.id==="check").activity.indicator_id, "I1");
  assert.equal(byId.math_sd4_place_value_10000.learn_flow.steps.find(s=>s.id==="check").activity.indicator_id, "I2");
  assert.equal(byId.bi_sd4_sequence_events.learn_flow.steps.find(s=>s.id==="check").activity.indicator_id, "I1");
});
