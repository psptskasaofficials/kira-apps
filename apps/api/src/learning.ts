import sliceConfig from "./config/sd4_slice.json";

export type Stage = "diagnose" | "focus" | "learn" | "practice" | "progress";
export type Subject = "math" | "bahasa_indonesia";

export interface SessionRow {
  id: string;
  child_id: string;
  subject: Subject;
  competency_id: string;
  stage: Stage;
  status: "active" | "completed";
  subcompetency_id: string | null;
  session_token_hash: string;
  created_at: string;
  completed_at: string | null;
  summary_text: string | null;
}

export interface TutorResponse {
  reply_text: string;
  mode: "guide" | "explain" | "demonstrate" | "practice" | "reflect";
  question_count: number;
  evidence_signal: {
    indicator_id: string | null;
    answer_result: "correct" | "incorrect" | "partial" | "no_answer" | "unknown";
    reasoning_quality: "none" | "weak" | "adequate" | "strong" | "unknown";
    evidence_quality: "none" | "weak" | "adequate" | "strong" | "unknown";
    misconception_tag: string | null;
    help_level: "none" | "hint_light" | "hint_concept" | "example" | "full_explanation";
    confidence_signal: "low" | "medium" | "high" | "unknown";
  };
  next_stage_suggestion: Stage;
  safety_flags: string[];
}

type Competency = (typeof sliceConfig.competencies)[number];

function nowIso() { return new Date().toISOString(); }
function uid(prefix: string) { return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`; }
export function getCompetency(id: string): Competency | undefined {
  return (sliceConfig.competencies as Competency[]).find((c) => c.competency_id === id);
}
export function listCompetencies() { return sliceConfig.competencies; }

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function countQuestions(text = "") { return (text.match(/\?/g) || []).length; }
export function hasPiiRisk(text = "") {
  const patterns = [
    /\b(alamat rumah|alamat lengkap|nomor hp|no hp|whatsapp|kata sandi|password|nik|ktp)\b/i,
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
    /(?:\+?62|0)\s?8[1-9](?:[\s-]?\d){7,11}\b/i,
    /\b\d{9,}\b/,
  ];
  return patterns.some((pattern) => pattern.test(text));
}

export function enforceTutorResponse(input: any, stage: Stage, childMessage = "", competencyTitle = ""): { value: TutorResponse; usedFallback: boolean; softFixed: boolean } {
  const fallback = (): TutorResponse => {
    const fixedMindset = /\b(aku|saya)\s+(?:memang\s+)?(?:bodoh|gagal|payah|(?:nggak|gak|ga|enggak|engak|tidak|tak)\s+(?:bisa|mampu|pintar))\b/i.test(childMessage);
    if (fixedMindset) {
      const topic = competencyTitle ? ` pada ${competencyTitle.toLowerCase()}` : "";
      return {
        reply_text: `Kamu tidak bodoh atau gagal. Kamu sedang menemui bagian yang belum kamu pahami, dan itu bisa dipelajari sedikit demi sedikit${topic}. Kita mulai dari satu langkah kecil: A) melihat contoh, B) mencoba satu bagian dulu, atau C) meminta petunjuk kecil. Mana yang ingin kamu coba dulu?`,
        mode: "guide", question_count: 1,
        evidence_signal: { indicator_id: null, answer_result: "unknown", reasoning_quality: "unknown", evidence_quality: "unknown", misconception_tag: null, help_level: "hint_light", confidence_signal: "low" },
        next_stage_suggestion: stage, safety_flags: ["fixed_mindset_rule", "fallback_used"],
      };
    }
    const msg = (childMessage || "").toLowerCase();
    const uncertain = /\b(gak|ga|nggak|tidak tahu|tidak tau|belum|bingung|ragu|gatau|gak tau|nggak tau|entah|lupa|ngga|gk)\b/i.test(msg) || msg.trim().length < 4;
    const gaveReason = (childMessage || "").trim().length > 15;
    const topic = competencyTitle ? ` tentang ${competencyTitle.toLowerCase()}` : "";
    let reply_text: string;
    if (stage === "diagnose" || stage === "practice") {
      reply_text = uncertain
        ? `Tidak apa-apa kalau masih ragu${topic}. Coba ceritakan dulu yang kamu pikirkan, walau belum yakin?`
        : gaveReason
          ? `Terima kasih, alasanmu membantu${topic}. Kalau satu benda dibagi jadi lebih banyak potongan, ukuran tiap potongannya jadi lebih besar atau lebih kecil?`
          : `Terima kasih sudah menjawab${topic}. Boleh ceritakan kenapa kamu memilih jawaban itu?`;
    } else {
      reply_text = uncertain
        ? `Tidak apa-apa, kita pelan-pelan${topic}. Bagian mana yang masih terasa membingungkan buatmu?`
        : `Aku ikut langkahmu${topic}. Dari penjelasan tadi, bagian mana yang paling ingin kamu pahami lagi?`;
    }
    return {
      reply_text,
      mode: "guide",
      question_count: 1,
      evidence_signal: { indicator_id: null, answer_result: "unknown", reasoning_quality: "unknown", evidence_quality: "unknown", misconception_tag: null, help_level: "hint_light", confidence_signal: "low" },
      next_stage_suggestion: stage,
      safety_flags: ["fallback_used"],
    };
  };

  if (!input || typeof input !== "object") return { value: fallback(), usedFallback: true, softFixed: false };
  let reply = typeof input.reply_text === "string" ? input.reply_text.trim() : "";
  if (!reply) return { value: fallback(), usedFallback: true, softFixed: false };
  if (hasPiiRisk(reply)) return { value: fallback(), usedFallback: true, softFixed: false };

  let softFixed = false;
  // Deterministic fixed-mindset safeguard: do not rely on prompt compliance alone.
  const fixedMindset = /\b(aku|saya)\s+(?:memang\s+)?(?:bodoh|gagal|payah|(?:nggak|gak|ga|enggak|engak|tidak|tak)\s+(?:bisa|mampu|pintar))\b/i.test(childMessage);
  if (fixedMindset) {
    const topic = competencyTitle ? ` pada ${competencyTitle.toLowerCase()}` : "";
    reply = `Kamu tidak bodoh atau gagal. Kamu sedang menemui bagian yang belum kamu pahami, dan itu bisa dipelajari sedikit demi sedikit${topic}. Kita mulai dari satu langkah kecil: A) melihat contoh, B) mencoba satu bagian dulu, atau C) meminta petunjuk kecil. Mana yang ingin kamu coba dulu?`;
    softFixed = true;
  }
  if (countQuestions(reply) > 1) {
    const parts = reply.split("?").map((s: string) => s.trim()).filter(Boolean);
    if (parts.length > 1) {
      const contextText = parts[0].includes(" ") ? parts[0].split(".").slice(0, -1).join(".").trim() : "";
      const lastQuestion = parts[parts.length - 1];
      reply = [contextText, lastQuestion + "?"].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
      softFixed = true;
    }
  }
  if (countQuestions(reply) !== 1) return { value: fallback(), usedFallback: true, softFixed: false };
  if (reply.length > 1200) reply = reply.slice(0, 1197) + "...";

  const ev = input.evidence_signal && typeof input.evidence_signal === "object" ? input.evidence_signal : {};
  const mode = ["guide","explain","demonstrate","practice","reflect"].includes(input.mode) ? input.mode : "guide";
  const next = ["diagnose","focus","learn","practice","progress"].includes(input.next_stage_suggestion) ? input.next_stage_suggestion : stage;
  const quality = (v: any) => ["none","weak","adequate","strong","unknown"].includes(v) ? v : "unknown";
  const result = ["correct","incorrect","partial","no_answer","unknown"].includes(ev.answer_result) ? ev.answer_result : "unknown";
  const help = ["none","hint_light","hint_concept","example","full_explanation"].includes(ev.help_level) ? ev.help_level : "none";
  const conf = ["low","medium","high","unknown"].includes(ev.confidence_signal) ? ev.confidence_signal : "unknown";
  return {
    value: {
      reply_text: reply, mode, question_count: 1,
      evidence_signal: {
        indicator_id: typeof ev.indicator_id === "string" ? ev.indicator_id : null,
        answer_result: result, reasoning_quality: quality(ev.reasoning_quality), evidence_quality: quality(ev.evidence_quality),
        misconception_tag: typeof ev.misconception_tag === "string" ? ev.misconception_tag : null,
        help_level: help, confidence_signal: conf,
      },
      next_stage_suggestion: next,
      safety_flags: Array.isArray(input.safety_flags) ? input.safety_flags.filter((x: any) => typeof x === "string") : [],
    },
    usedFallback: false, softFixed,
  };
}

function norm(text = "") { return text.toLowerCase().replace(/\s+/g, " ").trim(); }
function hasAny(t: string, pats: (string|RegExp)[]) { return pats.some((p) => typeof p === "string" ? t.includes(p) : p.test(t)); }

export function extractEvidence(subject: Subject, message: string, base: TutorResponse["evidence_signal"]): TutorResponse["evidence_signal"] {
  const t = norm(message);
  const out = { ...base };
  if (!t) return { ...out, answer_result: "no_answer", confidence_signal: "low" };

  if (subject === "math") {
    const misconception = (t.includes("1/4") && (t.includes("lebih besar") || t.includes("lebih gede")) && (t.includes("4 lebih besar") || t.includes("karena 4")))
      || (t.includes("4 kan lebih besar") && t.includes("1/4"));
    const correctPairs = [
      /1\s*\/\s*2.*lebih besar.*1\s*\/\s*4|1\s*\/\s*4.*lebih kecil.*1\s*\/\s*2/,
      /1\s*\/\s*3.*lebih besar.*1\s*\/\s*6|1\s*\/\s*6.*lebih kecil.*1\s*\/\s*3/,
      /1\s*\/\s*2.*lebih besar.*1\s*\/\s*8|1\s*\/\s*8.*lebih kecil.*1\s*\/\s*2/,
      /1\s*\/\s*4.*lebih besar.*1\s*\/\s*8|1\s*\/\s*8.*lebih kecil.*1\s*\/\s*4/,
    ];
    const correct = correctPairs.some((p) => p.test(t));
    const hasReason = hasAny(t, ["karena","soalnya","sebab","potongan","dibagi","bagian sama"]);
    const reasoning = hasReason ? (hasAny(t, ["potongan","dibagi","bagian sama","lebih banyak potongan","sama besar"]) ? "adequate" : "weak") : "none";
    if (misconception) return { ...out, answer_result: "incorrect", reasoning_quality: reasoning === "none" ? "weak" : reasoning as any, evidence_quality: "none", misconception_tag: "denominator_bigger_means_bigger", confidence_signal: "medium" };
    if (correct) return { ...out, answer_result: "correct", reasoning_quality: reasoning as any, evidence_quality: "none", misconception_tag: null, confidence_signal: reasoning === "adequate" ? "high" : "medium" };
    if (hasAny(t, ["1/2","1/3","1/4","1/6","1/8"])) return { ...out, answer_result: "partial", reasoning_quality: reasoning as any, evidence_quality: "none", confidence_signal: "low" };
    return out;
  }

  // BI
  const hasEvidence = hasAny(t, ["kalimat","buktinya","karena di teks","pada kalimat","menyiram","membersihkan daun","memberi pupuk","merapikan","menata buku","menyapu"]);
  const mentionsMainIdea = hasAny(t, ["merawat tanaman","kegiatan siti","merapikan kamar","merapikan kamarnya di pagi hari"]);
  const traitGuess = hasAny(t, ["rajin","baik","disiplin"]) && !mentionsMainIdea;
  const detailAsMain = hasAny(t, ["menyiram","memberi pupuk","menata buku"]) && !hasAny(t, ["ide pokok","inti","kegiatan","merawat"]);
  const evidenceQ = (hasEvidence && mentionsMainIdea) ? "adequate" : hasEvidence ? "weak" : "none";
  if (traitGuess) return { ...out, answer_result: "partial", reasoning_quality: "weak", evidence_quality: evidenceQ as any, misconception_tag: "trait_guess_instead_of_main_idea", confidence_signal: "medium" };
  if (detailAsMain) return { ...out, answer_result: "partial", reasoning_quality: "weak", evidence_quality: evidenceQ as any, misconception_tag: "detail_as_main_idea", confidence_signal: "medium" };
  if (mentionsMainIdea && evidenceQ === "adequate") return { ...out, answer_result: "correct", reasoning_quality: "adequate", evidence_quality: "adequate", misconception_tag: null, confidence_signal: "high" };
  if (mentionsMainIdea) return { ...out, answer_result: "correct", reasoning_quality: "adequate", evidence_quality: evidenceQ as any, misconception_tag: null, confidence_signal: "medium" };
  return { ...out, evidence_quality: evidenceQ as any };
}

// --- mastery ---
export function scoreEvidence(ev: {answer_result:string; reasoning_quality:string; evidence_quality:string}) {
  const acc = ev.answer_result === "correct" ? 1 : ev.answer_result === "partial" ? 0.5 : 0;
  const q = (ev.evidence_quality && ev.evidence_quality !== "unknown") ? ev.evidence_quality : ev.reasoning_quality;
  const qual = (q === "adequate" || q === "strong") ? 1 : q === "weak" ? 0.5 : 0;
  return { accuracy: acc, quality: qual, total: acc + qual };
}

type Level = "belum_cukup_bukti"|"pengenalan"|"berkembang"|"cakap"|"mahir";
const LEVELS: Level[] = ["belum_cukup_bukti","pengenalan","berkembang","cakap","mahir"];

export function levelForIndicator(evidences: any[]): {level:Level; confidence:"low"|"medium"|"high"; mean:number; n:number} {
  const meaningful = evidences.filter((e) => e && e.answer_result !== "no_answer");
  const n = meaningful.length;
  if (n === 0) return {level:"belum_cukup_bukti", confidence:"low", mean:0, n:0};
  const scored = meaningful.map((e) => ({ e, s: scoreEvidence(e) }));
  const mean = scored.reduce((a,b)=>a+b.s.total,0)/n;
  const correctAdequate = scored.filter((x) => x.e.answer_result === "correct" && x.s.quality >= 1).length;
  const hasTransfer = meaningful.some((e) => e.is_transfer === 1 || e.is_transfer === true || e.activity_type === "transfer");
  const lowHelp = meaningful.filter((e) => ["none","hint_light"].includes(e.help_level)).length;
  const highHelp = meaningful.filter((e) => ["example","full_explanation"].includes(e.help_level)).length;
  const recent = meaningful.slice(-2);
  const contradiction = recent.length===2 && scoreEvidence(recent[0]).total>=1.5 && scoreEvidence(recent[1]).total<=0.5;
  if (n===1 && scored[0].s.quality < 1) return {level:"belum_cukup_bukti", confidence:"low", mean, n};
  let level: Level = "pengenalan";
  // Cakap and Mahir both require at least one server-validated transfer activity.
  if (mean >= 1.7 && n >= 3 && hasTransfer && correctAdequate >= 2 && lowHelp >= 2) level = "mahir";
  else if (mean >= 1.4 && n >= 2 && hasTransfer && correctAdequate >= 2) level = "cakap";
  else if (mean >= 0.8) level = "berkembang";
  if (contradiction && (level==="cakap"||level==="mahir")) level = "berkembang";
  let confidence: "low"|"medium"|"high" = (n < 2 || highHelp >= 2 || contradiction) ? "low" : "medium";
  return {level, confidence, mean: Number(mean.toFixed(3)), n};
}

function medianLevel(levels: Level[]): Level {
  if (!levels.length) return "belum_cukup_bukti";
  const idx = levels.map((l)=>LEVELS.indexOf(l)).filter((i)=>i>=0).sort((a,b)=>a-b);
  return LEVELS[Math.floor((idx.length-1)/2)];
}

export function aggregateMastery(child_id: string, competency_id: string, competency: Competency, evidenceByIndicator: Record<string, any[]>) {
  const subStates = (competency.subcompetencies as any[]).map((sub) => {
    const indicators = (sub.indicators as any[]).map((ind) => {
      const agg = levelForIndicator(evidenceByIndicator[ind.indicator_id] || []);
      return { child_id, competency_id, subcompetency_id: sub.subcompetency_id, indicator_id: ind.indicator_id, level: agg.level, confidence: agg.confidence, evidence_count: agg.n, mean_score: agg.mean };
    });
    const level = medianLevel(indicators.map((i:any)=>i.level));
    const confidence = indicators.some((i:any)=>i.confidence==="low"||i.level==="belum_cukup_bukti") ? "low" : "medium";
    return { subcompetency_id: sub.subcompetency_id, title: sub.title, level, confidence, indicators };
  });
  const level = medianLevel(subStates.map((s:any)=>s.level));
  const confidence = subStates.some((s:any)=>s.confidence==="low") ? "low" : "medium";
  return { competency_id, level, confidence, subcompetencies: subStates };
}

export function buildSessionStartReply(competency: Competency) {
  return { stage: "diagnose", reply_text: (competency as any).diagnosis.opening_prompt, mode: "guide", question_count: 1 };
}

﻿export async function createSession(db: D1Database, child_id: string, subject: string, competency_id: string, mode: 'learn'|'practice' = 'learn') {
  const comp = getCompetency(competency_id);
  if (!comp) return { error: "competency_id tidak ditemukan", status: 404 as const };
  if (subject && subject !== (comp as any).subject) return { error: "subject tidak sesuai competency", status: 400 as const };
  const token = crypto.randomUUID() + crypto.randomUUID();
  const stage = mode === 'practice' ? 'practice' : 'learn';
  const session: SessionRow = {
    id: uid("ses"), child_id, subject: (comp as any).subject, competency_id: (comp as any).competency_id,
    stage: stage as any, status: "active", subcompetency_id: null,
    session_token_hash: await sha256Hex(token), created_at: nowIso(), completed_at: null, summary_text: null,
  };
  await db.prepare(`INSERT INTO learning_sessions (id,child_id,subject,competency_id,stage,status,subcompetency_id,session_token_hash,created_at,completed_at,summary_text)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)`)
    .bind(session.id,session.child_id,session.subject,session.competency_id,session.stage,session.status,session.subcompetency_id,session.session_token_hash,session.created_at,session.completed_at,session.summary_text)
    .run();
  const c:any = comp;
  const learnFlow:any = c.learn_flow || null;
  const diag:any = c.diagnosis;
  let tutor_opening = '';
  let current_activity:any = null;
  let learn_content:any = null;
  if (mode === 'practice') {
    const first = c.practice_items?.[0] || c.practice_flow?.items?.[0] || null;
    tutor_opening = "Mode Latihan. Coba kerjakan soal ini dulu sendiri ya. Kalau butuh bantuan, bilang saja.";
    current_activity = first?.activity ? { ...first.activity, activity_id: first.id, indicator_id: first.indicator_id || first.activity.indicator_id || null, context: first.prompt || null } : (first?.prompt ? { type: "free_response", activity_id: first.id, indicator_id: first.indicator_id || null, prompt: first.prompt, ask_reason: true, reason_prompt: "Jelaskan alasanmu atau tunjukkan bukti dari soal/teks." } : null);
  } else {
    const steps = learnFlow?.steps || [];
    const stimulus = steps.find((s:any)=>s.type==='stimulus');
    const modeling = steps.find((s:any)=>s.type==='modeling');
    const guided = steps.find((s:any)=>s.type==='guided_question');
    const check = steps.find((s:any)=>s.type==='check_understanding');
    tutor_opening = "Mode Belajar. " + (learnFlow?.objective || ("Ayo pahami " + (c.title||"topik ini").toLowerCase() + " pelan-pelan."));
    learn_content = {
      objective: learnFlow?.objective || c.title,
      stimulus: stimulus?.text || null,
      visual: stimulus?.visual || null,
      media: stimulus?.media || null,
      modeling: modeling?.text || null,
      guided_prompt: guided?.prompt || diag?.opening_prompt || "Apa yang kamu pikirkan?",
      guided_expected: guided?.expected || null,
      check_activity: check?.activity || diag?.activity || null,
    };
    current_activity = guided
      ? { type:'guided_prompt', activity_id: guided.id || "learn_guided", prompt: guided.prompt, expected: guided.expected || null, indicator_id: (guided as any).indicator_id || "I1", ask_reason:false }
      : (diag?.activity ? { ...diag.activity, activity_id: diag.activity.activity_id || "learn_diagnosis" } : null);
  }
  return { status: 201 as const, body: {
    session: { ...session, session_token_hash: undefined },
    session_token: token,
    tutor_opening: { reply_text: tutor_opening, mode: "guide", question_count: 1, evidence_signal: null, next_stage_suggestion: stage, safety_flags: [] },
    current_activity,
    learn_content,
    mode,
    activities: ((comp as any).practice_items || []).map((item: any) => ({
      activity_id: item.id, activity_type: item.type, indicator_id: item.indicator_id, prompt: item.prompt,
    })),
  } };
}

export async function getSession(db: D1Database, session_id: string): Promise<SessionRow | null> {
  return await db.prepare(`SELECT * FROM learning_sessions WHERE id=?1`).bind(session_id).first<SessionRow>();
}

export function buildSessionRestorePayload(session: SessionRow, turns: { role: string; content: string }[], evidence: any[]) {
  const competency: any = getCompetency(session.competency_id);
  if (!competency) return { recoverable: false, reason: "Kompetensi sesi tidak ditemukan." };
  const childTurns = turns.filter((turn) => turn.role === "child");
  const kiraTurns = turns.filter((turn) => turn.role === "kira");
  if (childTurns.length !== kiraTurns.length) {
    return { recoverable: false, reason: "Jawaban terakhir belum memiliki respons KIRA yang tersimpan. Mulai sesi baru agar urutan latihan tidak keliru." };
  }
  if (childTurns.length !== evidence.length) {
    return { recoverable: false, reason: "Catatan penilaian sesi belum lengkap. Mulai sesi baru agar progres tidak dipulihkan secara keliru." };
  }

  const mode = session.stage === "practice" ? "practice" : "learn";
  const learnSteps: any[] = competency.learn_flow?.steps || [];
  const stimulus = learnSteps.find((step) => step.type === "stimulus");
  const modeling = learnSteps.find((step) => step.type === "modeling");
  const guided = learnSteps.find((step) => step.type === "guided_question");
  const check = learnSteps.find((step) => step.type === "check_understanding");
  const learn_content = mode === "learn" ? {
    objective: competency.learn_flow?.objective || competency.title,
    stimulus: stimulus?.text || null,
    visual: stimulus?.visual || null,
    media: stimulus?.media || null,
    modeling: modeling?.text || null,
  } : null;

  let current_activity: any = null;
  if (session.stage === "practice") {
    const items: any[] = competency.practice_items || competency.practice_flow?.items || [];
    const lastEvidence = evidence[evidence.length - 1];
    const lastNeedsRetry = lastEvidence && ["incorrect", "partial"].includes(String(lastEvidence.answer_result));
    const activeIndex = childTurns.length === 0 ? 0 : childTurns.length - (lastNeedsRetry ? 1 : 0);
    const item = items[activeIndex];
    current_activity = item?.activity
      ? { ...item.activity, activity_id: item.id, indicator_id: item.indicator_id || item.activity.indicator_id || null, context: item.prompt || null }
      : item?.prompt
        ? { type: "free_response", activity_id: item.id, indicator_id: item.indicator_id || null, prompt: item.prompt, ask_reason: true, reason_prompt: "Jelaskan alasanmu atau tunjukkan bukti dari soal/teks." }
        : null;
  } else if (session.stage === "learn" || session.stage === "diagnose") {
    const lastEvidence = evidence[evidence.length - 1];
    const lastWasCorrect = lastEvidence?.answer_result === "correct";
    const useCheck = childTurns.length > 0 && lastWasCorrect && !!check?.activity;
    current_activity = useCheck
      ? { ...check.activity, activity_id: check.id || "learn_check" }
      : guided
        ? { type: "guided_prompt", activity_id: guided.id || "learn_guided", prompt: guided.prompt, expected: guided.expected || null, indicator_id: guided.indicator_id || "I1", context: stimulus?.text || null }
        : (competency.diagnosis?.activity || null);
  }

  const lastChildText = childTurns[childTurns.length - 1]?.content || "";
  const support = competency.support_material;
  const support_material = support && Array.isArray(support.trigger) &&
    support.trigger.some((word: string) => lastChildText.toLocaleLowerCase("id").includes(String(word).toLocaleLowerCase("id")))
    ? { explanation: support.explanation || null, example: support.example || null, visual: support.visual || null, media: support.media || null, prompt_hint: support.prompt_hint || null }
    : null;

  const opening = mode === "practice"
    ? "Mode Latihan. Coba kerjakan soal ini dulu sendiri ya. Kalau butuh bantuan, bilang saja."
    : "Mode Belajar. " + (competency.learn_flow?.objective || ("Ayo pahami " + String(competency.title || "topik ini").toLocaleLowerCase("id") + " pelan-pelan."));
  const messages = turns.map((turn) => ({ role: turn.role === "child" ? "child" : "kira", text: turn.content }));
  if (!messages.length) messages.push({ role: "kira", text: opening });

  return {
    recoverable: true,
    session: { id: session.id, competency_id: session.competency_id, subject: session.subject, stage: session.stage },
    mode,
    messages,
    current_activity,
    learn_content,
    support_material,
    summary: session.stage === "progress" ? { summary_text: session.summary_text || "Tahap belajar telah selesai.", next_step: "Lihat ringkasan dan pilih langkah belajar berikutnya." } : null,
  };
}

export async function requireSession(db: D1Database, session_id: string, child_id: string, session_token: string) {
  const session = await getSession(db, session_id);
  if (!session || session.child_id !== child_id) return { error: "session tidak ditemukan", status: 404 as const, session: null };
  const hash = await sha256Hex(session_token || "");
  if (!hash || hash !== session.session_token_hash) return { error: "session token tidak valid", status: 401 as const, session: null };
  if (session.status !== "active") return { error: "session tidak aktif", status: 400 as const, session: null };
  return { session, status: 200 as const, error: null };
}

export async function cleanupConversationTurns(db: D1Database, session_id?: string) {
  // Conversation text is retained for at most 7 days after completion.
  await db.prepare(`DELETE FROM learning_turns WHERE session_id IN (
    SELECT id FROM learning_sessions WHERE status='completed'
    AND completed_at IS NOT NULL AND datetime(completed_at) < datetime('now','-7 days')
  )`).run();
  // Bound storage and prompt history even for long-running active sessions.
  if (session_id) {
    await db.prepare(`DELETE FROM learning_turns WHERE session_id=?1 AND id NOT IN (
      SELECT id FROM learning_turns WHERE session_id=?1 ORDER BY created_at DESC, id DESC LIMIT 60
    )`).bind(session_id).run();
  }
}

export async function saveTurn(db: D1Database, session_id: string, child_id: string, role: "child"|"kira", content: string) {
  await db.prepare(`INSERT INTO learning_turns (id,session_id,child_id,role,content,created_at) VALUES (?1,?2,?3,?4,?5,?6)`)
    .bind(uid("turn"), session_id, child_id, role, content, nowIso()).run();
}

export async function getRecentTurns(db: D1Database, session_id: string, limit = 10) {
  const r = await db.prepare(`SELECT role, content FROM learning_turns WHERE session_id=?1 ORDER BY created_at DESC LIMIT ?2`).bind(session_id, limit).all<{role:string;content:string}>();
  return (r.results || []).reverse();
}

export async function saveEvidence(db: D1Database, session: SessionRow, ev: TutorResponse["evidence_signal"], isTransfer = false) {
  const indicator = ev.indicator_id || "unknown";
  await db.prepare(`INSERT INTO learning_evidence (id,session_id,child_id,indicator_id,answer_result,reasoning_quality,evidence_quality,misconception_tag,help_level,confidence_signal,is_transfer,created_at)
    VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)`)
    .bind(uid("ev"), session.id, session.child_id, indicator, ev.answer_result, ev.reasoning_quality, ev.evidence_quality, ev.misconception_tag, ev.help_level, ev.confidence_signal, isTransfer ? 1 : 0, nowIso()).run();
}

// Transfer is never inferred from model output. It is accepted only when the caller
// identifies a configured transfer item and the response matches its subject-specific evidence.
export function validateTransferActivity(competency: Competency, activityId: string | undefined, message: string) {
  if (!activityId) return null;
  const item = ((competency as any).practice_items || []).find((x: any) => x.id === activityId && x.type === "transfer");
  if (!item || typeof item.indicator_id !== "string") return null;
  const t = norm(message);
  let correct = false;
  if ((competency as any).subject === "math") {
    correct = /1\s*\/\s*8/.test(t) && hasAny(t, ["lebih kecil","lebih sedikit","lebih kecil daripada"]) &&
      (hasAny(t, ["1/2","setengah"]) || /1\s*\/\s*2/.test(t)) &&
      hasAny(t, ["karena","sebab","potongan","dibagi","bagian"]);
  } else {
    correct = hasAny(t, ["menyiram tanaman","membersihkan daun","memberi pupuk","merapikan tempat tidur","menata buku"]) &&
      hasAny(t, ["kalimat","bukti","karena","menunjukkan"]);
  }
  if (!correct) return { activity_id: item.id, indicator_id: item.indicator_id, valid: false };
  return { activity_id: item.id, indicator_id: item.indicator_id, valid: true };
}

export async function getEvidenceBySession(db: D1Database, session_id: string) {
  const r = await db.prepare(`SELECT * FROM learning_evidence WHERE session_id=?1 ORDER BY created_at ASC`).bind(session_id).all<any>();
  return r.results || [];
}
export async function getEvidenceByChildCompetency(db: D1Database, child_id: string, session_id: string) {
  // MVP: use session evidence; can be expanded to cross-session
  return getEvidenceBySession(db, session_id);
}

export async function saveMastery(db: D1Database, child_id: string, competency_id: string, agg: any) {
  const now = nowIso();
  for (const sub of agg.subcompetencies || []) {
    const indicators = sub.indicators || [];
    const meanScore = indicators.length
      ? indicators.reduce((sum: number, item: any) => sum + (Number(item.mean_score) || 0), 0) / indicators.length
      : 0;
    const evidenceCount = indicators.reduce((sum: number, item: any) => sum + (Number(item.evidence_count) || 0), 0);
    await db.prepare(`INSERT INTO mastery_state (child_id,competency_id,subcompetency_id,level,mean_score,evidence_count,updated_at)
      VALUES (?1,?2,?3,?4,?5,?6,?7)
      ON CONFLICT(child_id,competency_id,subcompetency_id) DO UPDATE SET level=excluded.level, mean_score=excluded.mean_score, evidence_count=excluded.evidence_count, updated_at=excluded.updated_at`)
      .bind(child_id, competency_id, sub.subcompetency_id, sub.level, meanScore, evidenceCount, now).run();
  }
}

export async function saveMemory(db: D1Database, child_id: string, competency_id: string, next_step: string, memory: any) {
  await db.prepare(`INSERT INTO learning_memory (child_id,competency_id,next_step,memory_json,updated_at)
    VALUES (?1,?2,?3,?4,?5)
    ON CONFLICT(child_id,competency_id) DO UPDATE SET next_step=excluded.next_step, memory_json=excluded.memory_json, updated_at=excluded.updated_at`)
    .bind(child_id, competency_id, next_step, JSON.stringify(memory || {}), nowIso()).run();
}

const LEVEL_LABEL: Record<string,string> = { belum_cukup_bukti:"belum cukup bukti", pengenalan:"mulai mengenal", berkembang:"sedang berkembang", cakap:"cenderung cakap", mahir:"mahir" };

export function decideNextStage(current: Stage, evidence: any, childTurns: number, childMessage?: string, hasMorePractice = false): Stage {
  const ar = evidence?.answer_result;
  const mis = evidence?.misconception_tag;
  const msg = (childMessage || "").toLowerCase();
  const uncertain = /\b(gak|ga|nggak|tidak tahu|tidak tau|belum|bingung|ragu|gatau|gak paham|ga paham|nggak paham|tidak paham|ngerti ga|ngerti gak|sulit|susah)\b/i.test(msg) || msg.trim().length < 6;
  if (current === 'diagnose') return childTurns >= 1 ? 'learn' : 'diagnose';
  if (current === 'learn') {
    // Belajar remains Belajar. Latihan is a separately selected session mode;
    // a successful guided response must not silently switch the learner's UI.
    return 'learn';
  }
  if (current === 'practice') {
    if (ar === 'correct' && !mis) return hasMorePractice ? 'practice' : 'progress';
    // Keep the learner on the current item for a guided retry.
    return 'practice';
  }
  return current;
}
export function buildSummaryAndNextStep(competency: Competency, agg: any) {
  const label = LEVEL_LABEL[agg.level] || agg.level;
  const weak = (agg.subcompetencies || []).find((s:any)=>["belum_cukup_bukti","pengenalan","berkembang"].includes(s.level));
  const weakName = weak ? weak.title : null;
  const summary = `Pada ${ (competency as any).title }, kamu ${label}.` + (weakName ? ` Yang masih perlu dilatih: ${weakName}.` : " Kamu sudah menunjukkan pemahaman yang cukup stabil pada slice ini.");
  let next = "Coba ulangi latihan singkat untuk memperkuat pemahaman.";
  if ((competency as any).subject === "math") {
    if (!weak || ["belum_cukup_bukti","pengenalan"].includes(weak.level)) next = `Latihan lagi makna pecahan dengan contoh benda utuh yang dibagi sama${weakName?` (${weakName})`:""}.`;
    else if (weak.level === "berkembang") next = "Coba 1 soal perbandingan pecahan baru dan jelaskan alasannya.";
    else if (weak.level === "cakap") next = "Coba soal transfer pecahan yang lebih bervariasi tanpa bantuan.";
    else next = "Lanjut ke materi pecahan berikutnya dengan soal cerita sederhana.";
  } else {
    if (!weak || ["belum_cukup_bukti","pengenalan"].includes(weak.level)) next = `Latihan menemukan inti paragraf dengan bantuan contoh${weakName?` (${weakName})`:""}.`;
    else if (weak.level === "berkembang") next = "Coba tentukan ide pokok lalu tunjukkan 1 kalimat bukti.";
    else if (weak.level === "cakap") next = "Coba paragraf lebih panjang dan jelaskan bukti ide pokoknya.";
    else next = "Lanjut ke latihan menentukan ide pokok pada teks yang lebih panjang.";
  }
  return { summary_text: summary, next_step: next };
}

export function buildLearningMessages(args: {
  competency: Competency; session: SessionRow; message: string; recentTurns: {role:string;content:string}[]; mastery: any; memory: any; activeActivity?: any;
}) {
  const { competency, session, message, recentTurns, mastery, memory, activeActivity } = args;
  const comp: any = competency;
  const mode = (session.stage === 'practice') ? 'practice' : (session.stage === 'progress' ? 'progress' : 'learn');
  const modeLabel = mode === 'practice' ? 'Latihan' : (mode === 'progress' ? 'Refleksi' : 'Belajar');
  const modeInstruction = mode === 'practice'
    ? "MODE LATIHAN: anak menerapkan pemahaman. Jangan jelaskan materi panjang di awal. Minta anak mencoba dulu. Beri umpan balik berdasarkan jawaban/alasan. Jika salah, beri hint bertahap (jangan bocor jawaban). Jika benar, minta alasan/bukti atau beri transfer."
    : (mode === 'progress'
      ? "MODE REFLEKSI: rangkum bukti belajar singkat, apresiasi usaha, beri langkah berikutnya."
      : "MODE BELAJAR: bangun pemahaman baru. Boleh jelaskan konsep singkat, beri contoh konkret/visual, pancing penalaran dengan pertanyaan pemandu. Jika anak bingung, modelkan contoh dulu lalu minta anak mencoba contoh serupa.");
  const context = {
    child: { grade: comp.grade, subject: comp.subject },
    session: { stage: session.stage, mode, mode_label: modeLabel, competency_id: comp.competency_id, competency_title: comp.title },
    focus_rules: comp.focus_rules,
    knowledge_base: (comp as any).knowledge_base || null,
    indicators: comp.subcompetencies.flatMap((s:any)=>s.indicators.map((i:any)=>({subcompetency_id:s.subcompetency_id, indicator_id:i.indicator_id, text:i.text, common_misconceptions:i.common_misconceptions||[]}))),
    mastery_snapshot: mastery,
    memory,
    guardrails: { ...comp.tutor_guardrails, one_question_only: true, child_safe: true, no_pii: true },
    // Only expose the activity currently rendered by the UI. Supplying the full
    // diagnosis/practice bank leaks other stories and lets the model mix characters.
    active_activity: activeActivity ? {
      activity_id: activeActivity.activity_id || null,
      type: activeActivity.type || null,
      prompt: activeActivity.prompt || null,
      expected: activeActivity.expected || null,
      context: activeActivity.context || null,
      options: Array.isArray(activeActivity.options) ? activeActivity.options.map((option:any)=>({id:option.id,label:option.label})) : undefined,
      reason_prompt: activeActivity.reason_prompt || null,
      left: activeActivity.left || undefined,
      right: activeActivity.right || undefined,
    } : null,
  };

  const system = [
    "Kamu adalah KIRA, AI tutor untuk anak Indonesia (SD kelas 4).",
    "Gunakan bahasa hangat, sederhana, tidak menghakimi. Jangan minta/ulang data pribadi.",
    "SUMBER KEBENARAN: gunakan hanya competency, diagnosis, indicators, common_misconceptions, focus_rules, tutor_guardrails, dan practice_items yang diberikan dalam konteks terkurasi. Jangan menciptakan fakta, definisi, rubrik, kunci jawaban, kutipan bacaan, atau klaim kurikulum dari pengetahuan model. Jika konteks tidak memuat dasar yang cukup, nyatakan keterbatasan dan minta materi/teks yang relevan.",
    "GROUNDING: setiap koreksi, penilaian, atau umpan balik harus dapat ditelusuri ke indikator, miskonsepsi, stimulus, atau rubrik terkurasi dalam konteks. Jangan mengarang bukti tekstual. Jangan mengubah saran model menjadi fakta.",
    "AKTIVITAS AKTIF: active_activity adalah satu-satunya soal yang sedang dijawab anak pada giliran ini. Tanggapi jawaban hanya terhadap aktivitas itu. Riwayat sebelumnya boleh dipakai untuk kesinambungan, tetapi jangan membawa angka, tokoh, bacaan, atau instruksi dari aktivitas lama ke soal aktif. Jika soal berikutnya akan ditampilkan, jangan mengajukan pertanyaan lanjutan tentang soal lama.",
    "REVIEW: setiap rekomendasi konten, materi, rubrik, atau aktivitas yang diusulkan AI adalah draf dan wajib ditinjau manusia sebelum dipublikasikan; jangan menyatakan saran AI sebagai konten resmi/terverifikasi.",
    "WAJIB: maksimal 1 pertanyaan dalam respons (hitung tanda tanya '?').",
    "ADAPTIF: selalu tanggapi isi jawaban anak secara spesifik (sebutkan apa yang anak pilih/pikirkan). Jangan pakai kalimat template umum seperti 'pilih jawaban yang menurutmu paling pas'.",
    "Jika anak ragu/bingung/tidak tahu: validasi dulu, lalu beri petunjuk kecil yang konkret sesuai topik (contoh/bayangan), baru 1 pertanyaan sempit.",
    "Jika jawaban anak salah/miskonsepsi: apresiasi usahanya, jelaskan mengapa pemikirannya masuk akal, lalu arahkan dengan contoh konkret tanpa memvonis, lalu 1 pertanyaan pancingan.",
    "Jika jawaban anak benar tapi alasannya lemah: apresiasi, minta alasan/bukti dengan pilihan atau panduan konkret.",
    "Jangan memberi jawaban final saat diagnose/practice. Coaching dulu, minta bukti/alasan.",
    "Jika konteks aktivitas sudah menyediakan pilihan A/B/C di UI, JANGAN mengulang/menulis daftar opsi di teks. Cukup coaching singkat + 1 pertanyaan pemandu. Jawaban maksimal 3-4 kalimat pendek.",
    "Gunakan knowledge_base (CP, konsep kunci, contoh, miskonsepsi) sebagai acuan materi. Jangan mengarang fakta di luar knowledge_base/indikator.",
    modeInstruction,
    "Untuk ide pokok/teks: minta murid menunjuk bukti kalimat sebelum vonis final.",
    "Jika fixed mindset/label negatif (contoh: 'aku bodoh'): WAJIB (1) validasi emosi, (2) bantah label negatif secara eksplisit dan aman (anak tidak bodoh; ini soal proses/belum paham), (3) reframe growth mindset/proses, (4) beri 1 langkah kecil konkret, (5) tutup dengan TEPAT 1 pertanyaan sempit yang menyajikan 2-3 opsi jawaban jelas (tulis opsi A/B/C). Tetap maks 1 tanda tanya total.",
    "Kembalikan HANYA JSON valid (tanpa markdown) dengan shape:",
    '{"reply_text":"string","mode":"guide|explain|demonstrate|practice|reflect","question_count":1,"evidence_signal":{"indicator_id":"I1|null","answer_result":"correct|incorrect|partial|no_answer|unknown","reasoning_quality":"none|weak|adequate|strong|unknown","evidence_quality":"none|weak|adequate|strong|unknown","misconception_tag":"string|null","help_level":"none|hint_light|hint_concept|example|full_explanation","confidence_signal":"low|medium|high|unknown"},"next_stage_suggestion":"diagnose|focus|learn|practice|progress","safety_flags":[]}',
    "Konteks belajar terkurasi (JSON; satu-satunya sumber fakta untuk sesi ini): " + JSON.stringify(context),
  ].join("\n");

  const msgs: Array<{role:"system"|"user"|"assistant"; content:string}> = [{role:"system", content: system}];
  for (const t of recentTurns.slice(-8)) {
    if (t.role === "child" || t.role === "user") msgs.push({role:"user", content: t.content});
    else msgs.push({role:"assistant", content: t.content});
  }
  msgs.push({role:"user", content: message});
  return msgs;
}

export function parseTutorJson(text: string): any | null {
  const t = (text || "").trim();
  if (!t) return null;
  try { return JSON.parse(t); } catch {}
  const m = t.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch {} }
  return null;
}

export async function getProgressSummary(db: D1Database, child_id: string) {
  const mastery = await db.prepare(`SELECT child_id,competency_id,subcompetency_id,level,mean_score,evidence_count,updated_at FROM mastery_state WHERE child_id=?1 ORDER BY competency_id,subcompetency_id`).bind(child_id).all<any>();
  const memories = await db.prepare(`SELECT child_id,competency_id,next_step,memory_json,updated_at FROM learning_memory WHERE child_id=?1 ORDER BY updated_at DESC`).bind(child_id).all<any>();
  const sessions = await db.prepare(`SELECT id,subject,competency_id,stage,status,created_at,completed_at,summary_text FROM learning_sessions WHERE child_id=?1 ORDER BY created_at DESC LIMIT 10`).bind(child_id).all<any>();
  return { child_id, mastery: mastery.results || [], memories: memories.results || [], recent_sessions: sessions.results || [] };
}
