import { sha256Hex } from "./learning";

export type SubmissionInputKind = "state_changing" | "invalid_input" | "no_answer" | "unknown_eval";
export type SubmissionStatus = "claimed" | "processing" | "completed" | "failed_retryable" | "failed_terminal" | "expired_tombstone";

export type SubmissionRow = {
  submission_id: string;
  session_id: string;
  child_id: string;
  activity_id: string;
  request_hash: string;
  input_kind: SubmissionInputKind;
  status: SubmissionStatus;
  owner_token: string | null;
  lease_expires_at: string | null;
  attempt_count: number;
  expected_state_version: number;
  response_snapshot_json: string | null;
  diagnostic_json: string | null;
  result_code: string | null;
  error_code: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
};

export type CanonicalAnswer = {
  selected_option: string | null;
  selected_options: string[] | null;
  text_answer: string | null;
  matching_answer: Record<string, string> | null;
  true_false_answers: Record<string, boolean> | null;
  reason: string | null;
  message: string | null;
};

function normalizeText(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s ? s : null;
}
function normalizeStringArray(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  const out = v.map((x) => String(x ?? "").trim()).filter(Boolean);
  return out.length ? Array.from(new Set(out)).sort() : null;
}
function normalizeStringMap(v: unknown): Record<string, string> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const entries = Object.entries(v as Record<string, unknown>)
    .map(([k, val]) => [String(k).trim(), String(val ?? "").trim()] as const)
    .filter(([k, val]) => k && val)
    .sort(([a], [b]) => a.localeCompare(b));
  if (!entries.length) return null;
  return Object.fromEntries(entries);
}
function normalizeBoolMap(v: unknown): Record<string, boolean> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const entries = Object.entries(v as Record<string, unknown>)
    .filter(([, val]) => typeof val === "boolean")
    .map(([k, val]) => [String(k).trim(), val as boolean] as const)
    .filter(([k]) => k)
    .sort(([a], [b]) => a.localeCompare(b));
  if (!entries.length) return null;
  return Object.fromEntries(entries);
}

export function normalizeAnswer(input: any): CanonicalAnswer {
  return {
    selected_option: normalizeText(input?.selected_option),
    selected_options: normalizeStringArray(input?.selected_options),
    text_answer: normalizeText(input?.text_answer),
    matching_answer: normalizeStringMap(input?.matching_answer),
    true_false_answers: normalizeBoolMap(input?.true_false_answers),
    reason: normalizeText(input?.reason),
    message: normalizeText(input?.message),
  };
}

export async function computeRequestHash(params: {
  session_id: string;
  child_id: string;
  activity_id: string;
  input_kind: SubmissionInputKind;
  normalized_answer: CanonicalAnswer;
}): Promise<string> {
  // Correction #4: includes session_id, child_id, activity_id, input kind, normalized answer.
  // Excludes auth secrets (session_token, owner_token, cookies, auth headers).
  const canonical = JSON.stringify({
    session_id: params.session_id,
    child_id: params.child_id,
    activity_id: params.activity_id,
    input_kind: params.input_kind,
    normalized_answer: params.normalized_answer,
  });
  return sha256Hex(canonical);
}

export function nowIso() { return new Date().toISOString(); }
export function newOwnerToken() { return crypto.randomUUID(); }
export function leaseExpiryIso(msFromNow = 30_000) { return new Date(Date.now() + msFromNow).toISOString(); }

export async function getSubmission(db: D1Database, submissionId: string): Promise<SubmissionRow | null> {
  return (await db.prepare(`SELECT * FROM learning_message_submissions WHERE submission_id=?1`).bind(submissionId).first<SubmissionRow>()) || null;
}

export async function createClaimedSubmission(db: D1Database, row: Omit<SubmissionRow, "response_snapshot_json" | "diagnostic_json" | "result_code" | "error_code" | "completed_at"> & { response_snapshot_json?: null; diagnostic_json?: null; result_code?: null; error_code?: null; completed_at?: null; }): Promise<void> {
  await db.prepare(`INSERT INTO learning_message_submissions (submission_id,session_id,child_id,activity_id,request_hash,input_kind,status,owner_token,lease_expires_at,attempt_count,expected_state_version,response_snapshot_json,diagnostic_json,result_code,error_code,created_at,updated_at,completed_at)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18)`)
    .bind(row.submission_id, row.session_id, row.child_id, row.activity_id, row.request_hash, row.input_kind, row.status, row.owner_token, row.lease_expires_at, row.attempt_count, row.expected_state_version, row.response_snapshot_json ?? null, row.diagnostic_json ?? null, row.result_code ?? null, row.error_code ?? null, row.created_at, row.updated_at, row.completed_at ?? null)
    .run();
}

export async function reclaimSubmission(db: D1Database, params: { submission_id: string; session_id: string; child_id: string; request_hash: string; owner_token: string; lease_expires_at: string; now: string; }) {
  const r = await db.prepare(`UPDATE learning_message_submissions
    SET owner_token=?2, lease_expires_at=?3, attempt_count=attempt_count+1, status='claimed', updated_at=?4, error_code=NULL
    WHERE submission_id=?1 AND session_id=?5 AND child_id=?6 AND request_hash=?7
      AND status IN ('claimed','processing','failed_retryable')
      AND (lease_expires_at IS NULL OR lease_expires_at < ?4)`)
    .bind(params.submission_id, params.owner_token, params.lease_expires_at, params.now, params.session_id, params.child_id, params.request_hash)
    .run();
  return (r.meta?.changes || 0) > 0;
}

export function parseSnapshot(row: SubmissionRow | null): any | null {
  if (!row?.response_snapshot_json) return null;
  try { return JSON.parse(row.response_snapshot_json); } catch { return null; }
}

export type FinalizationOutcome = { ok: true; snapshot: any } | { ok: false; http: 409 | 500; code: string; error: string };

function isD1Constraint(e: any) {
  const msg = String(e?.message || e || "");
  return msg.includes("GATE_FAILED") || msg.includes("SQLITE_CONSTRAINT") || msg.includes("UNIQUE constraint failed");
}

export async function finalizeStateChanging(db: D1Database, params: {
  submission_id: string; session_id: string; child_id: string; activity_id: string; request_hash: string; owner_token: string;
  expected_state_version: number; expected_stage: string; next_stage: string; next_activity_id: string | null;
  child_message: string; kira_reply: string; evidence: null | { indicator_id: string; answer_result: string; reasoning_quality: string; evidence_quality: string; misconception_tag: string | null; help_level: string; confidence_signal: string | null; is_transfer: boolean };
  response_snapshot: any; now: string;
}): Promise<FinalizationOutcome> {
  const snap = JSON.stringify(params.response_snapshot);
  const statements: D1PreparedStatement[] = [];
  // S1: session CAS + fencing. last_activity_id must already be initialized to the active activity (no NULL wildcard).
  statements.push(db.prepare(`UPDATE learning_sessions
    SET state_version=COALESCE(state_version,0)+1, last_submission_id=?1, last_activity_id=?2, updated_at=?3, stage=?4
    WHERE id=?5 AND child_id=?6 AND status='active' AND stage=?7 AND COALESCE(state_version,0)=?8
      AND last_activity_id=?9
      AND EXISTS (SELECT 1 FROM learning_message_submissions s WHERE s.submission_id=?1 AND s.session_id=?5 AND s.child_id=?6 AND s.activity_id=?9 AND s.request_hash=?10 AND s.owner_token=?11 AND s.status IN ('claimed','processing') AND s.expected_state_version=?8)`)
    .bind(params.submission_id, params.next_activity_id, params.now, params.next_stage, params.session_id, params.child_id, params.expected_stage, params.expected_state_version, params.activity_id, params.request_hash, params.owner_token));
  statements.push(db.prepare(`INSERT INTO learning_submission_gate_guard(ok,label,submission_id,created_at) VALUES (CASE WHEN changes()>0 THEN 1 ELSE 0 END,'s1_cas',?1,?2)`).bind(params.submission_id, params.now));
  // S2: mark submission completed with snapshot (guarded by session fencing just applied)
  statements.push(db.prepare(`UPDATE learning_message_submissions
    SET status='completed', response_snapshot_json=?1, result_code='ok', completed_at=?2, updated_at=?2
    WHERE submission_id=?3 AND session_id=?4 AND child_id=?5 AND activity_id=?6 AND owner_token=?7 AND request_hash=?8 AND status IN ('claimed','processing') AND expected_state_version=?9
      AND EXISTS (SELECT 1 FROM learning_sessions ls WHERE ls.id=?4 AND ls.child_id=?5 AND ls.state_version=?10 AND ls.last_submission_id=?3)`)
    .bind(snap, params.now, params.submission_id, params.session_id, params.child_id, params.activity_id, params.owner_token, params.request_hash, params.expected_state_version, params.expected_state_version + 1));
  statements.push(db.prepare(`INSERT INTO learning_submission_gate_guard(ok,label,submission_id,created_at) VALUES (CASE WHEN changes()>0 THEN 1 ELSE 0 END,'sub_complete',?1,?2)`).bind(params.submission_id, params.now));
  // S3/S4: turns
  statements.push(db.prepare(`INSERT INTO learning_turns(id,session_id,child_id,role,content,created_at) VALUES (?1,?2,?3,'child',?4,?5)`)
    .bind(`turn:${params.submission_id}:child`, params.session_id, params.child_id, params.child_message, params.now));
  statements.push(db.prepare(`INSERT INTO learning_turns(id,session_id,child_id,role,content,created_at) VALUES (?1,?2,?3,'kira',?4,?5)`)
    .bind(`turn:${params.submission_id}:kira`, params.session_id, params.child_id, params.kira_reply, params.now));
  // S5: evidence (optional)
  if (params.evidence) {
    statements.push(db.prepare(`INSERT INTO learning_evidence(id,session_id,child_id,indicator_id,answer_result,reasoning_quality,evidence_quality,misconception_tag,help_level,confidence_signal,is_transfer,created_at)
      VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)`)
      .bind(`ev:${params.submission_id}`, params.session_id, params.child_id, params.evidence.indicator_id, params.evidence.answer_result, params.evidence.reasoning_quality, params.evidence.evidence_quality, params.evidence.misconception_tag, params.evidence.help_level, params.evidence.confidence_signal, params.evidence.is_transfer ? 1 : 0, params.now));
  }
  try {
    await db.batch(statements);
    return { ok: true, snapshot: params.response_snapshot };
  } catch (e: any) {
    if (isD1Constraint(e)) return { ok: false, http: 409, code: "conflict", error: "Kondisi sesi berubah. Muat ulang sesi agar soal dan konteks kembali sinkron." };
    throw e;
  }
}

export async function finalizeNoOp(db: D1Database, params: {
  submission_id: string; session_id: string; child_id: string; activity_id: string; request_hash: string; owner_token: string;
  expected_state_version: number; expected_stage: string; input_kind: SubmissionInputKind;
  response_snapshot: any; diagnostic: any; now: string;
}): Promise<FinalizationOutcome> {
  const snap = JSON.stringify(params.response_snapshot);
  const diag = params.diagnostic ? JSON.stringify(params.diagnostic) : null;
  try {
    await db.batch([
      // Guard: session must still be current (no version bump / no stage mutation). last_activity_id must match (no NULL wildcard).
      db.prepare(`UPDATE learning_sessions SET updated_at=?1
        WHERE id=?2 AND child_id=?3 AND status='active' AND stage=?4 AND COALESCE(state_version,0)=?5
          AND last_activity_id=?6`)
        .bind(params.now, params.session_id, params.child_id, params.expected_stage, params.expected_state_version, params.activity_id),
      db.prepare(`INSERT INTO learning_submission_gate_guard(ok,label,submission_id,created_at) VALUES (CASE WHEN changes()>0 THEN 1 ELSE 0 END,'noop_session_guard',?1,?2)`).bind(params.submission_id, params.now),
      db.prepare(`UPDATE learning_message_submissions
        SET status='completed', response_snapshot_json=?1, diagnostic_json=?2, result_code=?3, completed_at=?4, updated_at=?4
        WHERE submission_id=?5 AND session_id=?6 AND child_id=?7 AND activity_id=?8 AND owner_token=?9 AND request_hash=?10 AND status IN ('claimed','processing') AND expected_state_version=?11`)
        .bind(snap, diag, params.input_kind, params.now, params.submission_id, params.session_id, params.child_id, params.activity_id, params.owner_token, params.request_hash, params.expected_state_version),
      db.prepare(`INSERT INTO learning_submission_gate_guard(ok,label,submission_id,created_at) VALUES (CASE WHEN changes()>0 THEN 1 ELSE 0 END,'noop_complete',?1,?2)`).bind(params.submission_id, params.now),
    ]);
    return { ok: true, snapshot: params.response_snapshot };
  } catch (e: any) {
    if (isD1Constraint(e)) return { ok: false, http: 409, code: "conflict", error: "Kondisi sesi berubah. Muat ulang sesi agar soal dan konteks kembali sinkron." };
    throw e;
  }
}
