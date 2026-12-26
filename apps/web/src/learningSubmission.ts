export type SubmissionAttemptStatus = "idle" | "inflight" | "retryable" | "completed" | "conflict";

export type SubmissionRequestBody = {
  child_id: string;
  session_token: string;
  submission_id: string;
  activity_id?: string;
  message: string;
  selected_option?: string;
  reason?: string;
  matching_answer?: Record<string, string>;
  selected_options?: string[];
  true_false_answers?: Record<string, boolean>;
  text_answer?: string;
};

export type PendingSubmission = {
  submissionId: string;
  sessionId: string;
  activityId: string;
  fingerprint: string;
  body: SubmissionRequestBody;
  status: SubmissionAttemptStatus;
  updatedAt: number;
};

export function createSubmissionId(): string {
  const c: any = (globalThis as any).crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  // fallback (should not happen in modern browser/node)
  return `sub_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function normalizeValue(v: any): any {
  if (v === null || v === undefined) return undefined;
  if (Array.isArray(v)) return v.map((x) => normalizeValue(x));
  if (typeof v === "object") {
    const out: Record<string, any> = {};
    for (const k of Object.keys(v).sort()) {
      const nv = normalizeValue(v[k]);
      if (nv !== undefined) out[k] = nv;
    }
    return out;
  }
  if (typeof v === "string") return v;
  if (typeof v === "boolean" || typeof v === "number") return v;
  return String(v);
}

export function buildSubmissionFingerprint(input: Omit<SubmissionRequestBody, "submission_id"> & { submission_id?: string }): string {
  const { submission_id: _ignore, ...rest } = input as any;
  // Keep only fields that define the logical attempt payload.
  const canonical = normalizeValue({
    child_id: rest.child_id,
    session_token: rest.session_token,
    activity_id: rest.activity_id || "",
    message: rest.message || "",
    selected_option: rest.selected_option ?? undefined,
    reason: rest.reason ?? undefined,
    matching_answer: rest.matching_answer ?? undefined,
    selected_options: rest.selected_options ?? undefined,
    true_false_answers: rest.true_false_answers ?? undefined,
    text_answer: rest.text_answer ?? undefined,
  });
  return JSON.stringify(canonical);
}

export function buildSubmissionBody(params: Omit<SubmissionRequestBody, "submission_id"> & { submission_id?: string }): SubmissionRequestBody {
  const body: any = {
    child_id: params.child_id,
    session_token: params.session_token,
    submission_id: params.submission_id || "",
    activity_id: params.activity_id,
    message: params.message,
  };
  if (params.selected_option !== undefined) body.selected_option = params.selected_option;
  if (params.reason !== undefined) body.reason = params.reason;
  if (params.matching_answer !== undefined) body.matching_answer = params.matching_answer;
  if (params.selected_options !== undefined) body.selected_options = params.selected_options;
  if (params.true_false_answers !== undefined) body.true_false_answers = params.true_false_answers;
  if (params.text_answer !== undefined) body.text_answer = params.text_answer;
  // Remove undefined keys
  for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k];
  return body as SubmissionRequestBody;
}

export function getOrCreatePendingSubmission(
  existing: PendingSubmission | null,
  input: { sessionId: string; activityId: string; bodyWithoutId: Omit<SubmissionRequestBody, "submission_id">; now?: number }
): PendingSubmission {
  const fingerprint = buildSubmissionFingerprint(input.bodyWithoutId);
  const now = input.now ?? Date.now();
  if (
    existing &&
    existing.sessionId === input.sessionId &&
    existing.activityId === input.activityId &&
    existing.fingerprint === fingerprint &&
    existing.status !== "completed" &&
    existing.status !== "conflict"
  ) {
    // Reuse same logical attempt (retry/timeout/202/double submit)
    return { ...existing, status: "inflight", updatedAt: now, body: { ...input.bodyWithoutId, submission_id: existing.submissionId } as SubmissionRequestBody };
  }
  const submissionId = createSubmissionId();
  const body = { ...input.bodyWithoutId, submission_id: submissionId } as SubmissionRequestBody;
  return { submissionId, sessionId: input.sessionId, activityId: input.activityId, fingerprint, body, status: "inflight", updatedAt: now };
}

export function markSubmissionCompleted(p: PendingSubmission | null): PendingSubmission | null {
  if (!p) return null;
  return { ...p, status: "completed", updatedAt: Date.now() };
}
export function markSubmissionRetryable(p: PendingSubmission | null): PendingSubmission | null {
  if (!p) return null;
  return { ...p, status: "retryable", updatedAt: Date.now() };
}
export function markSubmissionConflict(p: PendingSubmission | null): PendingSubmission | null {
  if (!p) return null;
  return { ...p, status: "conflict", updatedAt: Date.now() };
}

export function isStaleActivityErrorMessage(msg: string): boolean {
  return /Aktivitas tidak cocok|Aktivitas belajar sudah berubah|Kondisi sesi berubah|Aktivitas latihan tidak dapat dipulihkan|Aktivitas belajar tidak dapat dipulihkan/i.test(msg || "");
}

export function isPayloadConflictError(msg: string, code?: string): boolean {
  return code === "conflict" && /payload berbeda|Submission tidak cocok dengan sesi|tidak dapat dipulihkan|tidak dapat dieksekusi ulang/i.test(msg || "");
}

export function classify409(msg: string, code?: string): "stale_activity" | "payload_conflict" | "other_conflict" {
  if (isStaleActivityErrorMessage(msg)) return "stale_activity";
  if (code === "conflict" && /payload berbeda/i.test(msg || "")) return "payload_conflict";
  if (code === "conflict") return "other_conflict";
  if (isPayloadConflictError(msg, code)) return "payload_conflict";
  return "other_conflict";
}

export function shouldRetryProcessing(status: number): boolean { return status === 202; }
export function shouldApplySuccess(status: number): boolean { return status === 200; }

export function backoffDelayMs(attempt: number, retryAfterMs?: number): number {
  const base = typeof retryAfterMs === "number" && retryAfterMs > 0 ? retryAfterMs : 1000;
  const cap = 4000;
  const exp = Math.min(cap, base * Math.max(1, attempt));
  // small jitter to avoid thundering herd (deterministic-ish not required)
  return Math.min(cap, exp);
}


export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export function pendingSubmissionStorageKey(childId: string, sessionId: string): string {
  return `kira:pending-submission:${encodeURIComponent(childId || "")}:${encodeURIComponent(sessionId || "")}`;
}

function isObject(v: unknown): v is Record<string, any> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function isStringRecord(v: unknown): v is Record<string, string> {
  return isObject(v) && Object.values(v).every((x) => typeof x === "string");
}
function isBooleanRecord(v: unknown): v is Record<string, boolean> {
  return isObject(v) && Object.values(v).every((x) => typeof x === "boolean");
}
function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}

export function sanitizePendingSubmission(raw: unknown): PendingSubmission | null {
  if (!isObject(raw)) return null;
  const submissionId = typeof raw.submissionId === "string" ? raw.submissionId : "";
  const sessionId = typeof raw.sessionId === "string" ? raw.sessionId : "";
  const activityId = typeof raw.activityId === "string" ? raw.activityId : "";
  const fingerprint = typeof raw.fingerprint === "string" ? raw.fingerprint : "";
  const status = raw.status;
  const updatedAt = typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? raw.updatedAt : Date.now();
  const body = raw.body;
  if (!submissionId || !sessionId || !fingerprint) return null;
  if (status !== "inflight" && status !== "retryable") return null; // never restore completed/conflict
  if (!isObject(body)) return null;
  if (typeof body.child_id !== "string" || typeof body.session_token !== "string" || typeof body.submission_id !== "string" || typeof body.message !== "string") return null;
  if (body.submission_id !== submissionId) return null;
  if (body.activity_id !== undefined && typeof body.activity_id !== "string") return null;
  if (body.selected_option !== undefined && typeof body.selected_option !== "string") return null;
  if (body.reason !== undefined && typeof body.reason !== "string") return null;
  if (body.text_answer !== undefined && typeof body.text_answer !== "string") return null;
  if (body.matching_answer !== undefined && !isStringRecord(body.matching_answer)) return null;
  if (body.selected_options !== undefined && !isStringArray(body.selected_options)) return null;
  if (body.true_false_answers !== undefined && !isBooleanRecord(body.true_false_answers)) return null;
  // normalize to retryable on restore (inflight before reload should be resumable safely)
  const normalized: PendingSubmission = {
    submissionId,
    sessionId,
    activityId,
    fingerprint,
    status: "retryable",
    updatedAt,
    body: body as SubmissionRequestBody,
  };
  return normalized;
}

export function savePendingSubmission(storage: StorageLike | null | undefined, childId: string, sessionId: string, pending: PendingSubmission | null): void {
  if (!storage || !childId || !sessionId) return;
  const key = pendingSubmissionStorageKey(childId, sessionId);
  try {
    if (!pending || (pending.status !== "inflight" && pending.status !== "retryable")) {
      storage.removeItem(key);
      return;
    }
    if (pending.sessionId !== sessionId) { storage.removeItem(key); return; }
    storage.setItem(key, JSON.stringify(pending));
  } catch {
    // fail safe: do not throw
  }
}

export function loadPendingSubmission(
  storage: StorageLike | null | undefined,
  childId: string,
  sessionId: string,
): PendingSubmission | null {
  if (!storage || !childId || !sessionId) return null;
  const key = pendingSubmissionStorageKey(childId, sessionId);
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const safe = sanitizePendingSubmission(parsed);
    if (!safe) { storage.removeItem(key); return null; }
    if (safe.sessionId !== sessionId) { storage.removeItem(key); return null; }
    if (safe.body.child_id !== childId) { storage.removeItem(key); return null; }
    return safe;
  } catch {
    try { storage.removeItem(key); } catch {}
    return null;
  }
}

export function clearPendingSubmission(storage: StorageLike | null | undefined, childId: string, sessionId: string): void {
  if (!storage || !childId || !sessionId) return;
  try { storage.removeItem(pendingSubmissionStorageKey(childId, sessionId)); } catch {}
}
