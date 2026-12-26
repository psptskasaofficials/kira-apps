import test from "node:test";
import assert from "node:assert/strict";
import { buildSessionRestorePayload } from "../src/session-restore.ts";

function competency() {
  return {
    title: "Pecahan: makna dan perbandingan",
    learn_flow: {
      objective: "Memahami pecahan sebagai bagian dari keseluruhan.",
      steps: [
        { id: "stimulus", type: "stimulus", text: "Satu pizza dibagi sama besar.", visual: "fraction_pizza_1_2_1_4" },
        { id: "guided", type: "guided_question", prompt: "Bagaimana menulis satu dari empat bagian?", expected: "1/4" },
        { id: "check", type: "check_understanding", activity: { type: "multiple_choice_reason", prompt: "Pilih pecahan yang benar.", options: [{ id: "A", label: "1/4" }] } },
      ],
    },
    practice_items: [
      { id: "practice_1", prompt: "Bandingkan 1/2 dan 1/4.", activity: { type: "multiple_choice_reason", prompt: "Mana lebih besar?", options: [{ id: "A", label: "1/2" }] } },
      { id: "practice_2", prompt: "Bandingkan 1/3 dan 1/6.", activity: { type: "multiple_choice_reason", prompt: "Mana lebih besar?", options: [{ id: "A", label: "1/3" }] } },
    ],
    support_material: null,
  };
}

function session(stage = "practice") {
  return {
    id: "session_test",
    child_id: "demo_child_sd4",
    subject: "math",
    competency_id: "math_sd4_fractions_meaning_compare",
    stage,
    status: "active",
    subcompetency_id: null,
    session_token_hash: "test-hash",
    created_at: "2026-12-23T00:00:00.000Z",
    completed_at: null,
    summary_text: null,
  };
}

test("restore returns the first practice item when no answer has been submitted", () => {
  const result = buildSessionRestorePayload(session(), [], [], competency());
  const first = competency().practice_items[0];
  assert.equal(result.recoverable, true);
  assert.equal(result.current_activity.activity_id, first.id);
  assert.equal(result.messages[0].role, "kira");
});

test("restore keeps the same practice item after an incorrect or partial answer", () => {
  const turns = [
    { role: "child", content: "Pilihan saya: B" },
    { role: "kira", content: "Belum tepat. Coba perhatikan ukuran bagian." },
  ];
  const result = buildSessionRestorePayload(session(), turns, [{ answer_result: "incorrect" }], competency());
  const first = competency().practice_items[0];
  assert.equal(result.recoverable, true);
  assert.equal(result.current_activity.activity_id, first.id);
});

test("restore advances to the next practice item after a completed correct answer", () => {
  const comp = competency();
  assert.ok(comp.practice_items.length > 1);
  const turns = [
    { role: "child", content: "Jawaban pertama" },
    { role: "kira", content: "Tepat." },
  ];
  const result = buildSessionRestorePayload(session(), turns, [{ answer_result: "correct" }], competency());
  assert.equal(result.recoverable, true);
  assert.equal(result.current_activity.activity_id, comp.practice_items[1].id);
});

test("restore refuses to guess when the latest child turn has no saved KIRA reply", () => {
  const turns = [{ role: "child", content: "Jawaban yang belum dibalas" }];
  const result = buildSessionRestorePayload(session(), turns, [], competency());
  assert.equal(result.recoverable, false);
  assert.match(result.reason, /belum memiliki respons KIRA/);
});

test("restore selects the final learning check after a correct guided response", () => {
  const comp = competency();
  const turns = [
    { role: "child", content: "1/4" },
    { role: "kira", content: "Tepat." },
  ];
  const result = buildSessionRestorePayload(session("learn"), turns, [{ answer_result: "correct" }], competency());
  const check = comp.learn_flow.steps.find((step) => step.type === "check_understanding");
  assert.equal(result.recoverable, true);
  assert.equal(result.current_activity.activity_id, check.id || "learn_check");
  assert.equal(result.learn_content.visual, "fraction_pizza_1_2_1_4");
});

test("restore keeps the final learning check active after an incorrect check response", () => {
  const comp = competency();
  const turns = [
    { role: "child", content: "1/4" },
    { role: "kira", content: "Tepat. Lanjut ke pemeriksaan." },
    { role: "child", content: "Jawaban pemeriksaan yang belum tepat" },
    { role: "kira", content: "Coba periksa lagi." },
  ];
  const result = buildSessionRestorePayload(session("learn"), turns, [
    { answer_result: "correct" },
    { answer_result: "incorrect" },
  ], competency());
  const check = comp.learn_flow.steps.find((step) => step.type === "check_understanding");
  assert.equal(result.recoverable, true);
  assert.equal(result.current_activity.activity_id, check.id || "learn_check");
});

test("restore counts completed items rather than raw turns after multiple retries", () => {
  const comp = competency();
  const turns = [
    { role: "child", content: "Jawaban salah pertama" },
    { role: "kira", content: "Coba lagi." },
    { role: "child", content: "Jawaban parsial" },
    { role: "kira", content: "Lengkapi alasanmu." },
    { role: "child", content: "Jawaban benar" },
    { role: "kira", content: "Tepat. Lanjut." },
  ];
  const result = buildSessionRestorePayload(session(), turns, [
    { answer_result: "incorrect" },
    { answer_result: "partial" },
    { answer_result: "correct" },
  ], comp);
  assert.equal(result.recoverable, true);
  assert.equal(result.current_activity.activity_id, comp.practice_items[1].id);
});

test("restore advances from guided learning after an initial wrong attempt and later correct answer", () => {
  const comp = competency();
  const turns = [
    { role: "child", content: "Belum tahu" },
    { role: "kira", content: "Coba perhatikan lagi." },
    { role: "child", content: "1/4" },
    { role: "kira", content: "Tepat." },
  ];
  const result = buildSessionRestorePayload(session("learn"), turns, [
    { answer_result: "incorrect" },
    { answer_result: "correct" },
  ], comp);
  const check = comp.learn_flow.steps.find((step) => step.type === "check_understanding");
  assert.equal(result.recoverable, true);
  assert.equal(result.current_activity.activity_id, check.id || "learn_check");
});
