import test from "node:test";
import assert from "node:assert/strict";
import { evaluateChoiceReason } from "../src/evaluation.ts";

const base = {
  selectedOption: "A",
  correctOption: "A",
  requiresReason: true,
  subject: "math",
  prompt: "Mana yang lebih besar, 1/2 atau 1/4?",
};

test("fraction: correct choice with conceptually sound reason is correct", () => {
  const result = evaluateChoiceReason({ ...base, reason: "Karena satu benda dibagi 2 bagian sama besar, potongannya lebih besar." });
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
