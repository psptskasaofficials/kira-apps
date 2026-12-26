import test from 'node:test';
import assert from 'node:assert/strict';
import {
  backoffDelayMs,
  buildSubmissionBody,
  buildSubmissionFingerprint,
  classify409,
  clearPendingSubmission,
  getOrCreatePendingSubmission,
  isStaleActivityErrorMessage,
  loadPendingSubmission,
  markSubmissionCompleted,
  markSubmissionConflict,
  markSubmissionRetryable,
  pendingSubmissionStorageKey,
  savePendingSubmission,
  sanitizePendingSubmission,
  shouldApplySuccess,
  shouldRetryProcessing,
} from '../src/learningSubmission.ts';

const baseBody = {
  child_id: 'child1',
  session_token: 'tok',
  activity_id: 'prac_math_frac_1',
  message: 'Pilihan: A. 1/3',
  selected_option: 'A',
  reason: 'karena lebih besar',
};

test('buildSubmissionBody keeps payload stable and includes submission_id', () => {
  const b = buildSubmissionBody({ ...baseBody, submission_id: 'sub_1' });
  assert.equal(b.submission_id, 'sub_1');
  assert.equal(b.activity_id, 'prac_math_frac_1');
  assert.equal(b.selected_option, 'A');
});

test('fingerprint same for identical logical attempt payload (ignores submission_id)', () => {
  const a = buildSubmissionFingerprint({ ...baseBody, submission_id: 'sub_a' });
  const b = buildSubmissionFingerprint({ ...baseBody, submission_id: 'sub_b' });
  assert.equal(a, b);
});

test('fingerprint changes when answer/payload changes (new logical attempt)', () => {
  const a = buildSubmissionFingerprint({ ...baseBody, selected_option: 'A' });
  const b = buildSubmissionFingerprint({ ...baseBody, selected_option: 'B' });
  assert.notEqual(a, b);
});

test('fingerprint changes when activity changes', () => {
  const a = buildSubmissionFingerprint({ ...baseBody, activity_id: 'a1' });
  const b = buildSubmissionFingerprint({ ...baseBody, activity_id: 'a2' });
  assert.notEqual(a, b);
});

test('getOrCreatePendingSubmission creates stable id for same retryable attempt', () => {
  const p1 = getOrCreatePendingSubmission(null, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 1 });
  const p2 = getOrCreatePendingSubmission(markSubmissionRetryable(p1), { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 2 });
  assert.equal(p1.submissionId, p2.submissionId);
  assert.deepEqual(p1.body, { ...p2.body, submission_id: p1.submissionId }); // same payload/id
  assert.equal(p2.body.submission_id, p1.submissionId);
});

test('timeout/network retry keeps same id and same payload', () => {
  const first = getOrCreatePendingSubmission(null, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 1 });
  // simulate timeout -> retryable
  const retryable = markSubmissionRetryable(first);
  const resent = getOrCreatePendingSubmission(retryable, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 2 });
  assert.equal(resent.submissionId, first.submissionId);
  assert.equal(resent.body.submission_id, first.body.submission_id);
  assert.equal(JSON.stringify(resent.body), JSON.stringify(first.body));
});

test('202 processing then retry keeps same id/payload', () => {
  const first = getOrCreatePendingSubmission(null, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 1 });
  // still inflight/retryable for 202 poll
  const poll = getOrCreatePendingSubmission(first, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 2 });
  assert.equal(poll.submissionId, first.submissionId);
  assert.deepEqual(poll.body, first.body);
  assert.equal(shouldRetryProcessing(202), true);
  assert.equal(shouldApplySuccess(200), true);
});

test('same id + different payload is prevented by new attempt (fingerprint differs)', () => {
  const first = getOrCreatePendingSubmission(null, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 1 });
  const changed = getOrCreatePendingSubmission(first, { sessionId: 's1', activityId: 'a1', bodyWithoutId: { ...baseBody, selected_option: 'B', message: 'Pilihan: B. 1/6' }, now: 2 });
  assert.notEqual(changed.submissionId, first.submissionId);
  assert.notEqual(changed.fingerprint, first.fingerprint);
});

test('409 payload conflict requires new id for next attempt (conflict marked)', () => {
  const first = getOrCreatePendingSubmission(null, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 1 });
  const conflicted = markSubmissionConflict(first);
  const next = getOrCreatePendingSubmission(conflicted, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 2 });
  assert.notEqual(next.submissionId, first.submissionId);
});

test('completed attempt then same answer later is a new logical attempt only after completion? (new activity/submit creates new id)', () => {
  const first = getOrCreatePendingSubmission(null, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 1 });
  const done = markSubmissionCompleted(first);
  const again = getOrCreatePendingSubmission(done, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 2 });
  assert.notEqual(again.submissionId, first.submissionId);
});

test('activity switch creates new attempt id', () => {
  const first = getOrCreatePendingSubmission(null, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 1 });
  const moved = getOrCreatePendingSubmission(first, { sessionId: 's1', activityId: 'a2', bodyWithoutId: { ...baseBody, activity_id: 'a2' }, now: 2 });
  assert.notEqual(moved.submissionId, first.submissionId);
});

test('classify409 distinguishes stale activity vs payload conflict', () => {
  assert.equal(classify409('Aktivitas tidak cocok dengan sesi ini. Muat ulang sesi.', 'conflict'), 'stale_activity');
  assert.equal(classify409('Aktivitas belajar sudah berubah. Muat ulang sesi.', 'conflict'), 'stale_activity');
  assert.equal(classify409('Kondisi sesi berubah. Muat ulang sesi.', 'conflict'), 'stale_activity');
  assert.equal(classify409('Submission ID sudah dipakai dengan payload berbeda.', 'conflict'), 'payload_conflict');
  assert.equal(isStaleActivityErrorMessage('Submission ID sudah dipakai dengan payload berbeda.'), false);
});

test('backoff uses retry_after_ms and is bounded', () => {
  assert.equal(backoffDelayMs(1, 1500), 1500);
  assert.equal(backoffDelayMs(3, 1500), 4000); // capped
  assert.ok(backoffDelayMs(1, undefined) >= 1000);
});


function makeStorage() {
  const m = new Map();
  return {
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { m.set(k, String(v)); },
    removeItem(k) { m.delete(k); },
    dump() { return Object.fromEntries(m.entries()); },
  };
}

function makeBrokenStorage() {
  return {
    getItem() { throw new Error('boom'); },
    setItem() { throw new Error('boom'); },
    removeItem() { throw new Error('boom'); },
  };
}

test('pending attempt can be recovered after reload (sessionStorage-like)', () => {
  const storage = makeStorage();
  const first = getOrCreatePendingSubmission(null, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 1 });
  savePendingSubmission(storage, 'child1', 's1', markSubmissionRetryable(first));
  const loaded = loadPendingSubmission(storage, 'child1', 's1');
  assert.ok(loaded);
  assert.equal(loaded.submissionId, first.submissionId);
  assert.deepEqual(loaded.body, first.body);
  assert.equal(loaded.status, 'retryable');
});

test('retry after reload keeps same submission_id and identical payload', () => {
  const storage = makeStorage();
  const first = getOrCreatePendingSubmission(null, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 1 });
  savePendingSubmission(storage, 'child1', 's1', markSubmissionRetryable(first));
  const loaded = loadPendingSubmission(storage, 'child1', 's1');
  const resent = getOrCreatePendingSubmission(loaded, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 2 });
  assert.equal(resent.submissionId, first.submissionId);
  assert.equal(JSON.stringify(resent.body), JSON.stringify(first.body));
});

test('timeout after backend commit then reload does not create new ID for same answer', () => {
  const storage = makeStorage();
  const first = getOrCreatePendingSubmission(null, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 1 });
  // inflight at time of timeout/reload -> persisted as inflight, restored as retryable
  savePendingSubmission(storage, 'child1', 's1', first);
  const loaded = loadPendingSubmission(storage, 'child1', 's1');
  assert.equal(loaded.status, 'retryable');
  const resent = getOrCreatePendingSubmission(loaded, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 3 });
  assert.equal(resent.submissionId, first.submissionId);
  assert.deepEqual(resent.body, first.body);
});

test('completed clears pending attempt from storage', () => {
  const storage = makeStorage();
  const first = getOrCreatePendingSubmission(null, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 1 });
  savePendingSubmission(storage, 'child1', 's1', first);
  savePendingSubmission(storage, 'child1', 's1', markSubmissionCompleted(first));
  assert.equal(loadPendingSubmission(storage, 'child1', 's1'), null);
  assert.equal(storage.getItem(pendingSubmissionStorageKey('child1','s1')), null);
});

test('conflict is not restored as retryable (and is cleared)', () => {
  const storage = makeStorage();
  const first = getOrCreatePendingSubmission(null, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 1 });
  savePendingSubmission(storage, 'child1', 's1', markSubmissionConflict(first));
  assert.equal(loadPendingSubmission(storage, 'child1', 's1'), null);
  // even if somehow stored, sanitize rejects it
  assert.equal(sanitizePendingSubmission({ ...first, status: 'conflict' }), null);
});

test('stale activity/session forces resync: persisted pending is cleared explicitly', () => {
  const storage = makeStorage();
  const first = getOrCreatePendingSubmission(null, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 1 });
  savePendingSubmission(storage, 'child1', 's1', markSubmissionRetryable(first));
  clearPendingSubmission(storage, 'child1', 's1'); // app does this on stale resync
  assert.equal(loadPendingSubmission(storage, 'child1', 's1'), null);
});

test('child/session switch does not mix pending attempts', () => {
  const storage = makeStorage();
  const first = getOrCreatePendingSubmission(null, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 1 });
  savePendingSubmission(storage, 'child1', 's1', markSubmissionRetryable(first));
  // different session
  assert.equal(loadPendingSubmission(storage, 'child1', 's2'), null);
  // different child
  assert.equal(loadPendingSubmission(storage, 'child2', 's1'), null);
  // corrupted: body child mismatch
  const key = pendingSubmissionStorageKey('child1','s1');
  const raw = JSON.parse(storage.getItem(key));
  raw.body.child_id = 'child2';
  storage.setItem(key, JSON.stringify(raw));
  assert.equal(loadPendingSubmission(storage, 'child1', 's1'), null);
});

test('payload change produces a new logical attempt even after reload', () => {
  const storage = makeStorage();
  const first = getOrCreatePendingSubmission(null, { sessionId: 's1', activityId: 'a1', bodyWithoutId: baseBody, now: 1 });
  savePendingSubmission(storage, 'child1', 's1', markSubmissionRetryable(first));
  const loaded = loadPendingSubmission(storage, 'child1', 's1');
  const changed = getOrCreatePendingSubmission(loaded, { sessionId: 's1', activityId: 'a1', bodyWithoutId: { ...baseBody, selected_option: 'B', message: 'Pilihan: B. 1/6' }, now: 2 });
  assert.notEqual(changed.submissionId, first.submissionId);
});

test('corrupt or unavailable storage fails safe', () => {
  const storage = makeStorage();
  const key = pendingSubmissionStorageKey('child1','s1');
  storage.setItem(key, '{not json');
  assert.equal(loadPendingSubmission(storage, 'child1', 's1'), null); // cleared
  storage.setItem(key, JSON.stringify({ foo: 'bar' }));
  assert.equal(loadPendingSubmission(storage, 'child1', 's1'), null);
  // unavailable storage
  const broken = makeBrokenStorage();
  assert.doesNotThrow(() => savePendingSubmission(broken, 'child1', 's1', { submissionId:'x', sessionId:'s1', activityId:'a1', fingerprint:'f', status:'retryable', updatedAt:1, body:{ child_id:'child1', session_token:'tok', submission_id:'x', message:'m' } }));
  assert.equal(loadPendingSubmission(broken, 'child1', 's1'), null);
  assert.doesNotThrow(() => clearPendingSubmission(broken, 'child1', 's1'));
});
