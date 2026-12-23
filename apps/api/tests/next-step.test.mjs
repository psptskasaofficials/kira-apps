import test from "node:test";
import assert from "node:assert/strict";
import { buildCompetencyNextStep } from "../src/next-step.ts";

test("place-value recommendation stays on the active place-value competency", () => {
  const next = buildCompetencyNextStep(
    { title: "Bilangan cacah sampai 10.000: nilai tempat dan bentuk panjang" },
    { title: "Membaca dan menyusun bilangan", level: "belum_cukup_bukti" },
  );
  assert.match(next, /membaca dan menyusun bilangan/i);
  assert.match(next, /bilangan cacah sampai 10\.000/i);
  assert.doesNotMatch(next, /pecahan/i);
});

test("event-sequence recommendation does not fall back to main-idea advice", () => {
  const next = buildCompetencyNextStep(
    { title: "Urutan peristiwa dalam teks" },
    { title: "Menentukan urutan kejadian", level: "berkembang" },
  );
  assert.match(next, /urutan kejadian/i);
  assert.match(next, /urutan peristiwa dalam teks/i);
  assert.doesNotMatch(next, /ide pokok|paragraf/i);
});

test("competency without a weak subcompetency gets a topic-relevant continuation", () => {
  const next = buildCompetencyNextStep({ title: "Makna pecahan sederhana" }, null);
  assert.match(next, /makna pecahan sederhana/i);
});
