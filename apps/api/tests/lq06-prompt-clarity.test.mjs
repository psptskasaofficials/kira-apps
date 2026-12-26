import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const cfg = JSON.parse(fs.readFileSync(new URL("../src/config/sd4_slice.json", import.meta.url), "utf8"));

function collectActivities() {
  const out = [];
  function walk(o, p, comp) {
    if (!o || typeof o !== "object") return;
    const prompt = typeof o.prompt === "string" ? o.prompt.trim() : null;
    const type = o.type;
    if (prompt && type) {
      out.push({
        comp,
        path: p,
        id: o.activity_id || o.id || p,
        type,
        prompt,
        context: typeof o.context === "string" ? o.context : null,
        options: Array.isArray(o.options) ? o.options.map((x) => x.label || x.id) : [],
        ask_reason: o.ask_reason === true,
        reason_prompt: o.reason_prompt || null,
      });
    }
    for (const [k, v] of Object.entries(o)) walk(v, p + "." + k, comp);
  }
  for (const c of cfg.competencies || []) walk(c, "root", c.competency_id);
  return out;
}

const activities = collectActivities();

test("LQ-06: no ambiguous standalone 'Mana yang lebih besar?' prompt remains", () => {
  const bad = activities.filter((a) => /^mana yang lebih (besar|kecil)\?$/i.test(a.prompt));
  assert.deepEqual(bad.map((b) => ({ comp: b.comp, id: b.id, prompt: b.prompt })), []);
});

test("LQ-06: fixed fraction check prompt is self-contained and names both fractions", () => {
  const check = activities.find((a) => a.comp === "math_sd4_fractions_meaning_compare" && a.type === "multiple_choice_reason" && a.prompt === "Mana yang lebih besar, 1/2 atau 1/4?" && a.options.includes("1/2") && a.options.includes("1/4"));
  assert.ok(check, "fraction check activity not found");
  // no answer leak
  assert.doesNotMatch(check.prompt.toLowerCase(), /jawaban|pilih a|pilih b|yang benar adalah/);
  assert.equal((check.prompt.match(/\?/g) || []).length, 1);
});

test("LQ-06: comparison prompts include the objects/values being compared", () => {
  const comparisons = activities.filter((a) => /mana yang lebih (besar|kecil)/i.test(a.prompt));
  for (const a of comparisons) {
    // should mention at least two comparable values/objects (numbers/fractions or named items)
    const hasFractionPair = /1\/\d+\s+atau\s+1\/\d+/.test(a.prompt);
    const hasNamedObjects = /cokelat|pizza|rak|buku|bagian/.test(a.prompt.toLowerCase());
    assert.ok(hasFractionPair || hasNamedObjects, `comparison prompt not self-contained: ${a.comp}:${a.id}:${a.prompt}`);
  }
});

test("LQ-06: activity prompts ask at most one main question", () => {
  const violations = activities.filter((a) => (a.prompt.match(/\?/g) || []).length > 1);
  assert.deepEqual(violations.map((v) => ({ comp: v.comp, id: v.id, prompt: v.prompt })), []);
});

test("LQ-06: prompts do not leak the answer", () => {
  const leaks = activities.filter((a) => /jawabannya adalah|jawaban yang benar adalah|pilihlah opsi [a-d] karena benar/i.test(a.prompt));
  assert.deepEqual(leaks.map((v) => ({ comp: v.comp, id: v.id, prompt: v.prompt })), []);
});

test("LQ-06: prompts are non-empty and reasonable length for SD4", () => {
  for (const a of activities) {
    assert.ok(a.prompt.length >= 10, `too short: ${a.comp}:${a.id}`);
    assert.ok(a.prompt.length <= 320, `too long for SD4 prompt: ${a.comp}:${a.id} (${a.prompt.length})`);
  }
});

test("LQ-06: guided question prompts remain clear and self-contained for pilot items", () => {
  const mathGuided = activities.find((a) => a.comp === "math_sd4_fractions_meaning_compare" && a.prompt.includes("pizza dibagi menjadi 4 bagian"));
  const biGuided = activities.find((a) => a.comp === "bi_sd4_main_idea" && a.prompt.includes("kebiasaan Rina merapikan kamar"));
  assert.ok(mathGuided, "math guided prompt missing");
  assert.ok(biGuided, "bi guided prompt missing");
  assert.match(mathGuided.prompt, /4 bagian sama besar/);
  assert.match(mathGuided.prompt, /bagaimana kamu menuliskan/i);
  assert.equal((mathGuided.prompt.match(/\?/g) || []).length, 1);
  assert.equal((biGuided.prompt.match(/\?/g) || []).length, 1);
});
