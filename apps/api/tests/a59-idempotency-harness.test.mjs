import test from "node:test";
import assert from "node:assert/strict";

/**
 * A5.9 local harness (deterministic, no DB/remote, no production handler refactor).
 * Models the locked A5.6.1/A5.8 contract for H1-H10.
 */

function canonicalHash(input) {
  // Correction #4: includes session_id, child_id, activity_id, input kind, normalized answer.
  // Excludes auth secrets (session_token/owner_token/cookies/authorization).
  const normalized = {
    session_id: input.session_id,
    child_id: input.child_id,
    activity_id: input.activity_id,
    input_kind: input.input_kind,
    normalized_answer: input.normalized_answer,
  };
  return "h:" + JSON.stringify(normalized);
}

function createHarness() {
  const state = {
    session: {
      id: "s1",
      child_id: "c1",
      status: "active",
      stage: "practice",
      state_version: 1,
      active_activity_id: "p1",
    },
    submissions: new Map(),
    turns: [],
    evidence: [],
    mastery: [],
    now: 1000,
  };

  function snap() {
    return JSON.parse(JSON.stringify({
      session: state.session,
      submissions: [...state.submissions.values()].sort((a,b)=>a.submission_id.localeCompare(b.submission_id)),
      turns: state.turns,
      evidence: state.evidence,
      mastery: state.mastery,
      now: state.now,
    }));
  }

  function setNow(v) { state.now = v; }

  function claimOrLoad({ submission_id, owner_token, payload }) {
    const request_hash = canonicalHash(payload);
    const existing = state.submissions.get(submission_id);
    if (existing) {
      if (existing.request_hash !== request_hash) {
        return { http: 409, code: "hash_conflict", submission: existing };
      }
      if (existing.status === "completed") {
        return { http: 200, code: "replay", submission: existing, replay: true };
      }
      if (existing.status === "claimed" || existing.status === "processing") {
        if (existing.lease_expires_at >= state.now) {
          if (existing.owner_token !== owner_token) return { http: 409, code: "lost_ownership", submission: existing };
          return { http: 202, code: "in_progress", submission: existing };
        }
        // expired lease: reclaim allowed (Model A) by replacing owner token atomically
        existing.owner_token = owner_token;
        existing.lease_expires_at = state.now + 30_000;
        existing.attempt_count += 1;
        existing.status = "claimed";
        existing.updated_at = state.now;
        return { http: 0, code: "reclaimed", submission: existing };
      }
      // failed_retryable can be reclaimed/reused by same id+hash; tombstone/failed_terminal remain terminal
      if (existing.status === "failed_retryable") {
        existing.owner_token = owner_token;
        existing.lease_expires_at = state.now + 30_000;
        existing.attempt_count += 1;
        existing.status = "claimed";
        existing.updated_at = state.now;
        return { http: 0, code: "reclaimed", submission: existing };
      }
      if (existing.status === "expired_tombstone" || existing.status === "failed_terminal") {
        return { http: 409, code: "terminal_conflict", submission: existing };
      }
    }
    // Correction #3: globally unique submission_id as PK (Map key). New claim.
    const row = {
      submission_id,
      session_id: payload.session_id,
      child_id: payload.child_id,
      activity_id: payload.activity_id,
      request_hash,
      input_kind: payload.input_kind,
      status: "claimed",
      owner_token,
      lease_expires_at: state.now + 30_000,
      attempt_count: 1,
      expected_state_version: state.session.state_version,
      response_snapshot_json: null,
      diagnostic_json: null,
      result_code: null,
      created_at: state.now,
      updated_at: state.now,
      completed_at: null,
    };
    state.submissions.set(submission_id, row);
    return { http: 0, code: "claimed", submission: row };
  }

  function validateCurrentSession(payload, submission) {
    // Correction #1: no-op validates current session/version/activity WITHOUT mutating state.
    if (payload.session_id !== state.session.id || payload.child_id !== state.session.child_id) return { ok: false, http: 409, code: "stale_state" };
    if (state.session.status !== "active") return { ok: false, http: 409, code: "stale_state" };
    if (payload.activity_id !== state.session.active_activity_id) return { ok: false, http: 409, code: "stale_activity" };
    if (payload.expected_state_version !== state.session.state_version) return { ok: false, http: 409, code: "stale_version" };
    if (submission.owner_token == null) return { ok: false, http: 409, code: "lost_ownership" };
    return { ok: true };
  }

  function finalize({ submission_id, owner_token, payload, mode, snapshot, diagnostic, expected_state_version }) {
    const claim = claimOrLoad({ submission_id, owner_token, payload });
    if (claim.http !== 0) return { http: claim.http, code: claim.code, snapshot: claim.submission.response_snapshot_json, submission: claim.submission };

    const submission = claim.submission;
    // ownership/fencing check
    if (submission.owner_token !== owner_token) return { http: 409, code: "lost_ownership", submission };
    if (submission.status !== "claimed" && submission.status !== "processing") return { http: 409, code: "invalid_status", submission };
    if (submission.request_hash !== canonicalHash(payload)) return { http: 409, code: "hash_conflict", submission };

    const guard = validateCurrentSession(payload, submission);
    if (!guard.ok) return { http: guard.http, code: guard.code, submission };

    // atomic unit (simulated): any failure would rollback; here we apply only on success
    if (mode === "state_changing") {
      // CAS session version + activity transition
      if (state.session.state_version !== expected_state_version) return { http: 409, code: "stale_version", submission };
      // learning-state writes
      state.turns.push({ id: `turn:${submission_id}:child`, submission_id, role: "child" });
      state.turns.push({ id: `turn:${submission_id}:kira`, submission_id, role: "kira" });
      if (payload.evidence_eligible) state.evidence.push({ id: `ev:${submission_id}`, submission_id });
      state.session.state_version += 1;
      state.session.last_submission_id = submission_id;
      // do not store owner_token in session (correction #2)
      state.session.updated_at = state.now;
      if (payload.next_stage) state.session.stage = payload.next_stage;
      if (payload.next_activity_id) state.session.active_activity_id = payload.next_activity_id;
      submission.status = "completed";
      submission.completed_at = state.now;
      submission.updated_at = state.now;
      submission.response_snapshot_json = snapshot;
      submission.diagnostic_json = null;
      submission.result_code = "ok";
      return { http: 200, code: "ok", snapshot, submission };
    }

    // no-op: invalid_input / no_answer / unknown_eval
    // Correction #1: no version bump, no stage change, no turns, no evidence, no mastery.
    submission.status = "completed";
    submission.completed_at = state.now;
    submission.updated_at = state.now;
    submission.response_snapshot_json = snapshot;
    submission.diagnostic_json = diagnostic || null;
    submission.result_code = payload.input_kind;
    return { http: 200, code: payload.input_kind, snapshot, submission };
  }

  return { state, snap, setNow, claimOrLoad, finalize, canonicalHash };
}

function basePayload(overrides = {}) {
  return {
    session_id: "s1",
    child_id: "c1",
    activity_id: "p1",
    input_kind: "state_changing",
    normalized_answer: { selected_option: "A" },
    expected_state_version: 1,
    evidence_eligible: true,
    next_stage: "practice",
    next_activity_id: "p2",
    ...overrides,
  };
}

function snapshotFor(payload, label = "ok") {
  // Correction #5 scope: snapshot stores user-visible response contract needed for replay.
  return { reply_text: `reply-${label}`, mode: "practice", current_activity: { activity_id: payload.next_activity_id || payload.activity_id }, session_id: payload.session_id };
}

test("H1 valid state-changing submission", () => {
  const h = createHarness();
  const p = basePayload();
  const r = h.finalize({ submission_id: "sub1", owner_token: "o1", payload: p, mode: "state_changing", snapshot: snapshotFor(p), expected_state_version: 1 });
  assert.equal(r.http, 200);
  assert.equal(h.state.session.state_version, 2);
  assert.equal(h.state.turns.length, 2);
  assert.equal(h.state.evidence.length, 1);
  assert.equal(h.state.submissions.get("sub1").status, "completed");
});

test("H2 same-hash replay returns snapshot, no duplicate writes", () => {
  const h = createHarness();
  const p = basePayload();
  h.finalize({ submission_id: "sub1", owner_token: "o1", payload: p, mode: "state_changing", snapshot: snapshotFor(p), expected_state_version: 1 });
  const before = h.snap();
  const r = h.finalize({ submission_id: "sub1", owner_token: "o1", payload: p, mode: "state_changing", snapshot: snapshotFor(p, "different"), expected_state_version: 1 });
  assert.equal(r.http, 200);
  assert.deepEqual(r.snapshot, snapshotFor(p));
  const after = h.snap();
  assert.equal(after.session.state_version, before.session.state_version);
  assert.equal(after.turns.length, before.turns.length);
  assert.equal(after.evidence.length, before.evidence.length);
  assert.deepEqual(after.submissions, before.submissions);
});

test("H3 same ID, different hash => 409 no overwrite", () => {
  const h = createHarness();
  const p = basePayload();
  h.finalize({ submission_id: "sub1", owner_token: "o1", payload: p, mode: "state_changing", snapshot: snapshotFor(p), expected_state_version: 1 });
  const before = h.snap();
  const p2 = basePayload({ normalized_answer: { selected_option: "B" } });
  const r = h.finalize({ submission_id: "sub1", owner_token: "o1", payload: p2, mode: "state_changing", snapshot: snapshotFor(p2), expected_state_version: 1 });
  assert.equal(r.http, 409);
  assert.equal(r.code, "hash_conflict");
  const after = h.snap();
  assert.equal(after.session.state_version, before.session.state_version);
  assert.equal(after.turns.length, before.turns.length);
  assert.deepEqual(after.submissions[0].response_snapshot_json, before.submissions[0].response_snapshot_json);
});

test("H4 active in-progress => 202", () => {
  const h = createHarness();
  const p = basePayload();
  h.claimOrLoad({ submission_id: "sub1", owner_token: "o1", payload: p }); // claimed, lease active
  const before = h.snap();
  const r = h.finalize({ submission_id: "sub1", owner_token: "o1", payload: p, mode: "state_changing", snapshot: snapshotFor(p), expected_state_version: 1 });
  assert.equal(r.http, 202);
  assert.equal(r.code, "in_progress");
  const after = h.snap();
  assert.equal(after.session.state_version, 1);
  assert.equal(after.turns.length, 0);
  assert.equal(after.evidence.length, 0);
  assert.deepEqual(after.submissions[0].status, before.submissions[0].status);
});

test("H5 invalid structured input no-op: no turns/evidence/mastery/stage/version change", () => {
  const h = createHarness();
  const p = basePayload({ input_kind: "invalid_input", normalized_answer: { raw: "lalu" }, evidence_eligible: false, next_stage: "practice", next_activity_id: "p1" });
  const before = h.snap();
  const r = h.finalize({ submission_id: "subNoop1", owner_token: "o1", payload: p, mode: "noop", snapshot: { reply_text: "Pilih salah satu jawaban...", mode: "practice", current_activity: { activity_id: "p1" } }, diagnostic: { code: "missing_option" }, expected_state_version: 1 });
  assert.equal(r.http, 200);
  const after = h.snap();
  assert.equal(after.session.state_version, before.session.state_version);
  assert.equal(after.session.stage, before.session.stage);
  assert.equal(after.turns.length, 0);
  assert.equal(after.evidence.length, 0);
  assert.equal(after.mastery.length, 0);
  assert.equal(after.submissions[0].status, "completed");
  assert.equal(after.submissions[0].diagnostic_json.code, "missing_option");
});

test("H6 no-answer no-op", () => {
  const h = createHarness();
  const p = basePayload({ input_kind: "no_answer", normalized_answer: { raw: "" }, evidence_eligible: false, next_activity_id: "p1" });
  const r = h.finalize({ submission_id: "subNoop2", owner_token: "o1", payload: p, mode: "noop", snapshot: { reply_text: "Coba jawab dulu ya..." }, diagnostic: { code: "no_answer" }, expected_state_version: 1 });
  assert.equal(r.http, 200);
  assert.equal(h.state.session.state_version, 1);
  assert.equal(h.state.turns.length, 0);
  assert.equal(h.state.evidence.length, 0);
});

test("H7 unknown evaluation no-op with eval_unknown diagnostic", () => {
  const h = createHarness();
  const p = basePayload({ input_kind: "unknown_eval", normalized_answer: { raw: "???" }, evidence_eligible: false, next_activity_id: "p1" });
  const r = h.finalize({ submission_id: "subNoop3", owner_token: "o1", payload: p, mode: "noop", snapshot: { reply_text: "KIRA belum yakin. Coba jawab dengan cara lain ya." }, diagnostic: { code: "eval_unknown" }, expected_state_version: 1 });
  assert.equal(r.http, 200);
  assert.equal(r.submission.diagnostic_json.code, "eval_unknown");
  assert.equal(h.state.session.state_version, 1);
  assert.equal(h.state.turns.length, 0);
  assert.equal(h.state.evidence.length, 0);
});

test("H8 stale activity/version => 409 no side effects", () => {
  const h = createHarness();
  const p = basePayload({ activity_id: "p9" }); // stale activity
  const before = h.snap();
  const r = h.finalize({ submission_id: "subStale", owner_token: "o1", payload: p, mode: "state_changing", snapshot: snapshotFor(p), expected_state_version: 1 });
  assert.equal(r.http, 409);
  assert.equal(r.code, "stale_activity");
  const after = h.snap();
  assert.deepEqual(after.session, before.session);
  assert.equal(after.turns.length, 0);
  assert.equal(after.evidence.length, 0);
});

test("H9 lost ownership after reclaim => 409, old owner cannot finalize", () => {
  const h = createHarness();
  const p = basePayload();
  h.claimOrLoad({ submission_id: "sub1", owner_token: "oOld", payload: p });
  h.setNow(200_000); // expire lease
  const reclaim = h.claimOrLoad({ submission_id: "sub1", owner_token: "oNew", payload: p });
  assert.equal(reclaim.code, "reclaimed");
  const before = h.snap();
  const r = h.finalize({ submission_id: "sub1", owner_token: "oOld", payload: p, mode: "state_changing", snapshot: snapshotFor(p), expected_state_version: 1 });
  assert.equal(r.http, 409);
  assert.equal(r.code, "lost_ownership");
  const after = h.snap();
  assert.equal(after.session.state_version, 1);
  assert.equal(after.turns.length, 0);
  assert.equal(after.evidence.length, 0);
  assert.equal(after.submissions[0].owner_token, "oNew");
});

test("H10 timeout after commit then retry => same snapshot, no duplicate writes", () => {
  const h = createHarness();
  const p = basePayload();
  const first = h.finalize({ submission_id: "sub1", owner_token: "o1", payload: p, mode: "state_changing", snapshot: snapshotFor(p), expected_state_version: 1 });
  assert.equal(first.http, 200);
  // client timeout happened after commit; client retries same submission
  const before = h.snap();
  const retry = h.finalize({ submission_id: "sub1", owner_token: "o1", payload: p, mode: "state_changing", snapshot: snapshotFor(p), expected_state_version: 1 });
  assert.equal(retry.http, 200);
  assert.deepEqual(retry.snapshot, first.snapshot);
  const after = h.snap();
  assert.equal(after.turns.length, before.turns.length);
  assert.equal(after.evidence.length, before.evidence.length);
  assert.equal(after.session.state_version, before.session.state_version);
});

test("Correction #1: no-op validates session/version/activity but mutates no learning state", () => {
  const h = createHarness();
  const before = h.snap();
  const badVersion = basePayload({ input_kind: "invalid_input", evidence_eligible: false, expected_state_version: 99, next_activity_id: "p1" });
  const r = h.finalize({ submission_id: "subV", owner_token: "o1", payload: badVersion, mode: "noop", snapshot: { reply_text: "x" }, diagnostic: { code: "missing_option" }, expected_state_version: 99 });
  assert.equal(r.http, 409);
  const after = h.snap();
  // learning state unchanged
  assert.deepEqual(after.session, before.session);
  assert.deepEqual(after.turns, before.turns);
  assert.deepEqual(after.evidence, before.evidence);
  assert.deepEqual(after.mastery, before.mastery);
  // no completed no-op / no snapshot / no diagnostic persisted
  const sub = after.submissions.find(s => s.submission_id === "subV");
  assert.ok(!sub || sub.status !== "completed");
  assert.ok(!sub || sub.response_snapshot_json == null);
});

test("Correction #2: owner_token stored only in submission, not session", () => {
  const h = createHarness();
  const p = basePayload();
  h.finalize({ submission_id: "sub1", owner_token: "oSecret", payload: p, mode: "state_changing", snapshot: snapshotFor(p), expected_state_version: 1 });
  assert.equal(h.state.submissions.get("sub1").owner_token, "oSecret");
  assert.equal(Object.prototype.hasOwnProperty.call(h.state.session, "owner_token"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(h.state.session, "last_owner_token"), false);
});

test("Correction #3: submission_id is globally unique (PK) - different session cannot reuse same id", () => {
  const h = createHarness();
  const p = basePayload();
  h.finalize({ submission_id: "sub1", owner_token: "o1", payload: p, mode: "state_changing", snapshot: snapshotFor(p), expected_state_version: 1 });
  const pOther = basePayload({ session_id: "s2", child_id: "c2" });
  const r = h.finalize({ submission_id: "sub1", owner_token: "o2", payload: pOther, mode: "state_changing", snapshot: snapshotFor(pOther), expected_state_version: 1 });
  assert.equal(r.http, 409); // hash conflict / id collision protection
});

test("Correction #4: canonical hash excludes auth secrets and includes required fields", () => {
  const h = createHarness();
  const a = h.canonicalHash({ session_id:"s1", child_id:"c1", activity_id:"p1", input_kind:"state_changing", normalized_answer:{selected_option:"A"}, session_token:"secret", owner_token:"o1" });
  const b = h.canonicalHash({ session_id:"s1", child_id:"c1", activity_id:"p1", input_kind:"state_changing", normalized_answer:{selected_option:"A"}, session_token:"DIFFERENT" });
  const c = h.canonicalHash({ session_id:"s1", child_id:"c1", activity_id:"p1", input_kind:"state_changing", normalized_answer:{selected_option:"B"} });
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test("Correction #5: expired tombstone/retention preserves replay safety (no new attempt on same id)", () => {
  const h = createHarness();
  const p = basePayload();
  h.finalize({ submission_id: "sub1", owner_token: "o1", payload: p, mode: "state_changing", snapshot: snapshotFor(p), expected_state_version: 1 });
  // simulate retention policy marking old record as tombstone but retaining identity+hash
  const row = h.state.submissions.get("sub1");
  row.status = "expired_tombstone";
  // snapshot/hash retained for replay safety
  const r = h.finalize({ submission_id: "sub1", owner_token: "o2", payload: p, mode: "state_changing", snapshot: snapshotFor(p), expected_state_version: 1 });
  assert.equal(r.http, 409);
  assert.equal(h.state.session.state_version, 2); // unchanged
  assert.equal(h.state.turns.length, 2);
});



