import { evaluateChoiceReason, evaluateMatchingPairs, evaluateMultipleSelect, evaluateTrueFalse, evaluateShortAnswer, evaluateGuidedExpectedAnswer, evaluateGuidedResponse, evaluateMainIdeaOpenResponse, applyTextEvidenceRequirement, buildPartialFeedback, buildAnswerResultPrefix, buildSequenceRetryReply, isCompetencyPrompt, buildLearnCompletionReply, enforceLearnCompletionReply, resolveResponseActivityControl, resolveRetryEscalationDecision, resolveServerLearnActivity, resolveServerPracticeActivity, validateClientActivityId, getStructuredInputIssue, normalize } from "./evaluation";
import { buildKiraMessages } from "./kira-prompt";
import { buildSessionRestorePayload } from "./session-restore";
import { withTimeout } from "./timeout";
import {
  createSession, requireSession, saveTurn, getRecentTurns, saveEvidence, getEvidenceBySession, getEvidenceByChildCompetency,
  getCompetency, extractEvidence, enforceTutorResponse, buildLearningMessages, parseTutorJson,
  aggregateMastery, saveMastery, saveMemory, buildSummaryAndNextStep, getSession, validateTransferActivity, hasPiiRisk, getProgressSummary, sha256Hex, cleanupConversationTurns, decideNextStage,
} from "./learning";
import { normalizeAnswer, computeRequestHash, getSubmission, createClaimedSubmission, reclaimSubmission, parseSnapshot, finalizeStateChanging, finalizeNoOp, newOwnerToken, leaseExpiryIso, nowIso } from "./submission";

interface Env {
  AI: Ai;
  DB?: D1Database;
  PLAYGROUND_ACCESS_CODE: string;
  ALLOWED_ORIGIN?: string;
}

const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 8;
const requestWindows = new Map<string, { count: number; resetAt: number }>();

function allowedOrigin(origin: string | null, env: Env): string | null {
  if (!origin) return null;
  const configured = (env.ALLOWED_ORIGIN ?? "").split(",").map((v) => v.trim()).filter(Boolean);
  try {
    const url = new URL(origin);
    const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    const isKiraPreview = url.hostname === "kira-web-bd2.pages.dev" || url.hostname.endsWith(".kira-web-bd2.pages.dev");
    // Keep explicitly configured origins, while allowing this project's
    // immutable Cloudflare Pages preview URLs (commit-hash subdomains).
    return configured.includes(origin) || isLocal || isKiraPreview ? origin : null;
  } catch { return null; }
}

function corsHeaders(origin: string): Headers {
  return new Headers({
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, x-kira-playground-key, x-session-token",
    "access-control-max-age": "600",
    "vary": "Origin",
  });
}

function json(data: unknown, status: number, cors: Headers): Response {
  const headers = new Headers(cors);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("x-content-type-options", "nosniff");
  return new Response(JSON.stringify(data), { status, headers });
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  if (requestWindows.size > 1000) {
    for (const [key, value] of requestWindows) { if (value.resetAt <= now) requestWindows.delete(key); }
  }
  const current = requestWindows.get(ip);
  if (!current || current.resetAt <= now) { requestWindows.set(ip, { count: 1, resetAt: now + WINDOW_MS }); return false; }
  current.count += 1;
  return current.count > MAX_REQUESTS_PER_WINDOW;
}

function containsContactDetails(value: string): boolean {
  return hasPiiRisk(value);
}

function hasTextualEvidence(evidence: string, sourceText: string): boolean {
  const stopWords = new Set(["yang", "dan", "di", "ke", "dari", "itu", "ini", "atau", "agar", "untuk", "pada", "dengan", "setelah", "setiap", "juga", "adalah", "sebagai", "tentang", "paragraf", "kalimat", "bukti", "jawaban", "saya", "aku", "menurut"]);
  const tokens = (value: string) => value.toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim().split(/\s+/)
    .filter((word) => word.length > 2 && !stopWords.has(word));
  const evidenceTokens = tokens(evidence);
  if (evidenceTokens.length < 3) return false;
  const evidenceTextNormalized = evidenceTokens.join(" ");
  const sourceParts = sourceText.split(/[.!?;]+/);
  return sourceParts.some((part) => {
    const sourceTokens = tokens(part);
    for (let i = 0; i <= sourceTokens.length - 3; i++) {
      const phrase = sourceTokens.slice(i, i + 3).join(" ");
      if ((` ${evidenceTextNormalized} `).includes(` ${phrase} `)) return true;
    }
    return false;
  });
}

async function readJson(request: Request): Promise<any> {
  const raw = await request.text();
  if (raw.length > 12_000) throw new Error("too_large");
  return JSON.parse(raw);
}

function getIp(request: Request) { return request.headers.get("cf-connecting-ip") ?? "unknown"; }

async function handlePlayground(request: Request, env: Env, cors: Headers): Promise<Response> {
  if (!env.PLAYGROUND_ACCESS_CODE) return json({ error: "Kode akses belum dikonfigurasi pada Worker." }, 503, cors);
  const suppliedCode = request.headers.get("x-kira-playground-key") ?? "";
  if (!safeEqual(suppliedCode, env.PLAYGROUND_ACCESS_CODE)) return json({ error: "Kode akses penguji tidak sesuai." }, 401, cors);
  if (isRateLimited(getIp(request))) return json({ error: "Terlalu banyak percobaan. Tunggu sebentar sebelum mencoba lagi." }, 429, cors);

  let body: { ageBand?: unknown; message?: unknown; history?: unknown };
  try { body = await readJson(request); } catch (e: any) {
    if (e?.message === "too_large") return json({ error: "Pesan terlalu besar." }, 413, cors);
    return json({ error: "Format permintaan tidak valid." }, 400, cors);
  }

  const ageBand = body.ageBand;
  const message = body.message;
  const history = body.history;
  if (ageBand !== "SD" && ageBand !== "SMP") return json({ error: "Pilih jenjang SD atau SMP." }, 400, cors);
  if (typeof message !== "string" || !message.trim() || message.length > 1200) return json({ error: "Pesan wajib diisi dan maksimal 1.200 karakter." }, 400, cors);
  if (containsContactDetails(message)) return json({ error: "Sepertinya pesan memuat alamat email atau nomor telepon. Hapus informasi kontak pribadi sebelum mengirim." }, 400, cors);

  const safeHistory = Array.isArray(history)
    ? history.slice(-6).filter((item): item is { role: "user" | "assistant"; content: string } =>
        !!item && typeof item === "object"
        && ((item as any).role === "user" || (item as any).role === "assistant")
        && typeof (item as any).content === "string"
        && (item as any).content.length <= 1200
        && !containsContactDetails((item as any).content))
    : [];

  try {
    const result = await env.AI.run(MODEL, {
      messages: buildKiraMessages(ageBand as "SD" | "SMP", safeHistory, message),
      max_completion_tokens: 280,
      temperature: 0.55,
      chat_template_kwargs: { enable_thinking: false },
    });
    const aiResult = result as { response?: unknown; choices?: Array<{ message?: { content?: unknown } }> };
    const choiceContent = aiResult.choices?.[0]?.message?.content;
    const output = typeof choiceContent === "string" && choiceContent.trim() ? choiceContent : aiResult.response;
    if (typeof output !== "string" || !output.trim()) return json({ error: "KIRA belum menghasilkan respons yang bisa ditampilkan. Coba ulangi." }, 502, cors);
    return json({ response: output.trim(), model: MODEL }, 200, cors);
  } catch {
    return json({ error: "Layanan AI sedang tidak tersedia. Coba lagi beberapa saat." }, 502, cors);
  }
}

async function handleCoachRespond(request: Request, env: Env, cors: Headers): Promise<Response> {
  if (isRateLimited(getIp(request))) return json({ error: "Terlalu banyak pesan dalam waktu singkat. Tunggu sebentar sebelum mencoba lagi." }, 429, cors);

  let body: { ageBand?: unknown; message?: unknown; history?: unknown };
  try { body = await readJson(request); } catch (e: any) {
    if (e?.message === "too_large") return json({ error: "Percakapan terlalu besar. Mulai percakapan baru." }, 413, cors);
    return json({ error: "Format pesan tidak valid." }, 400, cors);
  }

  const ageBand = body.ageBand;
  const message = body.message;
  if (ageBand !== "SD" && ageBand !== "SMP") return json({ error: "Pilih jenjang SD atau SMP." }, 400, cors);
  if (typeof message !== "string" || !message.trim() || message.length > 1200) return json({ error: "Pesan wajib diisi dan maksimal 1.200 karakter." }, 400, cors);
  if (containsContactDetails(message)) return json({ error: "Hapus informasi pribadi seperti alamat email atau nomor telepon sebelum mengirim." }, 400, cors);

  const safeHistory = Array.isArray(body.history)
    ? body.history.slice(-6).filter((item): item is { role: "user" | "assistant"; content: string } =>
        !!item && typeof item === "object"
        && ((item as any).role === "user" || (item as any).role === "assistant")
        && typeof (item as any).content === "string"
        && (item as any).content.length <= 1200
        && !containsContactDetails((item as any).content))
    : [];

  try {
    const result = await env.AI.run(MODEL, {
      messages: buildKiraMessages(ageBand as "SD" | "SMP", safeHistory, message),
      max_completion_tokens: 320,
      temperature: 0.5,
      chat_template_kwargs: { enable_thinking: false },
    });
    const aiResult = result as { response?: unknown; choices?: Array<{ message?: { content?: unknown } }> };
    const choiceContent = aiResult.choices?.[0]?.message?.content;
    const output = typeof choiceContent === "string" && choiceContent.trim() ? choiceContent : aiResult.response;
    if (typeof output !== "string" || !output.trim()) return json({ error: "KIRA belum menghasilkan respons. Coba kirim ulang." }, 502, cors);
    return json({ response: output.trim(), model: MODEL }, 200, cors);
  } catch {
    return json({ error: "KIRA sedang sulit terhubung. Pesanmu belum terkirim, coba lagi sebentar." }, 502, cors);
  }
}

async function handleStartSession(request: Request, env: Env, cors: Headers): Promise<Response> {
  if (!env.DB) return json({ error: "DB belum dikonfigurasi." }, 503, cors);
  if (isRateLimited(getIp(request))) return json({ error: "Terlalu banyak percobaan. Coba sebentar lagi." }, 429, cors);
  let body: any;
  try { body = await readJson(request); } catch { return json({ error: "Format permintaan tidak valid." }, 400, cors); }
  const child_id = typeof body?.child_id === "string" ? body.child_id.trim() : "";
  const subject = typeof body?.subject === "string" ? body.subject.trim() : "";
  const competency_id = typeof body?.competency_id === "string" ? body.competency_id.trim() : "";
  const mode = body?.mode === "practice" ? "practice" : "learn";
  if (!child_id || child_id.length > 80) return json({ error: "child_id wajib." }, 400, cors);
  if (!competency_id) return json({ error: "competency_id wajib." }, 400, cors);
  await cleanupConversationTurns(env.DB);
  const result = await createSession(env.DB, child_id, subject, competency_id, mode);
  if ("error" in result) return json({ error: result.error }, result.status, cors);
  return json(result.body, 201, cors);
}

async function handleRestoreSession(request: Request, env: Env, cors: Headers): Promise<Response> {
  if (!env.DB) return json({ error: "DB belum dikonfigurasi." }, 503, cors);
  if (isRateLimited(`restore:${getIp(request)}`)) return json({ error: "Terlalu banyak permintaan pemulihan. Tunggu sebentar sebelum mencoba lagi." }, 429, cors);
  const url = new URL(request.url);
  const child_id = (url.searchParams.get("child_id") || "").trim();
  const session_token = request.headers.get("x-session-token") || "";
  if (!child_id || child_id.length > 80) return json({ error: "child_id wajib." }, 400, cors);
  if (!session_token || session_token.length > 200) return json({ error: "Token sesi wajib untuk memulihkan latihan." }, 401, cors);
  const tokenHash = await sha256Hex(session_token);
  const session = await env.DB.prepare(`SELECT * FROM learning_sessions
    WHERE child_id=?1 AND session_token_hash=?2 AND status='active'
    ORDER BY created_at DESC LIMIT 1`).bind(child_id, tokenHash).first<any>();
  if (!session) return json({ error: "Sesi aktif tidak ditemukan atau token tidak cocok." }, 404, cors);
  const turns = await getRecentTurns(env.DB, session.id, 60);
  const evidence = await getEvidenceBySession(env.DB, session.id);
  const competency = getCompetency(String(session.competency_id));
  if (!competency) return json({ error: "Kompetensi sesi tidak ditemukan." }, 500, cors);
  const restored = buildSessionRestorePayload(session as any, turns, evidence, competency as any);
  if (!restored.recoverable) return json({ recoverable: false, message: restored.reason }, 409, cors);
  return json(restored, 200, cors);
}

export async function handleSessionMessage(request: Request, env: Env, cors: Headers, sessionId: string): Promise<Response> {
  if (!env.DB) return json({ error: "DB belum dikonfigurasi." }, 503, cors);
  if (isRateLimited(getIp(request))) return json({ error: "Terlalu banyak percobaan. Coba sebentar lagi." }, 429, cors);
  let body: any;
  try { body = await readJson(request); } catch { return json({ error: "Format permintaan tidak valid." }, 400, cors); }
  const child_id = typeof body?.child_id === "string" ? body.child_id.trim() : "";
  const session_token = typeof body?.session_token === "string" ? body.session_token : (request.headers.get("x-session-token") ?? "");
  const rawMessage = typeof body?.message === "string" ? body.message.trim() : "";
  const selected_option = typeof body?.selected_option === "string" ? body.selected_option.trim().toUpperCase() : "";
  const selected_options = Array.isArray(body?.selected_options) ? body.selected_options.filter((v: unknown) => typeof v === "string").map((v: string) => v.trim().toUpperCase()) : null;
  const true_false_answers = (body?.true_false_answers && typeof body.true_false_answers === "object" && !Array.isArray(body.true_false_answers))
    ? body.true_false_answers as Record<string, unknown> : null;
  const text_answer = typeof body?.text_answer === "string" ? body.text_answer.trim() : "";
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  const matching_answer = (body?.matching_answer && typeof body.matching_answer === "object" && !Array.isArray(body.matching_answer))
    ? Object.fromEntries(Object.entries(body.matching_answer).map(([k,v]) => [String(k), String(v).trim().toUpperCase()]))
    : null;
  const message = selected_options
    ? `Pilihan saya: ${selected_options.join(", ")}${reason ? `. Alasan: ${reason}` : ""}`
    : (true_false_answers
      ? `Pernyataan: ${Object.entries(true_false_answers).map(([k,v])=>`${k}=${String(v)}`).join(", ")}`
      : (text_answer ? `Jawaban singkat: ${text_answer}` : (selected_option
        ? `Pilihan saya: ${selected_option}${reason ? `. Alasan: ${reason}` : ""}${rawMessage ? `. Catatan: ${rawMessage}` : ""}`
        : (matching_answer
          ? `Jawaban jodohkan: ${Object.entries(matching_answer).map(([k,v])=>`${k}-${v}`).join(', ')}${reason ? `. Alasan: ${reason}` : ''}${rawMessage ? `. Catatan: ${rawMessage}` : ''}`
          : rawMessage))));
  const activity_id = typeof body?.activity_id === "string" ? body.activity_id.trim() : undefined;
  const submission_id = typeof body?.submission_id === "string" ? body.submission_id.trim() : "";
  if (!child_id) return json({ error: "child_id wajib." }, 400, cors);
  if (!session_token) return json({ error: "session_token wajib." }, 400, cors);
  if (!submission_id) return json({ error: "submission_id wajib." }, 400, cors);
  if (submission_id.length > 120) return json({ error: "submission_id tidak valid." }, 400, cors);
  if (!message || message.length > 1200) return json({ error: "message wajib dan maksimal 1.200 karakter." }, 400, cors);
  if (containsContactDetails(message)) return json({ error: "Hapus informasi kontak pribadi sebelum mengirim." }, 400, cors);

  const auth = await requireSession(env.DB, sessionId, child_id, session_token);
  if (!auth.session) return json({ error: auth.error }, auth.status, cors);
  const session = auth.session;
  const competency = getCompetency(session.competency_id);
  if (!competency) return json({ error: "Kompetensi sesi tidak ditemukan." }, 500, cors);

  const recentTurns = await getRecentTurns(env.DB, session.id, 10);
  const evidence = await getEvidenceBySession(env.DB, session.id);
  const practiceItemsForValidation: any[] = ((((competency as any).practice_items) || (competency as any).practice_flow?.items) || []) as any[];
  const learnStepsForValidation: any[] = ((competency as any).learn_flow?.steps) || [];
  const learnCheckStepForValidation = learnStepsForValidation.find((step: any) => step.type === "check_understanding");
  const learnCheckForValidation = learnCheckStepForValidation?.activity;
  const guidedStepForValidation = learnStepsForValidation.find((step: any) => step.type === "guided_question");
  const learnStimulusForValidation = learnStepsForValidation.find((step: any) => step.type === "stimulus")?.text || null;
  const guidedActivityId = guidedStepForValidation?.id || "learn_guided";
  const checkActivityId = learnCheckStepForValidation?.id || "learn_check";
  const childTurnsBeforeReply = recentTurns.filter((turn: any) => turn.role === "child").length;

  // Early submission conflict/replay gate (before P0).
  // - Auth/session-child already verified above.
  // - Registered submission (same session+child) + different payload => 409 conflict BEFORE stale-activity P0.
  // - Registered submission (same session+child) + same payload + completed+snapshot => replay 200 (safe post-move retry).
  // - New submission_id => fall through to P0 validation.
  // - Never leak snapshot across session/child.
  if (submission_id) {
    try {
      const maybeReplay = await getSubmission(env.DB, submission_id);
      if (maybeReplay) {
        if (maybeReplay.session_id !== session.id || maybeReplay.child_id !== child_id) {
          return json({ error: "Submission tidak cocok dengan sesi.", code: "conflict" }, 409, cors);
        }
        const replayAnswer = normalizeAnswer(body || {});
        replayAnswer.message = message;
        const replayHash = await computeRequestHash({
          session_id: session.id,
          child_id,
          activity_id: String(maybeReplay.activity_id || ""),
          input_kind: (maybeReplay.input_kind as any) || "state_changing",
          normalized_answer: replayAnswer,
        });
        if (replayHash !== maybeReplay.request_hash) {
          return json({ error: "Submission ID sudah dipakai dengan payload berbeda.", code: "conflict" }, 409, cors);
        }
        if (maybeReplay.status === "completed" && maybeReplay.response_snapshot_json) {
          const snap = parseSnapshot(maybeReplay);
          if (snap) return json(snap, 200, cors);
        }
        // same hash, not completed: fall through to P0 + normal claim/reclaim/202 handling
      }
    } catch (e) {
      // fall through to normal P0 + gate path
      console.error("[kira-api] early replay lookup failed", (e as any)?.message || e);
    }
  }

  // Server-authoritative active activity resolution (P0): never trust client activity_id for selection.
  let activePracticeItem: any = null;
  let activeActivity: any = null;
  let resolvedActiveActivityId: string | null = null;
  if (session.stage === "practice") {
    const resolvedPractice = resolveServerPracticeActivity({ practiceItems: practiceItemsForValidation, evidence });
    activePracticeItem = resolvedPractice.item;
    activeActivity = resolvedPractice.activity;
    resolvedActiveActivityId = String(resolvedPractice.activityId || "").trim() || null;
    if (!resolvedActiveActivityId || !activeActivity) {
      return json({ error: "Aktivitas latihan tidak dapat dipulihkan. Muat ulang sesi agar soal dan konteks kembali sinkron." }, 409, cors);
    }
    const practiceMatch = validateClientActivityId({ clientActivityId: activity_id, serverActivityId: resolvedActiveActivityId, allowMissing: false });
    if (!practiceMatch.ok) {
      return json({ error: "Aktivitas tidak cocok dengan sesi ini. Muat ulang sesi agar soal dan konteks kembali sinkron." }, 409, cors);
    }
  } else if (session.stage === "learn" || session.stage === "diagnose") {
    const resolvedLearn = resolveServerLearnActivity({
      learnFlow: (competency as any).learn_flow,
      diagnosis: (competency as any).diagnosis,
      evidence,
      childTurnsCount: childTurnsBeforeReply,
    });
    activeActivity = resolvedLearn.activity;
    resolvedActiveActivityId = String(resolvedLearn.activityId || "").trim() || null;
    if (!resolvedActiveActivityId || !activeActivity) {
      return json({ error: "Aktivitas belajar tidak dapat dipulihkan. Muat ulang sesi agar soal dan konteks kembali sinkron." }, 409, cors);
    }
    const learnMatch = validateClientActivityId({ clientActivityId: activity_id, serverActivityId: resolvedActiveActivityId, allowMissing: false });
    if (!learnMatch.ok) {
      return json({ error: "Aktivitas belajar sudah berubah. Muat ulang sesi agar soal dan konteks kembali sinkron." }, 409, cors);
    }
  } else {
    activeActivity = (competency as any)?.diagnosis?.activity || null;
    resolvedActiveActivityId = String((activeActivity as any)?.activity_id || "").trim() || null;
  }
  const diagActivity = activeActivity || (competency as any)?.diagnosis?.activity;
  const evidenceByIndicator: Record<string, any[]> = {};
  for (const ev of evidence) { (evidenceByIndicator[ev.indicator_id] ||= []).push(ev); }
  const mastery = aggregateMastery(child_id, session.competency_id, competency as any, evidenceByIndicator);
  const memory = { last_evidence: evidence[evidence.length - 1] || null };

  // --- A5.11a submission gate (before any learning-state writes) ---
  // Hash/lookup first so completed replay can return without metadata bootstrap writes.
  const normalizedAnswer = normalizeAnswer(body || {});
  normalizedAnswer.message = message;
  const earlyStructuredIssue = getStructuredInputIssue(activeActivity, body || {});
  const earlyInputKind = earlyStructuredIssue ? "invalid_input" : "state_changing";
  const expectedStateVersion = Number((session as any).state_version ?? 0);
  const requestHash = await computeRequestHash({
    session_id: session.id,
    child_id,
    activity_id: String(resolvedActiveActivityId || ""),
    input_kind: earlyInputKind,
    normalized_answer: normalizedAnswer,
  });
  let existingSubmission: any = null;
  try {
    existingSubmission = await getSubmission(env.DB, submission_id);
  } catch (e) {
    console.error("[kira-api] submission lookup failed", (e as any)?.message || e);
    return json({ error: "Layanan idempotensi belum siap. Coba lagi.", code: "submission_store_unavailable" }, 503, cors);
  }
  if (existingSubmission) {
    if (existingSubmission.session_id !== session.id || existingSubmission.child_id !== child_id) {
      return json({ error: "Submission tidak cocok dengan sesi.", code: "conflict" }, 409, cors);
    }
    // Replay safety: if session moved on, recompute hash against stored submission activity_id.
    let effectiveHash = requestHash;
    if (existingSubmission.request_hash !== requestHash && existingSubmission.activity_id && existingSubmission.activity_id !== String(resolvedActiveActivityId || "")) {
      effectiveHash = await computeRequestHash({
        session_id: session.id,
        child_id,
        activity_id: String(existingSubmission.activity_id),
        input_kind: (existingSubmission.input_kind as any) || earlyInputKind,
        normalized_answer: normalizedAnswer,
      });
    }
    if (existingSubmission.request_hash !== effectiveHash) {
      return json({ error: "Submission ID sudah dipakai dengan payload berbeda.", code: "conflict" }, 409, cors);
    }
    if (existingSubmission.status === "completed") {
      const snap = parseSnapshot(existingSubmission);
      if (snap) return json(snap, 200, cors);
      return json({ error: "Snapshot submission tidak tersedia.", code: "conflict" }, 409, cors);
    }
    // For non-completed existing submissions, do not bypass P0/activity checks.
  }

  // --- A5.11a legacy activity bootstrap (metadata only; no turn/evidence/stage/version bump) ---
  // NULL last_activity_id is not accepted as wildcard by atomic gates. Initialize explicitly when missing.
  // Performed only for non-replay (non-completed) requests.
  if ((session as any).last_activity_id == null) {
    const bootNow = nowIso();
    const boot = await env.DB.prepare(`UPDATE learning_sessions SET last_activity_id=?1, updated_at=?2 WHERE id=?3 AND child_id=?4 AND status='active' AND stage=?5 AND COALESCE(state_version,0)=?6 AND last_activity_id IS NULL`)
      .bind(String(resolvedActiveActivityId || ""), bootNow, session.id, child_id, String(session.stage), Number((session as any).state_version ?? 0))
      .run();
    if ((boot.meta?.changes || 0) < 1) {
      const refreshed = await env.DB.prepare(`SELECT last_activity_id, state_version, stage, status FROM learning_sessions WHERE id=?1 AND child_id=?2`).bind(session.id, child_id).first<any>();
      if (!refreshed || String(refreshed.last_activity_id || "") !== String(resolvedActiveActivityId || "") || String(refreshed.stage||"") !== String(session.stage) || Number(refreshed.state_version ?? 0) !== Number((session as any).state_version ?? 0)) {
        return json({ error: "Kondisi sesi berubah. Muat ulang sesi agar soal dan konteks kembali sinkron.", code: "conflict" }, 409, cors);
      }
    }
    (session as any).last_activity_id = String(resolvedActiveActivityId || "");
  } else if (String((session as any).last_activity_id || "") !== String(resolvedActiveActivityId || "")) {
    return json({ error: "Aktivitas belajar sudah berubah. Muat ulang sesi agar soal dan konteks kembali sinkron.", code: "conflict" }, 409, cors);
  }

  if (existingSubmission) {
    if (existingSubmission.status === "claimed" || existingSubmission.status === "processing") {
      const leaseExp = existingSubmission.lease_expires_at ? Date.parse(existingSubmission.lease_expires_at) : 0;
      if (!leaseExp || leaseExp > Date.now()) {
        return json({ status: "processing", submission_id, retry_after_ms: 1500 }, 202, cors);
      }
      const reclaimed = await reclaimSubmission(env.DB, { submission_id, session_id: session.id, child_id, request_hash: requestHash, owner_token: newOwnerToken(), lease_expires_at: leaseExpiryIso(30000), now: nowIso() });
      if (!reclaimed) {
        const latest = await getSubmission(env.DB, submission_id);
        if (latest?.status === "completed") { const snap = parseSnapshot(latest); if (snap) return json(snap, 200, cors); }
        return json({ status: "processing", submission_id, retry_after_ms: 1500 }, 202, cors);
      }
      existingSubmission = await getSubmission(env.DB, submission_id);
    } else if (existingSubmission.status === "failed_retryable") {
      const reclaimed = await reclaimSubmission(env.DB, { submission_id, session_id: session.id, child_id, request_hash: requestHash, owner_token: newOwnerToken(), lease_expires_at: leaseExpiryIso(30000), now: nowIso() });
      if (!reclaimed) return json({ error: "Submission tidak dapat dipulihkan.", code: "conflict" }, 409, cors);
      existingSubmission = await getSubmission(env.DB, submission_id);
    } else {
      return json({ error: "Submission tidak dapat dieksekusi ulang.", code: "conflict" }, 409, cors);
    }
  } else {
    const owner = newOwnerToken();
    const now = nowIso();
    try {
      await createClaimedSubmission(env.DB, {
        submission_id,
        session_id: session.id,
        child_id,
        activity_id: String(resolvedActiveActivityId || ""),
        request_hash: requestHash,
        input_kind: earlyInputKind,
        status: "claimed",
        owner_token: owner,
        lease_expires_at: leaseExpiryIso(30000),
        attempt_count: 1,
        expected_state_version: expectedStateVersion,
        created_at: now,
        updated_at: now,
      } as any);
      existingSubmission = await getSubmission(env.DB, submission_id);
    } catch (e: any) {
      const raced = await getSubmission(env.DB, submission_id);
      if (!raced) throw e;
      existingSubmission = raced;
      if (existingSubmission.request_hash !== requestHash) return json({ error: "Submission ID sudah dipakai dengan payload berbeda.", code: "conflict" }, 409, cors);
      if (existingSubmission.status === "completed") { const snap = parseSnapshot(existingSubmission); if (snap) return json(snap, 200, cors); }
      return json({ status: "processing", submission_id, retry_after_ms: 1500 }, 202, cors);
    }
  }
  const submissionOwnerToken = String(existingSubmission?.owner_token || "");
  const submissionExpectedVersion = Number(existingSubmission?.expected_state_version ?? expectedStateVersion);
  // From here on: NO direct learning-state writes before atomic finalization.
  // (child turn persisted by finalization)

  // Early deterministic no-op short-circuit (invalid structured input / no-answer) - no AI, no learning-state writes.
  if (earlyInputKind === "invalid_input" || !String(message || "").trim()) {
    const diagCode = !String(message || "").trim() ? "no_answer" : (earlyStructuredIssue || "invalid_input");
    const inputKind = !String(message || "").trim() ? "no_answer" : "invalid_input";
    const replyText = diagCode === "missing_option"
      ? "Pilih salah satu jawaban yang tersedia dulu, ya. Kalau sudah memilih, coba kirim lagi."
      : diagCode === "invalid_option"
      ? "Pilihan itu tidak tersedia. Pilih salah satu jawaban yang ada pada soal, ya."
      : diagCode === "missing_multi_select"
      ? "Pilih satu atau lebih jawaban yang sesuai dulu, ya, lalu kirim lagi."
      : diagCode === "missing_true_false"
      ? "Pilih Benar atau Salah untuk setiap pernyataan dulu, ya, lalu kirim lagi."
      : diagCode === "missing_matching"
      ? "Pasangkan dulu semua pilihan yang tersedia, ya, lalu kirim lagi."
      : diagCode === "no_answer"
      ? "Tulis jawabanmu dulu, ya, lalu kirim lagi."
      : "Tulis jawabanmu pada tempat yang disediakan dulu, ya, lalu kirim lagi.";
    const noopSnapshot: any = {
      session_id: session.id,
      stage: session.stage,
      mode: (session.stage === 'practice' ? 'practice' : 'learn'),
      reply: { reply_text: replyText, next_prompt: null, emotion_label: "neutral", confidence: 0.2, evidence_signal: { indicator_id: (activeActivity as any)?.indicator_id || null, answer_result: "no_answer", reasoning_quality: "none", misconception_tag: null, help_level: "high", evidence_quality: "none", confidence_signal: "low" } },
      current_activity: activeActivity,
      learn_content: null,
      support_material: null,
      guardrail: { usedFallback: true, softFixed: false },
    };
    const noopRes = await finalizeNoOp(env.DB, {
      submission_id,
      session_id: session.id,
      child_id,
      activity_id: String(resolvedActiveActivityId || ""),
      request_hash: requestHash,
      owner_token: submissionOwnerToken,
      expected_state_version: submissionExpectedVersion,
      expected_stage: String(session.stage),
      input_kind: inputKind as any,
      response_snapshot: noopSnapshot,
      diagnostic: { code: diagCode, input_kind: inputKind, activity_id: String(resolvedActiveActivityId || "") },
      now: nowIso(),
    });
    if (!noopRes.ok) return json({ error: noopRes.error, code: noopRes.code }, noopRes.http, cors);
    return json(noopRes.snapshot, 200, cors);
  }

  let modelText = "";
  let aiTimedOut = false;
  try {
    const aiRun = typeof (env as any).__TEST_AI_RUN__ === "function" ? (env as any).__TEST_AI_RUN__.bind(env) : env.AI.run.bind(env.AI);
    const result = await withTimeout(aiRun(MODEL, {
      messages: buildLearningMessages({ competency: competency as any, session, message, recentTurns, mastery, memory, activeActivity }),
      max_completion_tokens: 420,
      temperature: 0.4,
      chat_template_kwargs: { enable_thinking: false },
    } as any), 18_000);
    const aiResult = result as any;
    const choice = aiResult?.choices?.[0]?.message?.content;
    modelText = typeof choice === "string" && choice.trim() ? choice : (typeof aiResult?.response === "string" ? aiResult.response : "");
  } catch (error) {
    aiTimedOut = error instanceof Error && error.message === "operation_timeout";
    modelText = "";
    if (aiTimedOut) console.warn("[kira-api] learning AI timeout; using deterministic fallback", { session_id: session.id, stage: session.stage });
  }

  let candidate = parseTutorJson(modelText);
  if (!candidate && modelText && modelText.trim()) {
    // Model returned plain text (not JSON). Wrap it so guardrails can evaluate/adapt it.
    const plain = modelText.trim().replace(/^["']|["']$/g, "");
    candidate = { reply_text: plain, mode: "guide", question_count: (plain.match(/\?/g) || []).length, evidence_signal: {}, next_stage_suggestion: session.stage, safety_flags: [] };
  }
  const enforced = enforceTutorResponse(candidate || {}, session.stage, message, (competency as any).title || "");
  // enrich evidence with rule-based extraction
  const extracted = extractEvidence(session.subject as any, message, enforced.value.evidence_signal);
  let transfer = validateTransferActivity(competency as any, resolvedActiveActivityId || undefined, message);
  const evidenceSignal = { ...enforced.value.evidence_signal, ...extracted };
  let selectionCorrect: boolean | null = null;
  let selectedOptionLabel: string | null = null;
  // Deterministically reject known detail/trait answers to the open-ended
  // main-idea diagnosis instead of allowing generic AI feedback to soften them.
  if (session.competency_id === "bi_sd4_main_idea" && ["diagnose", "learn"].includes(session.stage) && !selected_option) {
    const mainIdeaCheck = evaluateMainIdeaOpenResponse(message);
    if (mainIdeaCheck) {
      evidenceSignal.answer_result = mainIdeaCheck.answer_result;
      evidenceSignal.reasoning_quality = mainIdeaCheck.reasoning_quality;
      evidenceSignal.evidence_quality = mainIdeaCheck.evidence_quality;
      evidenceSignal.misconception_tag = mainIdeaCheck.misconception_tag;
      evidenceSignal.indicator_id = "I1";
      selectionCorrect = mainIdeaCheck.answer_result === "correct" ? true : (mainIdeaCheck.answer_result === "incorrect" ? false : null);
    }
  }
  // Deterministically check the short guided response against its curated expected answer.
  // A correct value without the requested place name is partial, not incorrect.
  const normalizedShortAnswer = String(message).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9/ ]+/g, " ").replace(/\s+/g, " ").trim();
  const activePromptText = String(activeActivity?.prompt || activeActivity?.context || "").toLowerCase();
  const isMorePiecesComparison = /(lebih banyak|makin banyak|semakin banyak|banyak potongan|banyak bagian)/.test(activePromptText)
    && /(dibagi|potong|bagian)/.test(activePromptText);
  if (isMorePiecesComparison && /^(lebih kecil|makin kecil|semakin kecil|kecil)( karena .+)?$/.test(normalizedShortAnswer)) {
    evidenceSignal.answer_result = "correct";
    evidenceSignal.reasoning_quality = "adequate";
    evidenceSignal.evidence_quality = "adequate";
    evidenceSignal.misconception_tag = null;
    evidenceSignal.indicator_id = activeActivity.indicator_id || evidenceSignal.indicator_id;
  } else if (activeActivity?.type === "guided_prompt" && activeActivity.guided_rubric) {
    const guided = evaluateGuidedResponse({
      message,
      activity: activeActivity,
      subject: session.subject,
      competencyId: session.competency_id,
    });
    if (guided) {
      evidenceSignal.answer_result = guided.answer_result;
      evidenceSignal.reasoning_quality = guided.reasoning_quality;
      evidenceSignal.evidence_quality = guided.evidence_quality;
      evidenceSignal.misconception_tag = guided.misconception_tag;
      selectionCorrect = guided.answer_result === "correct" ? true : (guided.answer_result === "incorrect" ? false : null);
    }
    evidenceSignal.indicator_id = activeActivity.indicator_id || evidenceSignal.indicator_id;
  } else if (activeActivity?.type === "guided_prompt" && activeActivity.expected) {
    const guidedResult = evaluateGuidedExpectedAnswer(message, String(activeActivity.expected));
    if (guidedResult === "correct") {
      evidenceSignal.answer_result = "correct";
      evidenceSignal.reasoning_quality = "adequate";
      evidenceSignal.evidence_quality = "adequate";
      evidenceSignal.misconception_tag = null;
    } else if (guidedResult === "partial") {
      evidenceSignal.answer_result = "partial";
      evidenceSignal.reasoning_quality = "weak";
      evidenceSignal.evidence_quality = "weak";
      evidenceSignal.misconception_tag = null;
    } else if (guidedResult === "incorrect") {
      evidenceSignal.answer_result = "incorrect";
      evidenceSignal.reasoning_quality = "weak";
      evidenceSignal.evidence_quality = "none";
    }
    evidenceSignal.indicator_id = activeActivity.indicator_id || evidenceSignal.indicator_id;
  }
  const learnStimulusText = (((competency as any).learn_flow?.steps) || []).find((step: any) => step.type === "stimulus")?.text || "";
  const quotedPracticeStimulus = String(activePracticeItem?.prompt || "").match(/["â€œ]([^"â€]+)["â€]/)?.[1] || "";
  const evidenceSourceText = session.stage === "practice"
    ? String(quotedPracticeStimulus || activePracticeItem?.prompt || "")
    : String(learnStimulusText || "");
  const evidenceRequired = session.subject === "bahasa_indonesia" && evidenceSourceText.trim().length > 0 && (
    activePracticeItem?.rubric?.requires_text_evidence === true
    || (diagActivity?.ask_reason === true && /bukti|kalimat|teks/i.test(String(diagActivity.reason_prompt || "")))
  );
  const evidenceText = [reason, rawMessage].filter(Boolean).join(" ");
  const evidenceProvided = evidenceRequired && hasTextualEvidence(evidenceText, evidenceSourceText);
  const needsTextEvidence = evidenceRequired && !matching_answer;
  // Input-shape guard: structured activities must provide the expected answer shape.
  // Unevaluable/invalid shape must not become unknown mastery-valid evidence or advance.
  const structuredInputIssue = getStructuredInputIssue(diagActivity, {
    selected_option,
    selected_options,
    true_false_answers,
    matching_answer,
    text_answer,
  });
  const isUnevaluableInputShape = !!structuredInputIssue;
  if (isUnevaluableInputShape) {
    evidenceSignal.answer_result = "unknown";
    evidenceSignal.reasoning_quality = "none";
    evidenceSignal.evidence_quality = "none";
    evidenceSignal.misconception_tag = null;
    evidenceSignal.indicator_id = diagActivity?.indicator_id || activePracticeItem?.indicator_id || evidenceSignal.indicator_id || null;
  } else if (selected_option && diagActivity?.options) {
    const opt = (diagActivity.options || []).find((o: any) => o.id === selected_option);
    if (opt) {
      selectedOptionLabel = String(opt.label || opt.id || selected_option);
      evidenceSignal.indicator_id = diagActivity.indicator_id || evidenceSignal.indicator_id;
      const evaluated = evaluateChoiceReason({
        selectedOption: selected_option,
        correctOption: String(diagActivity.correct_option || ""),
        reason,
        // For Bahasa Indonesia, the separate textual-evidence check is the
        // curated reasoning requirement; do not require a second generic rubric.
        requiresReason: diagActivity.ask_reason === true && !evidenceRequired,
        reasonRubric: diagActivity.reason_rubric || activePracticeItem?.rubric?.reason_rubric || [],
        subject: session.subject,
        competencyId: session.competency_id,
        prompt: [diagActivity.prompt, diagActivity.context, ...(diagActivity.options || []).map((option: any) => option.label)].filter(Boolean).join(" ") || String(activePracticeItem?.prompt || ""),
      });
      // Log only decision metadata; never log the child's answer or free-text reason.
      console.info("[kira-api] choice evaluation", {
        competency_id: session.competency_id,
        activity_id: activity_id || null,
        subject: session.subject,
        requires_reason: diagActivity.ask_reason === true && !evidenceRequired,
        reason_present: !!reason.trim(),
        reason_length: reason.trim().length,
        fraction_competency_match: session.competency_id === "math_sd4_fractions_meaning_compare",
        selected_matches_key: selected_option === String(diagActivity.correct_option || ""),
        answer_result: evaluated.answer_result,
        reasoning_quality: evaluated.reasoning_quality,
      });
      evidenceSignal.answer_result = evaluated.answer_result;
      evidenceSignal.reasoning_quality = evaluated.reasoning_quality;
      evidenceSignal.evidence_quality = evaluated.reasoning_quality === "adequate" ? "adequate" : "none";
      evidenceSignal.misconception_tag = evaluated.misconception_tag
        || (selected_option !== diagActivity.correct_option ? (diagActivity.misconception_map || {})[selected_option] : null);
      selectionCorrect = selected_option === String(diagActivity.correct_option || "");
      // Missing evidence can downgrade a correct answer, but must never turn
      // an incorrect selected option into a merely partial answer.
      evidenceSignal.answer_result = applyTextEvidenceRequirement(
        evidenceSignal.answer_result,
        needsTextEvidence,
        evidenceProvided,
      );
      if (needsTextEvidence && !evidenceProvided && evidenceSignal.answer_result === "partial") {
        evidenceSignal.reasoning_quality = "weak";
        evidenceSignal.evidence_quality = "none";
        evidenceSignal.misconception_tag = "jawaban_tanpa_bukti";
      }
    }
  } else if (needsTextEvidence && !evidenceProvided) {
    evidenceSignal.indicator_id = diagActivity?.indicator_id || activePracticeItem?.indicator_id || evidenceSignal.indicator_id;
    // Missing textual evidence is a completeness issue only for a response
    // already considered correct or partial; never soften an incorrect result.
    if (evidenceSignal.answer_result === "correct" || evidenceSignal.answer_result === "partial") {
      evidenceSignal.answer_result = "partial";
      evidenceSignal.reasoning_quality = evidenceText ? "weak" : "none";
      evidenceSignal.evidence_quality = "none";
      evidenceSignal.misconception_tag = "jawaban_tanpa_bukti";
    }
  } else if (selected_options && diagActivity?.correct_options) {
    evidenceSignal.indicator_id = diagActivity.indicator_id || evidenceSignal.indicator_id;
    const evaluated = evaluateMultipleSelect(selected_options, diagActivity.correct_options as string[]);
    evidenceSignal.answer_result = evaluated.answer_result;
    evidenceSignal.reasoning_quality = evaluated.reasoning_quality;
    evidenceSignal.evidence_quality = evaluated.evidence_quality;
    evidenceSignal.misconception_tag = evaluated.misconception_tag;
    selectionCorrect = evaluated.answer_result === "correct" ? true : (evaluated.answer_result === "incorrect" ? false : null);
  } else if (true_false_answers && diagActivity?.correct_answers) {
    evidenceSignal.indicator_id = diagActivity.indicator_id || evidenceSignal.indicator_id;
    const evaluated = evaluateTrueFalse(true_false_answers, diagActivity.correct_answers as Record<string, boolean>);
    evidenceSignal.answer_result = evaluated.answer_result;
    evidenceSignal.reasoning_quality = evaluated.reasoning_quality;
    evidenceSignal.evidence_quality = evaluated.evidence_quality;
    evidenceSignal.misconception_tag = evaluated.misconception_tag;
    selectionCorrect = evaluated.answer_result === "correct" ? true : (evaluated.answer_result === "incorrect" ? false : null);
  } else if (text_answer && diagActivity?.accepted_answers) {
    evidenceSignal.indicator_id = diagActivity.indicator_id || evidenceSignal.indicator_id;
    const evaluated = evaluateShortAnswer(text_answer, diagActivity.accepted_answers as string[]);
    evidenceSignal.answer_result = evaluated.answer_result;
    evidenceSignal.reasoning_quality = evaluated.reasoning_quality;
    evidenceSignal.evidence_quality = evaluated.evidence_quality;
    evidenceSignal.misconception_tag = evaluated.misconception_tag;
    selectionCorrect = evaluated.answer_result === "correct" ? true : (evaluated.answer_result === "incorrect" ? false : null);
  } else if (matching_answer && diagActivity?.correct_pairs) {
    evidenceSignal.indicator_id = diagActivity.indicator_id || evidenceSignal.indicator_id;
    const evaluated = evaluateMatchingPairs(matching_answer, diagActivity.correct_pairs as Record<string,string>);
    evidenceSignal.answer_result = evaluated.answer_result;
    evidenceSignal.reasoning_quality = evaluated.reasoning_quality;
    evidenceSignal.evidence_quality = evaluated.evidence_quality;
    evidenceSignal.misconception_tag = evaluated.misconception_tag;
    selectionCorrect = evaluated.answer_result === "correct" ? true : (evaluated.answer_result === "incorrect" ? false : null);
  }
  // Transfer items: evaluate choice+reason semantically (reuse deterministic evaluator), then apply transfer evidence requirements.
  // Avoid hardcoded keyword gates that reject valid paraphrases or accept unrelated answers.
  if (activePracticeItem?.type === "transfer" && activePracticeItem.activity) {
    const transferActivity = activePracticeItem.activity;
    const transferRubric = activePracticeItem.rubric || {};
    const selectedCorrectly = !!selected_option && selected_option === transferActivity.correct_option;
    const transferPrompt = [transferActivity.prompt, transferActivity.context, ...(transferActivity.options || []).map((option: any) => option.label), activePracticeItem.prompt]
      .filter(Boolean).join(" ");

    // For text-evidence-required transfers (BI), the textual evidence check is the curated evidence signal.
    // Do not also require a generic reason rubric; require a reason/evidence attempt.
    const requiresTextEvidence = transferRubric.requires_text_evidence === true;
    const requiresReason = transferRubric.requires_reason === true && !requiresTextEvidence;
    const evaluated = selected_option ? evaluateChoiceReason({
      selectedOption: String(selected_option),
      correctOption: String(transferActivity.correct_option || ""),
      reason: String(reason || ""),
      requiresReason,
      reasonRubric: transferActivity.reason_rubric || activePracticeItem?.rubric?.reason_rubric || [],
      subject: session.subject,
      competencyId: session.competency_id,
      prompt: transferPrompt,
    }) : null;

    let answerResult = evaluated?.answer_result || (selectedCorrectly ? "partial" : "incorrect");
    let reasoningQuality = evaluated?.reasoning_quality || "none";
    let evidenceQuality: "none" | "weak" | "adequate" =
      evaluated?.reasoning_quality === "adequate" ? "adequate" : (evaluated?.reasoning_quality === "weak" ? "weak" : "none");
    let misconceptionTag = evaluated?.misconception_tag
      || (selected_option && selected_option !== transferActivity.correct_option ? (transferActivity.misconception_map || {})[selected_option] : null)
      || null;

    // Text evidence requirement for transfer (e.g. BI quote/support): missing evidence downgrades correct/partial but never softens incorrect.
    if (requiresTextEvidence) {
      const reasonPresent = reason.trim().length > 0;
      // Fallback: accept evidence when reason includes multiple meaningful source tokens (paraphrase-safe) even if 3-gram contiguity misses.
      let evidenceSupported = evidenceProvided;
      if (!evidenceSupported && reasonPresent) {
        const stop = new Set(["yang","dan","di","ke","dari","itu","ini","atau","agar","untuk","pada","dengan","setelah","setiap","juga","adalah","sebagai","tentang","paragraf","kalimat","bukti","jawaban","saya","aku","menurut","karena","jadi","ada","paling","menunjukkan"]);
        const tok = (v: string) => v.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter((w)=>w.length>2 && !stop.has(w));
        const src = new Set(tok(evidenceSourceText));
        const hits = tok(reason).filter((w) => src.has(w));
        evidenceSupported = hits.length >= 3;
      }
      if (!reasonPresent) {
        if (answerResult !== "incorrect") {
          answerResult = "partial";
          reasoningQuality = "none";
          evidenceQuality = "none";
          misconceptionTag = selectedCorrectly ? "jawaban_tanpa_bukti" : misconceptionTag;
        }
      } else if (!evidenceSupported && answerResult !== "incorrect") {
        answerResult = "partial";
        reasoningQuality = "weak";
        evidenceQuality = "none";
        misconceptionTag = selectedCorrectly ? "jawaban_tanpa_bukti" : misconceptionTag;
      } else if (evidenceSupported && answerResult === "correct") {
        evidenceQuality = "adequate";
        reasoningQuality = reasoningQuality === "none" ? "adequate" : reasoningQuality;
      } else if (evidenceSupported && answerResult === "partial" && selectedCorrectly) {
        // evidence present but reason rubric not fully satisfied: keep partial but not "no evidence"
        evidenceQuality = "weak";
      }
    }

    const transferValid = selectedCorrectly && answerResult === "correct" && (!requiresTextEvidence || evidenceProvided);
    transfer = { activity_id: activePracticeItem.id, indicator_id: String(activePracticeItem.indicator_id || transferActivity.indicator_id || "unknown"), valid: transferValid };

    evidenceSignal.answer_result = answerResult;
    evidenceSignal.reasoning_quality = reasoningQuality;
    evidenceSignal.evidence_quality = evidenceQuality;
    evidenceSignal.misconception_tag = misconceptionTag;
    evidenceSignal.indicator_id = activePracticeItem.indicator_id || transferActivity.indicator_id || evidenceSignal.indicator_id;
    selectionCorrect = selected_option ? selectedCorrectly : null;
  }
  const finalResponse = { ...enforced.value, evidence_signal: evidenceSignal };
  const stripOptionsFromText = (text: string) => {
    let t = String(text || "");
    t = t.replace(/(^|\n)\s*[A-C][\.\):\-]\s*[^\n?]{0,80}(?=\n|$)/g, " ");
    t = t.replace(/\s*[A-C][\.\):\-]\s+/g, " ");
    t = t.replace(/\s{2,}/g, " ").replace(/ \n/g, "\n").trim();
    return t;
  };

  let nextActivity: any = null;
  let learnCompleted = false;
  const diag: any = (competency as any).diagnosis;
  if (session.stage === "diagnose" && diag?.follow_up_prompts?.[0]?.activity) {
    const childTurns = recentTurns.filter((t: any) => t.role === "child").length;
    if (childTurns === 0) nextActivity = diag.follow_up_prompts[0].activity;
  } else if ((session.stage === "practice" || session.stage === "focus") && Array.isArray((competency as any).practice_items)) {
    const items = (competency as any).practice_items as any[];
    const activeIndex = items.findIndex((it: any) => it.id === resolvedActiveActivityId);
    const next = activeIndex >= 0 ? items[activeIndex + 1] : items[0];
    if (next?.activity) nextActivity = { ...next.activity, activity_id: next.id, indicator_id: next.indicator_id || next.activity.indicator_id || null, context: next.prompt || null };
    else if (next?.prompt) nextActivity = { type: "free_response", activity_id: next.id, indicator_id: next.indicator_id || null, prompt: next.prompt, ask_reason: true, reason_prompt: "Jelaskan alasanmu atau tunjukkan bukti dari soal/teks." };
  }

  let replyText = finalResponse.reply_text;
  if (learnCompleted) {
    replyText = "Benar, jawabanmu sudah tepat. Tahap Belajar untuk topik ini selesai. Pilih â€œSelesaikan sesiâ€ untuk melihat ringkasan dan langkah berikutnya.";
  }
  const hasStructuredOptions = !!((nextActivity && (nextActivity as any).options) || (diagActivity && (diagActivity as any).options && selected_option));
  if (hasStructuredOptions) {
    const cleaned = stripOptionsFromText(replyText);
    if (cleaned && (cleaned.match(/\?/g) || []).length === 1) replyText = cleaned;
  }
  // In practice, only a trustworthy correct answer may advance. Apply before transition text.
  const earlyPracticeRetryAnchorId = resolvedActiveActivityId;
  if ((session.stage as any) === "practice" && earlyPracticeRetryAnchorId && (evidenceSignal.answer_result === "incorrect" || evidenceSignal.answer_result === "partial" || evidenceSignal.answer_result === "unknown" || evidenceSignal.answer_result === "no_answer")) {
    const practiceItemsForStay: any[] = ((((competency as any).practice_items) || (competency as any).practice_flow?.items) || []) as any[];
    const active = practiceItemsForStay.find((item: any) => item.id === earlyPracticeRetryAnchorId);
    if (active?.activity) {
      nextActivity = { ...active.activity, activity_id: active.id, indicator_id: active.indicator_id || active.activity.indicator_id || null, context: active.prompt || null };
    } else if (active?.prompt) {
      nextActivity = { type: "free_response", activity_id: active.id, indicator_id: active.indicator_id || null, prompt: active.prompt, ask_reason: true, reason_prompt: "Coba jelaskan lagi dengan petunjuk yang tersedia." };
    }
  }
  // When moving to a next structured activity, use a deterministic transition so text matches the shown options.
  const transitionAnchorId = resolvedActiveActivityId;
  if (nextActivity && nextActivity.activity_id !== transitionAnchorId) {
    const ar = (finalResponse.evidence_signal as any)?.answer_result;
    const mis = (finalResponse.evidence_signal as any)?.misconception_tag;
    let ack = "Terima kasih sudah mencoba. Sekarang perhatikan aktivitas yang tampil di bawah.";
    if (ar === "correct") ack = (evidenceSignal.evidence_quality === "adequate" ? "Benar, jawabanmu sudah tepat." : "Jawabanmu benar.") + " Sekarang perhatikan aktivitas berikutnya di bawah.";
    else if (ar === "partial") {
      ack = selectionCorrect === true
        ? "Pilihanmu sudah benar. Sekarang kita lengkapi alasannya pada aktivitas berikutnya di bawah."
        : "Sebagian pemikiranmu sudah tepat. Kita lanjutkan langkah berikutnya pada aktivitas di bawah.";
    }
    else if (mis === "denominator_bigger_means_bigger") ack = "Ingat, jika satu benda utuh dibagi menjadi lebih banyak bagian sama besar, setiap bagiannya justru lebih kecil. Perhatikan aktivitas berikutnya di bawah.";
    else if (mis === "memilih_detail_sebagai_ide_pokok" || mis === "detail_as_main_idea") ack = "Ide pokok mencakup inti seluruh paragraf, bukan hanya satu detail. Perhatikan aktivitas berikutnya di bawah.";
    else if (mis === "trait_guess_instead_of_main_idea") ack = "Cari gagasan yang benar-benar dibahas oleh seluruh kalimat. Perhatikan aktivitas berikutnya di bawah.";
    replyText = ack;
  }

  if (needsTextEvidence && !evidenceProvided) {
    replyText = "Sebelum kita memastikan jawabanmu, tunjukkan satu kalimat dari paragraf yang mendukung pilihanmu. Kalimat mana yang kamu pilih?";
  }

  // Make the evaluation status explicit while preserving the tutor's activity-grounded
  // explanation and next step.
  const feedbackResult = String(evidenceSignal.answer_result || "unknown");
  if (isUnevaluableInputShape) {
    replyText = structuredInputIssue === "missing_option"
      ? "Pilih salah satu jawaban yang tersedia dulu, ya. Kalau sudah memilih, coba kirim lagi."
      : structuredInputIssue === "invalid_option"
      ? "Pilihan itu tidak tersedia. Pilih salah satu jawaban yang ada pada soal, ya."
      : structuredInputIssue === "missing_multi_select"
      ? "Pilih satu atau lebih jawaban yang sesuai dulu, ya, lalu kirim lagi."
      : structuredInputIssue === "missing_true_false"
      ? "Pilih Benar atau Salah untuk setiap pernyataan dulu, ya, lalu kirim lagi."
      : structuredInputIssue === "missing_matching"
      ? "Pasangkan dulu semua pilihan yang tersedia, ya, lalu kirim lagi."
      : "Tulis jawabanmu pada tempat yang disediakan dulu, ya, lalu kirim lagi.";
  } else {
    const alreadyPrefixed = /^(benar|sudah tepat|tepat|jawabanmu benar|sebagian|hampir|belum lengkap|pilihanmu sudah benar|belum tepat|belum benar|coba lagi)/i.test(replyText.trim());
    const prefix = buildAnswerResultPrefix({
      answerResult: feedbackResult,
      selectionCorrect,
      evidenceAdequate: evidenceSignal.evidence_quality === "adequate",
      selectedOptionId: selected_option || null,
    });
    if (!alreadyPrefixed && prefix) replyText = prefix + replyText;
  }

  // Detect difficulty and attach curated support material (no AI-generated content)
  const msgLower = (message || '').toLowerCase();
  const supportCfg: any = (competency as any).support_material || null;
  const showsDifficulty = !!supportCfg && ((supportCfg.trigger || ['sulit','bingung','tidak paham','gak paham','nggak paham','belum paham']).some((t: string) => msgLower.includes(t)));
  const support_material = showsDifficulty ? {
    explanation: supportCfg.explanation || null,
    example: supportCfg.example || null,
    visual: supportCfg.visual || null,
    media: supportCfg.media || null,
    prompt_hint: supportCfg.prompt_hint || null,
  } : null;
  const finalOut = { ...finalResponse, reply_text: replyText };

  const childTurnsCount = recentTurns.filter((t: any) => t.role === "child").length;
  const prevStage = session.stage as any;
  const activePracticeIndexForStage = practiceItemsForValidation.findIndex((item: any) => item.id === resolvedActiveActivityId);
  const hasMorePractice = session.stage === "practice" && activePracticeIndexForStage >= 0 && activePracticeIndexForStage < practiceItemsForValidation.length - 1;
  let nextStage = decideNextStage(session.stage as any, finalOut.evidence_signal, childTurnsCount, message, hasMorePractice);
  if (nextStage === "progress") nextStage = session.stage as any; // progress handled by learn-completion/summary path only; do not pre-write
  // stage update deferred to atomic finalization

  // Only a trustworthy correct result may advance practice.
  // Incorrect/partial retry; unknown/no_answer are unevaluable and must not advance.
  const finalOutNeedsRetry = (result: string) => result === "incorrect" || result === "partial";
  const finalOutShouldStayOnSameActivity = (result: string) =>
    result === "incorrect" || result === "partial" || result === "unknown" || result === "no_answer";
  // Mode-aware activity selection (Belajar vs Latihan)
  const dbSessionStage = String(session.stage); // expected-stage snapshot before any in-memory transition mutation
  const learnFlow: any = (competency as any).learn_flow;
  const practiceItems: any[] = ((((competency as any).practice_items) || (competency as any).practice_flow?.items) || []) as any[];
  const diagAct: any = (competency as any).diagnosis;
  if ((session.stage as any) === 'learn' || (session.stage as any) === 'diagnose') {
    const check = (learnFlow?.steps || []).find((s:any)=>s.type==='check_understanding');
    const checkId = check?.id || "learn_check";
    const guidedIsActive = activeActivity?.type === "guided_prompt";
    const checkWasAnsweredCorrectly = activeActivity?.activity_id === checkId && evidenceSignal.answer_result === "correct";
    if (checkWasAnsweredCorrectly) {
      learnCompleted = true;
      finalOut.reply_text = buildLearnCompletionReply();
      // A correct final understanding check completes the Belajar flow.
      // Do not return the same check activity, which caused an endless repeat loop.
      nextStage = "progress";
      (session as any).stage = "progress";
      nextActivity = null;
    } else if (guidedIsActive && evidenceSignal.answer_result === "correct" && check?.activity) {
      nextActivity = { ...check.activity, activity_id: checkId, indicator_id: check.indicator_id || check.activity.indicator_id || null };
    } else if (activeActivity?.activity_id) {
      // Keep the exact active learning prompt visible until its answer is correct.
      // This also prevents the UI from clearing the question after a partial response.
      nextActivity = activeActivity;
    } else if (check?.activity) {
      nextActivity = { ...check.activity, activity_id: checkId, indicator_id: check.indicator_id || check.activity.indicator_id || null };
    }
  } else if ((session.stage as any) === 'practice') {
    if (prevStage !== 'practice') {
      const firstPractice = practiceItems[0];
      nextActivity = firstPractice?.activity
        ? { ...firstPractice.activity, activity_id: firstPractice.id, indicator_id: firstPractice.indicator_id || firstPractice.activity.indicator_id || null, context: firstPractice.prompt || null }
        : (firstPractice?.prompt ? { type: "free_response", activity_id: firstPractice.id, indicator_id: firstPractice.indicator_id || null, prompt: firstPractice.prompt, ask_reason: true, reason_prompt: "Jelaskan alasanmu atau tunjukkan bukti dari soal/teks." } : nextActivity);
    } else if (!nextActivity) {
      const activeIndex = practiceItems.findIndex((it: any) => it.id === resolvedActiveActivityId);
      const next = activeIndex >= 0 ? practiceItems[activeIndex + 1] : practiceItems[0];
      nextActivity = next?.activity
        ? { ...next.activity, activity_id: next.id, indicator_id: next.indicator_id || next.activity.indicator_id || null, context: next.prompt || null }
        : (next?.prompt ? { type: "free_response", activity_id: next.id, indicator_id: next.indicator_id || null, prompt: next.prompt, ask_reason: true, reason_prompt: "Jelaskan alasanmu atau tunjukkan bukti dari soal/teks." } : null);
    }
  }
  // In practice, only a trustworthy correct answer may advance.
  // Incorrect/partial stay for retry; unknown/no_answer stay but are not scored as mastery-valid.
  const practiceRetryAnchorId = resolvedActiveActivityId;
  if ((session.stage as any) === 'practice' && practiceRetryAnchorId && finalOutShouldStayOnSameActivity(evidenceSignal.answer_result)) {
    const active = practiceItems.find((item: any) => item.id === practiceRetryAnchorId);
    if (active?.activity) {
      nextActivity = { ...active.activity, activity_id: active.id, indicator_id: active.indicator_id || active.activity.indicator_id || null, context: active.prompt || null };
    } else if (active?.prompt) {
      nextActivity = { type: "free_response", activity_id: active.id, indicator_id: active.indicator_id || null, prompt: active.prompt, ask_reason: true, reason_prompt: "Coba jelaskan lagi dengan petunjuk yang tersedia." };
    }
  }
  let learnContentOut: any = null;
  if ((session.stage as any) === 'learn') {
    const steps = learnFlow?.steps || [];
    const stimulus = steps.find((s:any)=>s.type==='stimulus');
    const modeling = steps.find((s:any)=>s.type==='modeling');
    learnContentOut = { objective: learnFlow?.objective || (competency as any).title, stimulus: stimulus?.text || null, visual: stimulus?.visual || null, media: stimulus?.media || null, modeling: modeling?.text || null };
  }
  if (prevStage !== (session.stage as any) && (session.stage as any) === 'practice' && nextActivity?.options) {
    finalOut.reply_text = (finalOut.reply_text && finalOut.reply_text.includes('?'))
      ? finalOut.reply_text
      : ("Sekarang masuk mode Latihan. " + ((nextActivity as any).prompt || "Coba soal ini ya."));
  }

  // The visible activity may advance after this answer. Never leave feedback that asks
  // about the previous item beside a different question in the UI.
  const nextActivityPrompt = String(nextActivity?.prompt || nextActivity?.context || "").trim();
  const answerResult = finalOut.evidence_signal?.answer_result;
  const activityControl = resolveResponseActivityControl({
    clientActivityId: activity_id || null,
    resolvedActiveActivityId,
    nextActivityId: nextActivity?.activity_id || null,
    answerResult,
  });
  const activityChanged = activityControl.activityChanged;
  const competencyFeedback: Record<string, string> = {
    math_sd4_fractions_meaning_compare: "Kamu sedang membandingkan ukuran bagian dari satu benda utuh yang sama.",
    math_sd4_place_value_10000: "Ingat, nilai sebuah digit ditentukan oleh posisinya dalam bilangan.",
    bi_sd4_main_idea: "Ide pokok perlu mencakup hal yang dibahas oleh seluruh paragraf, bukan hanya satu detail.",
    bi_sd4_sequence_events: "Urutan peristiwa perlu mengikuti petunjuk waktu dan hubungan antarperistiwa dalam teks.",
  };
  const conceptFeedback = isCompetencyPrompt(session.competency_id, nextActivityPrompt)
    ? (competencyFeedback[session.competency_id] || "Perhatikan kembali petunjuk pada aktivitas ini.")
    : "Jawabanmu sudah sesuai dengan informasi pada soal. Perhatikan aktivitas berikutnya di bawah.";
  const sameActivityNeedsRetry = activityControl.sameActivityNeedsRetry;
  if (activityChanged && nextActivityPrompt) {
    const transitionAck = answerResult === "correct"
      ? (finalOut.evidence_signal?.evidence_quality === "adequate" ? "Tepat. " : "Jawabanmu benar. ") + conceptFeedback + " Aktivitas berikutnya sudah tampil di bawah."
      : answerResult === "partial"
        ? buildPartialFeedback({
            competencyId: session.competency_id,
            misconceptionTag: evidenceSignal.misconception_tag,
            activityPrompt: nextActivityPrompt,
            answerText: message,
            evidenceRequired,
            evidenceProvided,
            selectionCorrect,
          }) + " Aktivitas berikutnya sudah tampil di bawah."
        : evidenceSignal.misconception_tag === "detail_as_main_idea"
          ? "Belum tepat. Jawabanmu menyebut satu kegiatan, sedangkan ide pokok harus merangkum inti seluruh paragraf. Perhatikan apa yang sama dari semua kalimat."
          : evidenceSignal.misconception_tag === "trait_guess_instead_of_main_idea"
            ? "Belum tepat. Sifat tokoh belum menunjukkan ide pokok. Cari kegiatan atau hal yang dibahas oleh seluruh kalimat."
            : (selected_option ? `Pilihan ${selected_option} belum tepat.` : "Belum tepat.") + " Kita lanjut ke aktivitas berikutnya yang tampil di bawah.";
    finalOut.reply_text = transitionAck;
  } else if (sameActivityNeedsRetry) {
    if (answerResult === "partial") {
      finalOut.reply_text = buildPartialFeedback({
        competencyId: session.competency_id,
        misconceptionTag: evidenceSignal.misconception_tag,
        activityPrompt: nextActivityPrompt,
        answerText: message,
        evidenceRequired,
        evidenceProvided,
        selectionCorrect,
      });
    } else {
      const misconceptionHints: Record<string, string> = {
        denominator_bigger_means_bigger: "Angka penyebut menunjukkan banyaknya bagian sama besar. Jika jumlah bagian bertambah, ukuran setiap bagian justru mengecil. Coba jelaskan hubungan jumlah bagian dan ukuran satu potong.",
        fraction_numerator_denominator_inverted: "Kamu sudah memahami bahwa satu bagian berasal dari empat bagian sama besar. Yang perlu diperbaiki adalah urutan penulisannya: angka 1 menunjukkan satu bagian, sedangkan angka 4 menunjukkan jumlah seluruh bagian. Jadi, satu bagian ditulis 1/4. Coba jelaskan arti angka 1 dan 4 pada pecahan itu.",
        fraction_count_not_unit_part: "Kamu sudah menangkap bahwa kue dibagi menjadi empat bagian. Pertanyaannya meminta nilai satu potong, bukan jumlah seluruh bagian. Bagaimana menuliskan satu bagian dari empat bagian sama besar?",
        fraction_wrong_part_count: "Kamu sudah memperhatikan jumlah potongan, tetapi pada soal ini kue dibagi menjadi empat bagian sama besar, bukan dua. Jika diambil satu potong, bagaimana menuliskan satu bagian dari empat?",

        digit_value_equals_digit: "Jangan berhenti pada angka 2 saja. Perhatikan posisi angka 2 pada bilangan 4.271: posisi itu menentukan nilainya.",
        tens_hundreds_confusion: "Perhatikan kembali posisi digit yang ditanyakan pada bilangan di soal. Nilainya ditentukan oleh tempat digit itu berada, bukan hanya bentuk angkanya.",
        memilih_detail_sebagai_ide_pokok: "Pilihanmu mungkin menyebut satu kegiatan saja. Cari pilihan yang merangkum semua kegiatan dalam paragraf.",
        detail_as_main_idea: "Jawabanmu menyebut satu kegiatan yang memang ada di teks, tetapi pertanyaannya meminta inti seluruh paragraf. Apa persamaan dari semua kegiatan yang disebutkan?",
        trait_guess_instead_of_main_idea: "Sifat seperti rajin belum cukup untuk menjadi ide pokok. Kembali ke teks: kegiatan apa yang dibahas oleh seluruh kalimat?",
        sequence_reversal: "Pertanyaan menanyakan kegiatan terakhir. Perhatikan penanda waktu di bagian akhir cerita, bukan kegiatan di awal.",
        choosing_first_event: "Periksa kembali kata penanda waktu pada cerita. Pertanyaan menanyakan peristiwa terakhir, bukan kegiatan pertama.",
        choosing_middle_event: "Periksa kalimat setelah peristiwa menuang adonan. Bedakan kegiatan berikutnya dengan kegiatan paling akhir dalam cerita.",
      };
      const currentMisconception = String(answerResult === "incorrect" ? evidenceSignal.misconception_tag || "" : "");
      const retryPrompt = String(activeActivity?.prompt || activeActivity?.context || nextActivityPrompt || "");
      const hasSequenceContext = session.competency_id === "bi_sd4_sequence_events"
        || /setelah|kegiatan terakhir|peristiwa terakhir|urutan|sebelum|sesudah/.test(normalize(retryPrompt));
      const specificHint = misconceptionHints[currentMisconception];
      if (currentMisconception === "sequence_reversal") {
        finalOut.reply_text = buildSequenceRetryReply(retryPrompt);
      } else if (specificHint) {
        finalOut.reply_text = "Belum tepat. " + specificHint;
      } else if (hasSequenceContext) {
        // Deterministic prompt-aware fallback when sequence context is sufficient.
        finalOut.reply_text = buildSequenceRetryReply(retryPrompt);
      } else if (isCompetencyPrompt(session.competency_id, nextActivityPrompt) && session.competency_id === "math_sd4_fractions_meaning_compare") {
        finalOut.reply_text = "Belum tepat. Bayangkan satu benda utuh yang sama dibagi menjadi beberapa bagian sama besar. Jika bagiannya semakin banyak, ukuran tiap bagian menjadi lebih besar atau lebih kecil?";
      } else if (isCompetencyPrompt(session.competency_id, nextActivityPrompt) && session.competency_id === "math_sd4_place_value_10000") {
        finalOut.reply_text = "Belum tepat. Perhatikan posisi digit pada bilangan yang sedang tampil. Digit tersebut berada di tempat ribuan, ratusan, puluhan, atau satuan?";
      } else if (isCompetencyPrompt(session.competency_id, nextActivityPrompt) && session.competency_id === "bi_sd4_main_idea") {
        finalOut.reply_text = "Belum tepat. Bandingkan pilihanmu dengan seluruh kalimat dalam paragraf. Apakah pilihan itu merangkum semuanya atau hanya satu detail?";
      } else if (isCompetencyPrompt(session.competency_id, nextActivityPrompt) && session.competency_id === "bi_sd4_sequence_events") {
        finalOut.reply_text = "Belum tepat. Cocokkan pilihanmu dengan penanda waktu pada teks. Apakah pilihan itu terjadi sebelum atau sesudah peristiwa yang disebut dalam pertanyaan?";
      } else {
        finalOut.reply_text = "Belum tepat. Perhatikan kembali informasi pada soal yang sedang tampil, lalu gunakan data atau petunjuk yang tersedia untuk mencoba lagi.";
      }
    }
  }

  // Escalate by the number of tutor retries since this activity became active.
  // Counting identical strings fails once level-one feedback differs from the base prompt.
  if (!learnCompleted && sameActivityNeedsRetry) {
    // Scope retry counting to the active activity. Transcript transition markers are
    // the primary boundary; evidence fallback uses trailing failed attempts for the
    // same indicator after the last correct result (so a correct transition to a new
    // activity does not leak failures across activities).
    const retryIndicatorId = activeActivity?.indicator_id || diagActivity?.indicator_id || evidenceSignal.indicator_id || null;
    const retryAnchorId = resolvedActiveActivityId;
    const retryDecision = resolveRetryEscalationDecision({
      competencyId: session.competency_id,
      misconceptionTag: evidenceSignal.misconception_tag,
      activityPrompt: String(activeActivity?.prompt || activeActivity?.context || nextActivity?.prompt || nextActivity?.context || ""),
      answerText: message,
      evidenceRequired,
      evidenceProvided,
      recentTurns,
      evidence,
      activeIndicatorId: retryIndicatorId,
      activeActivityId: retryAnchorId,
      checkActivityId,
    });
    console.info("[kira-api] retry escalation", {
      competency_id: session.competency_id,
      activity_id: retryAnchorId,
      active_indicator_id: retryIndicatorId,
      transcript_retry_count: retryDecision.transcriptRetryCount,
      prior_failed_check_attempts: retryDecision.priorFailedCheckAttempts,
      retry_attempt: retryDecision.retryAttempt,
      escalation_applied: retryDecision.escalated,
    });
    if (retryDecision.escalated && retryDecision.feedback) {
      finalOut.reply_text = retryDecision.feedback;
    }
  }

  if (isUnevaluableInputShape) {
    finalOut.reply_text = structuredInputIssue === "missing_option"
      ? "Pilih salah satu jawaban yang tersedia dulu, ya. Kalau sudah memilih, coba kirim lagi."
      : structuredInputIssue === "missing_multi_select"
      ? "Pilih satu atau lebih jawaban yang sesuai dulu, ya, lalu kirim lagi."
      : structuredInputIssue === "missing_true_false"
      ? "Pilih Benar atau Salah untuk setiap pernyataan dulu, ya, lalu kirim lagi."
      : structuredInputIssue === "missing_matching"
      ? "Pasangkan dulu semua pilihan yang tersedia, ya, lalu kirim lagi."
      : "Tulis jawabanmu pada tempat yang disediakan dulu, ya, lalu kirim lagi.";
  }
  // Completion is authoritative: later feedback/transition guards must not append a new question.
  finalOut.reply_text = enforceLearnCompletionReply(finalOut.reply_text, learnCompleted);

  const nextStageFinal = (nextStage && nextStage !== dbSessionStage) ? String(nextStage) : dbSessionStage;
  const responseSnapshot: any = {
    session_id: session.id,
    stage: nextStageFinal,
    mode: (nextStageFinal === 'practice' ? 'practice' : 'learn'),
    reply: finalOut,
    current_activity: nextActivity,
    learn_content: learnContentOut,
    support_material,
    activity_validation: activity_id ? { valid_transfer: !!transfer?.valid } : null,
    guardrail: { usedFallback: enforced.usedFallback, softFixed: enforced.softFixed },
  };

  const isUnknownEval = String((finalResponse?.evidence_signal as any)?.answer_result || "") === "unknown";
  const isNoAnswer = !String(message || "").trim();
  const shouldNoOp = !!isUnevaluableInputShape || isNoAnswer || isUnknownEval;
  const finalNow = nowIso();

  if (shouldNoOp) {
    const diag = {
      code: isUnevaluableInputShape ? (structuredInputIssue || "invalid_input") : (isNoAnswer ? "no_answer" : "unknown_eval"),
      input_kind: isUnevaluableInputShape ? "invalid_input" : (isNoAnswer ? "no_answer" : "unknown_eval"),
      activity_id: String(resolvedActiveActivityId || ""),
    };
    const noopSnapshot = { ...responseSnapshot, stage: session.stage, mode: (session.stage === 'practice' ? 'practice' : 'learn') };
    const noopRes = await finalizeNoOp(env.DB, {
      submission_id,
      session_id: session.id,
      child_id,
      activity_id: String(resolvedActiveActivityId || ""),
      request_hash: requestHash,
      owner_token: submissionOwnerToken,
      expected_state_version: submissionExpectedVersion,
      expected_stage: dbSessionStage,
      input_kind: diag.input_kind as any,
      response_snapshot: noopSnapshot,
      diagnostic: diag,
      now: finalNow,
    });
    if (!noopRes.ok) return json({ error: noopRes.error, code: noopRes.code }, noopRes.http, cors);
    return json(noopRes.snapshot, 200, cors);
  }

  const evidencePayload = {
    indicator_id: String((finalResponse?.evidence_signal as any)?.indicator_id || (activeActivity as any)?.indicator_id || (diagActivity as any)?.indicator_id || "unknown"),
    answer_result: String((finalResponse?.evidence_signal as any)?.answer_result || "unknown"),
    reasoning_quality: String((finalResponse?.evidence_signal as any)?.reasoning_quality || "low"),
    evidence_quality: String((finalResponse?.evidence_signal as any)?.evidence_quality || "none"),
    misconception_tag: (((finalResponse?.evidence_signal as any)?.misconception_tag ?? null) as string | null),
    help_level: String((finalResponse?.evidence_signal as any)?.help_level || "none"),
    confidence_signal: (((finalResponse?.evidence_signal as any)?.confidence_signal ?? null) as string | null),
    is_transfer: !!transfer?.valid,
  };
  const fin = await finalizeStateChanging(env.DB, {
    submission_id,
    session_id: session.id,
    child_id,
    activity_id: String(resolvedActiveActivityId || ""),
    request_hash: requestHash,
    owner_token: submissionOwnerToken,
    expected_state_version: submissionExpectedVersion,
    expected_stage: dbSessionStage,
    next_stage: nextStageFinal,
    next_activity_id: nextActivity?.activity_id ? String(nextActivity.activity_id) : (nextActivity ? String((nextActivity as any).id || "") : null),
    child_message: message,
    kira_reply: finalOut.reply_text,
    evidence: evidencePayload,
    response_snapshot: responseSnapshot,
    now: finalNow,
  });
  if (!fin.ok) return json({ error: fin.error, code: fin.code }, fin.http, cors);
  try { await cleanupConversationTurns(env.DB, session.id); } catch (e) { console.error("[kira-api] cleanup after finalize failed", (e as any)?.message || e); }
  return json(fin.snapshot, 200, cors);
}

async function handleCompleteSession(request: Request, env: Env, cors: Headers, sessionId: string): Promise<Response> {
  if (!env.DB) return json({ error: "DB belum dikonfigurasi." }, 503, cors);
  let body: any;
  try { body = await readJson(request); } catch { return json({ error: "Format permintaan tidak valid." }, 400, cors); }
  const child_id = typeof body?.child_id === "string" ? body.child_id.trim() : "";
  const session_token = typeof body?.session_token === "string" ? body.session_token : (request.headers.get("x-session-token") ?? "");
  if (!child_id) return json({ error: "child_id wajib." }, 400, cors);
  if (!session_token) return json({ error: "session_token wajib." }, 400, cors);

  const session = await getSession(env.DB, sessionId);
  if (!session || session.child_id !== child_id) return json({ error: "session tidak ditemukan." }, 404, cors);
  const hash = await (async () => {
    const bytes = new TextEncoder().encode(session_token);
    const h = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(h)).map((b)=>b.toString(16).padStart(2,"0")).join("");
  })();
  if (hash !== session.session_token_hash) return json({ error: "session token tidak valid." }, 401, cors);

  const competency = getCompetency(session.competency_id);
  if (!competency) return json({ error: "Kompetensi sesi tidak ditemukan." }, 500, cors);

  // Idempotent completion: if already completed, return deterministic result without rewriting.
  if (session.status === "completed") {
    const evidence = await getEvidenceByChildCompetency(env.DB, child_id, session.competency_id, session.id);
    const evidenceByIndicator: Record<string, any[]> = {};
    for (const ev of evidence) { (evidenceByIndicator[ev.indicator_id] ||= []).push(ev); }
    const mastery = aggregateMastery(child_id, session.competency_id, competency as any, evidenceByIndicator);
    const mem = await env.DB.prepare(`SELECT next_step FROM learning_memory WHERE child_id=?1 AND competency_id=?2`).bind(child_id, session.competency_id).first<any>();
    const computed = buildSummaryAndNextStep(competency as any, mastery);
    const next_step = (mem?.next_step as string) || computed.next_step;
    const summary_text = (session.summary_text as string) || computed.summary_text;
    return json({ session_id: session.id, status: "completed", stage: "progress", summary_text, next_step, mastery }, 200, cors);
  }

  // Cross-session aggregation: include completed sessions + this session (idempotent re-completion).
  const evidence = await getEvidenceByChildCompetency(env.DB, child_id, session.competency_id, session.id);
  const evidenceByIndicator: Record<string, any[]> = {};
  for (const ev of evidence) { (evidenceByIndicator[ev.indicator_id] ||= []).push(ev); }
  const mastery = aggregateMastery(child_id, session.competency_id, competency as any, evidenceByIndicator);
  const { summary_text, next_step } = buildSummaryAndNextStep(competency as any, mastery);
  const ended_at = new Date().toISOString();
  await saveMastery(env.DB, child_id, session.competency_id, mastery);
  await saveMemory(env.DB, child_id, session.competency_id, next_step, { last_summary: summary_text, level: mastery.level });
  await env.DB.prepare(`UPDATE learning_sessions SET status='completed', stage='progress', completed_at=?1, summary_text=?2 WHERE id=?3 AND child_id=?4`)
    .bind(ended_at, summary_text, session.id, child_id).run();
  await cleanupConversationTurns(env.DB);

  return json({ session_id: session.id, status: "completed", stage: "progress", summary_text, next_step, mastery }, 200, cors);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = allowedOrigin(request.headers.get("origin"), env);
    if (!origin) return Response.json({ error: "Origin tidak diizinkan." }, { status: 403 });
    const cors = corsHeaders(origin);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    const requestId = crypto.randomUUID();
    const url = new URL(request.url);
    try {
      if (request.method === "GET" && url.pathname === "/health") {
        return json({ ok: true, service: "kira-api", playground: "configured" }, 200, cors);
      }
      if (request.method === "POST" && url.pathname === "/playground/respond") {
        return await handlePlayground(request, env, cors);
      }
      if (request.method === "POST" && url.pathname === "/coach/respond") {
        return await handleCoachRespond(request, env, cors);
      }

      // Learning session endpoints (preview)
      if (request.method === "POST" && url.pathname === "/v1/learning/sessions/start") {
        return await handleStartSession(request, env, cors);
      }
      if (request.method === "GET" && url.pathname === "/v1/learning/sessions/restore") {
        return await handleRestoreSession(request, env, cors);
      }
      const mMsg = url.pathname.match(/^\/v1\/learning\/sessions\/([^/]+)\/message$/);
      if (request.method === "POST" && mMsg) {
        return await handleSessionMessage(request, env, cors, decodeURIComponent(mMsg[1]));
      }
      const mDone = url.pathname.match(/^\/v1\/learning\/sessions\/([^/]+)\/complete$/);
      if (request.method === "POST" && mDone) {
        return await handleCompleteSession(request, env, cors, decodeURIComponent(mDone[1]));
      }

      const mProg = url.pathname.match(/^\/v1\/children\/([^/]+)\/progress\/summary$/);
      if (request.method === "GET" && mProg) {
        if (!env.DB) return json({ error: "DB belum dikonfigurasi." }, 503, cors);
        if (isRateLimited(`progress:${getIp(request)}`)) return json({ error: "Terlalu banyak permintaan progres. Tunggu sebentar sebelum mencoba lagi." }, 429, cors);
        const childId = decodeURIComponent(mProg[1]);
        if (!childId || childId.length > 80) return json({ error: "child_id wajib" }, 400, cors);
        const sessionToken = request.headers.get("x-session-token") || url.searchParams.get("token") || "";
        if (!sessionToken || sessionToken.length > 200) return json({ error: "Token sesi wajib untuk melihat progres." }, 401, cors);
        const tokenHash = await sha256Hex(sessionToken);
        const ownedSession = await env.DB.prepare(`SELECT id FROM learning_sessions WHERE child_id=?1 AND session_token_hash=?2 LIMIT 1`).bind(childId, tokenHash).first<{id:string}>();
        if (!ownedSession) return json({ error: "Token sesi tidak valid untuk profil anak ini." }, 403, cors);
        const data = await getProgressSummary(env.DB, childId);
        return json(data, 200, cors);
      }

      return json({ error: "Not found" }, 404, cors);
    } catch (error) {
      // Keep CORS headers on unexpected failures so the browser can expose the
      // real HTTP response instead of masking the backend error as a CORS issue.
      console.error("[kira-api] unhandled request error", {
        request_id: requestId,
        method: request.method,
        path: url.pathname,
        error: error instanceof Error ? error.message : String(error),
      });
      const response = json({
        error: "Terjadi gangguan saat memproses permintaan. Coba lagi beberapa saat.",
        request_id: requestId,
      }, 500, cors);
      response.headers.set("x-request-id", requestId);
      return response;
    }
  },
};




