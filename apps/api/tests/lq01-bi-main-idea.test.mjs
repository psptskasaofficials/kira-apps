import test from "node:test";
import assert from "node:assert/strict";
import { evaluateChoiceReason, evaluateMainIdeaOpenResponse } from "../src/evaluation.ts";
import fs from "node:fs";

const biConfig = JSON.parse(fs.readFileSync(new URL("../src/config/sd4_slice.json", import.meta.url), "utf8"));
const bi = biConfig.competencies.find((c) => c.competency_id === "bi_sd4_main_idea");

function getActivityByPrompt(prompt) {
  const found = [];
  function walk(o) {
    if (!o || typeof o !== "object") return;
    if (o.activity?.prompt === prompt) found.push(o.activity);
    if (o.prompt === prompt && o.options) found.push(o);
    for (const v of Object.values(o)) walk(v);
  }
  walk(bi);
  return found[0];
}

function evalBiMcq(prompt, selectedOption, reason) {
  const a = getActivityByPrompt(prompt);
  assert.ok(a, `activity not found: ${prompt}`);
  return evaluateChoiceReason({
    selectedOption,
    correctOption: String(a.correct_option),
    reason,
    requiresReason: a.ask_reason === true,
    reasonRubric: a.reason_rubric || [],
    subject: "bahasa_indonesia",
    competencyId: "bi_sd4_main_idea",
    prompt: a.prompt,
  });
}

test("LQ-001: BI main idea MCQ correct + relevant reason is correct/adequate (diagnosis I1)", () => {
  const r = evalBiMcq(
    "Apa ide pokok paragraf itu?",
    "B",
    "Karena semua kalimat menceritakan kegiatan Rina merapikan kamar."
  );
  assert.equal(r.answer_result, "correct");
  assert.equal(r.reasoning_quality, "adequate");
});

test("LQ-001: BI main idea MCQ correct + relevant reason (child variation) is correct/adequate", () => {
  const r = evalBiMcq(
    "Apa ide pokok paragraf tentang Siti?",
    "B",
    "soalnya seluruh kalimatnya menjelaskan Siti merawat tanaman di halaman"
  );
  assert.equal(r.answer_result, "correct");
  assert.equal(r.reasoning_quality, "adequate");
});

test("LQ-001: BI evidence MCQ correct + relevant reason is correct/adequate", () => {
  const r = evalBiMcq(
    "Kalimat mana yang paling menunjukkan bukti ide pokok itu?",
    "C",
    "Karena semua kalimat menunjukkan kegiatan Rina merapikan kamar."
  );
  assert.equal(r.answer_result, "correct");
  assert.equal(r.reasoning_quality, "adequate");
});

test("LQ-001: correct choice but reason only repeats option is not adequate", () => {
  const r = evalBiMcq("Apa ide pokok paragraf itu?", "B", "karena Rina rajin merapikan kamarnya");
  assert.equal(r.answer_result, "partial");
  assert.notEqual(r.reasoning_quality, "adequate");
});

test("LQ-001: correct choice with no reason is not adequate", () => {
  const r = evalBiMcq("Apa ide pokok paragraf itu?", "B", "");
  assert.equal(r.answer_result, "partial");
  assert.equal(r.reasoning_quality, "none");
});

test("LQ-001: wrong choice with relevant-sounding reason is incorrect", () => {
  const r = evalBiMcq(
    "Apa ide pokok paragraf itu?",
    "A",
    "Karena semua kalimat menunjukkan Rina menyapu kamar."
  );
  assert.equal(r.answer_result, "incorrect");
});

test("LQ-001: all BI main idea ask_reason MCQ activities have reason_rubric", () => {
  const missing = [];
  function walk(o, path) {
    if (!o || typeof o !== "object") return;
    const act = o.activity && o.activity.type === "multiple_choice_reason" ? o.activity : (o.type === "multiple_choice_reason" ? o : null);
    if (act && act.ask_reason === true) {
      const rubric = act.reason_rubric || o.rubric?.reason_rubric;
      if (!Array.isArray(rubric) || rubric.length === 0) missing.push(path + ":" + act.prompt);
    }
    for (const [k, v] of Object.entries(o)) walk(v, path + "." + k);
  }
  walk(bi, "bi_sd4_main_idea");
  assert.deepEqual(missing, []);
});

test("LQ-002: open response correct main idea with basis is correct/adequate", () => {
  const r = evaluateMainIdeaOpenResponse("Ide pokoknya Rina rajin merapikan kamarnya karena semua kalimat menunjukkan kegiatan merapikan kamar.");
  assert.ok(r);
  assert.equal(r.answer_result, "correct");
  assert.equal(r.reasoning_quality, "adequate");
  assert.equal(r.evidence_quality, "adequate");
});

test("LQ-002: open response correct main idea but no sufficient basis is correct but not adequate", () => {
  const r = evaluateMainIdeaOpenResponse("Rina rajin merapikan kamarnya.");
  assert.ok(r);
  assert.equal(r.answer_result, "correct");
  assert.notEqual(r.reasoning_quality, "adequate");
  assert.notEqual(r.evidence_quality, "adequate");
});

test("LQ-002: open response detail-only is incorrect detail misconception", () => {
  const r = evaluateMainIdeaOpenResponse("Rina menyapu kamar setiap pagi.");
  assert.ok(r);
  assert.equal(r.answer_result, "incorrect");
  assert.equal(r.misconception_tag, "detail_as_main_idea");
  assert.notEqual(r.evidence_quality, "adequate");
});

test("LQ-002: open response trait guess is incorrect", () => {
  const r = evaluateMainIdeaOpenResponse("Rina anak yang rajin.");
  assert.ok(r);
  assert.equal(r.answer_result, "incorrect");
  assert.equal(r.misconception_tag, "trait_guess_instead_of_main_idea");
});

test("LQ-002: unrelated/empty does not fabricate adequate evidence", () => {
  const r = evaluateMainIdeaOpenResponse("aku tidak tahu");
  // null means no deterministic wrong/correct match; caller should not upgrade to adequate
  assert.equal(r, null);
});

test("LQ-001 safety: no-rubric non-fraction correct selection does not fabricate weak/adequate reasoning", () => {
  const r = evaluateChoiceReason({
    selectedOption: "B",
    correctOption: "B",
    reason: "Karena menurut saya itu jawabannya yang paling masuk akal.",
    requiresReason: true,
    subject: "bahasa_indonesia",
    competencyId: "bi_sd4_main_idea",
    prompt: "Pertanyaan tanpa rubric",
    reasonRubric: [],
  });
  assert.equal(r.answer_result, "partial");
  assert.equal(r.reasoning_quality, "unknown");
  assert.notEqual(r.reasoning_quality, "weak");
});
