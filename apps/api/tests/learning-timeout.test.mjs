import test from "node:test";
import assert from "node:assert/strict";
import { withTimeout } from "../src/learning.ts";

test("withTimeout returns an operation that completes within the limit", async () => {
  const value = await withTimeout(Promise.resolve("ok"), 100);
  assert.equal(value, "ok");
});

test("withTimeout rejects a slow operation with the timeout marker", async () => {
  await assert.rejects(
    withTimeout(new Promise((resolve) => setTimeout(() => resolve("late"), 30)), 5),
    /operation_timeout/,
  );
});
