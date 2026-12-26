import { useEffect, useMemo, useRef, useState } from "react";
import {
  backoffDelayMs,
  buildSubmissionBody,
  classify409,
  clearPendingSubmission,
  getOrCreatePendingSubmission,
  loadPendingSubmission,
  markSubmissionCompleted,
  markSubmissionConflict,
  markSubmissionRetryable,
  savePendingSubmission,
  shouldApplySuccess,
  shouldRetryProcessing,
  type PendingSubmission,
} from "./learningSubmission";
import { Search, BookOpen, Brain, GraduationCap, X, ArrowLeft, CheckCircle2, Send } from "lucide-react";
import MathText from "./MathText";
import StimulusMedia from "./StimulusMedia";
import KiraAvatar from "./KiraAvatar";

type Stage = "diagnose" | "focus" | "learn" | "practice" | "progress";
type Msg = { role: "child" | "kira"; text: string };

const RAW_API = (import.meta.env.VITE_KIRA_API_URL as string | undefined)?.trim().replace(/[/]$/, "") || "";
const API_URL = RAW_API && !RAW_API.includes("feat-kira-response-playground-kira-api-preview")
  ? RAW_API
  : "https://kira-api-preview.psptskasa-officials.workers.dev";

const COMPETENCIES = [
  { id: "math_sd4_fractions_meaning_compare", grade: "SD Kelas 4", subject: "math", label: "Matematika", title: "Pecahan: makna dan perbandingan", desc: "Memahami arti pecahan dan membandingkan pecahan sederhana." },
  { id: "math_sd4_place_value_10000", grade: "SD Kelas 4", subject: "math", label: "Matematika", title: "Bilangan sampai 10.000", desc: "Memahami nilai tempat, membandingkan, dan menguraikan bilangan." },
  { id: "bi_sd4_main_idea", grade: "SD Kelas 4", subject: "bahasa_indonesia", label: "Bahasa Indonesia", title: "Ide pokok paragraf", desc: "Menemukan ide pokok dengan bukti kalimat dalam teks." },
  { id: "bi_sd4_sequence_events", grade: "SD Kelas 4", subject: "bahasa_indonesia", label: "Bahasa Indonesia", title: "Urutan peristiwa dalam teks", desc: "Memahami urutan peristiwa dan penanda waktu dengan bukti teks." },
];

const STAGE_LABEL: Record<Stage, string> = { diagnose: "Belajar", focus: "Belajar", learn: "Belajar", practice: "Latihan", progress: "Selesai" };
const MODE_DESC: Record<string, string> = { learn: "Bangun pemahaman konsep baru", practice: "Uji dan terapkan pemahamanmu" };

export default function LearningSession({ mode: initialMode = 'learn' as 'learn'|'practice' }: { mode?: 'learn'|'practice' }) {
  const [childId] = useState(() => "demo_child_sd4");
  const [selected, setSelected] = useState<typeof COMPETENCIES[number] | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>("diagnose");
  const [mode, setMode] = useState<"learn" | "practice">(initialMode);
  const [learnContent, setLearnContent] = useState<any>(null);
  const [supportMaterial, setSupportMaterial] = useState<any>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<{summary_text:string; next_step:string; level?:string} | null>(null);
  const [activity, setActivity] = useState<any>(null);
  const [selectedOption, setSelectedOption] = useState<string>("");
  const [reason, setReason] = useState("");
  const [matchingAnswers, setMatchingAnswers] = useState<Record<string,string>>({});
  const [selectedOptions, setSelectedOptions] = useState<string[]>([]);
  const [trueFalseAnswers, setTrueFalseAnswers] = useState<Record<string,boolean>>({});
  const [searchQuery, setSearchQuery] = useState("");
  const [pendingRecovery, setPendingRecovery] = useState<{ data: any; token: string } | null>(null);
  const [recoveryCheckComplete, setRecoveryCheckComplete] = useState(false);
  const requestGeneration = useRef(0);
  const pendingSubmissionRef = useRef<PendingSubmission | null>(null);
  const pendingSubmissionAbortRef = useRef<AbortController | null>(null);
  const browserStorage = typeof window !== "undefined" ? window.sessionStorage : null;

  function persistPendingSubmission(next: PendingSubmission | null, sid: string | null = sessionId) {
    pendingSubmissionRef.current = next;
    if (!sid) return;
    if (!next) {
      clearPendingSubmission(browserStorage, childId, sid);
      return;
    }
    // Never persist completed/conflict.
    if (next.status === "completed" || next.status === "conflict") {
      clearPendingSubmission(browserStorage, childId, sid);
      return;
    }
    savePendingSubmission(browserStorage, childId, sid, next);
  }

  function restorePendingSubmissionForSession(sid: string | null) {
    if (!sid) { pendingSubmissionRef.current = null; return; }
    const loaded = loadPendingSubmission(browserStorage, childId, sid);
    pendingSubmissionRef.current = loaded; // null if missing/corrupt/mismatched
  }

  function applyRecoveredSession(data: any, token: string) {
    pendingSubmissionRef.current = null;
    const competency = COMPETENCIES.find((item) => item.id === data?.session?.competency_id);
    if (!competency || !data?.session?.id) {
      setError("Topik sesi sebelumnya tidak tersedia pada versi ini. Pilih topik lain untuk memulai sesi baru.");
      setPendingRecovery(null);
      return;
    }
    setSelected(competency);
    setSessionId(data.session.id);
    setSessionToken(token);
    restorePendingSubmissionForSession(data.session.id);
    setStage(data.session.stage || "learn");
    setMode(data.mode === "practice" ? "practice" : "learn");
    setMessages(Array.isArray(data.messages) ? data.messages : []);
    setActivity(data.current_activity || null);
    setLearnContent(data.learn_content || null);
    setSupportMaterial(data.support_material || null);
    setSummary(data.summary || null);
    setSelectedOption("");
    setReason("");
    setMatchingAnswers({});
    setSelectedOptions([]);
    setTrueFalseAnswers({});
    setInput("");
    setPendingRecovery(null);
    setError(null);
  }

  function continueRecoveredSession() {
    if (pendingRecovery) applyRecoveredSession(pendingRecovery.data, pendingRecovery.token);
  }

  function chooseNewSession() {
    // Preserve the previous server session; replace its local token only after
    // the new session has been created successfully.
    setPendingRecovery(null);
    setError(null);
  }

  useEffect(() => {
    let cancelled = false;
    async function restorePreviousSession() {
      let token = "";
      try { token = window.localStorage.getItem("kira:session-token:" + childId) || ""; } catch {}
      if (!token) {
        if (!cancelled) setRecoveryCheckComplete(true);
        return;
      }
      try {
        const response = await fetch(`${API_URL}/v1/learning/sessions/restore?child_id=${encodeURIComponent(childId)}`, {
          method: "GET",
          headers: { "x-session-token": token },
        });
        const data = await response.json();
        if (cancelled) return;
        if (!response.ok) {
          if (response.status === 409) {
            setError(data?.message || "Sesi sebelumnya belum dapat dipulihkan dengan aman. Mulai sesi baru agar progres tidak keliru.");
          }
          if (response.status === 404 || response.status === 401) {
            try { window.localStorage.removeItem("kira:session-token:" + childId); } catch {}
          }
          return;
        }
        if (!data?.recoverable || !data?.session?.id) {
          setError(data?.message || "Sesi sebelumnya belum dapat dipulihkan dengan aman. Mulai sesi baru.");
          return;
        }
        if ((data.mode === "practice" ? "practice" : "learn") !== initialMode) {
          setPendingRecovery({ data, token });
          return;
        }
        applyRecoveredSession(data, token);
      } catch {
        if (!cancelled) setError("Koneksi untuk memulihkan sesi belum tersedia. Periksa jaringan lalu muat ulang halaman.");
      } finally {
        if (!cancelled) setRecoveryCheckComplete(true);
      }
    }
    void restorePreviousSession();
    return () => { cancelled = true; };
  }, [childId]);

  const visibleCompetencies = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase("id");
    return COMPETENCIES.filter((item) => !q || [item.grade, item.label, item.title, item.desc].some((value) => value.toLocaleLowerCase("id").includes(q)));
  }, [searchQuery]);
  const groupedCompetencies = useMemo(() => {
    const groups = new Map<string, Map<string, typeof COMPETENCIES>>();
    for (const item of visibleCompetencies) {
      if (!groups.has(item.grade)) groups.set(item.grade, new Map());
      const subjects = groups.get(item.grade)!;
      if (!subjects.has(item.label)) subjects.set(item.label, []);
      subjects.get(item.label)!.push(item);
    }
    return [...groups.entries()];
  }, [visibleCompetencies]);

  const canSend = useMemo(() => {
    if (!sessionId || !sessionToken || loading || !!summary) return false;
    if (activity?.type === "matching" && activity?.left?.length) {
      return activity.left.every((item: any) => !!matchingAnswers[item.id]);
    }
    if (activity?.type === "multi_select") return selectedOptions.length > 0;
    if (activity?.type === "true_false") return (activity?.statements || []).length > 0 && (activity.statements || []).every((item: any) => typeof trueFalseAnswers[item.id] === "boolean");
    if (activity?.options?.length) return !!selectedOption;
    return !!input.trim();
  }, [sessionId, sessionToken, input, loading, summary, activity, selectedOption, matchingAnswers, selectedOptions, trueFalseAnswers]);

  async function startSession(comp: typeof COMPETENCIES[number], chosenMode: 'learn'|'practice' = initialMode) {
    const requestId = ++requestGeneration.current;
    pendingSubmissionRef.current = null;
    setError(null); setLoading(true); setSummary(null); setMessages([]); setSelected(comp); setMode(chosenMode);
    try {
      const r = await fetch(`${API_URL}/v1/learning/sessions/start`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ child_id: childId, subject: comp.subject, competency_id: comp.id, mode: chosenMode }),
      });
      const data = await r.json();
      if (requestId !== requestGeneration.current) return;
      if (!r.ok) throw new Error(data?.error || "Gagal memulai sesi.");
      if (!data?.session?.id || !data?.session_token || !data?.tutor_opening?.reply_text) {
        throw new Error(data?.error || "Respons awal sesi tidak lengkap. Coba mulai lagi.");
      }
      setSessionId(data.session.id); setSessionToken(data.session_token);
      restorePendingSubmissionForSession(data.session.id);
      window.localStorage.setItem("kira:session-token:" + childId, data.session_token);
      setStage(data.session.stage || (chosenMode==='practice' ? 'practice' : 'learn'));
      setMode((data.mode as any) || chosenMode);
      setMessages([{ role: "kira", text: data.tutor_opening.reply_text }]);
      try { localStorage.setItem("kira:session-token:" + childId, data.session_token); localStorage.setItem("kira_demo_child_id", childId); } catch {}
      setActivity(data.current_activity || null);
      setLearnContent(data.learn_content || null);
      setSelectedOption(""); setReason(""); setMatchingAnswers({}); setSelectedOptions([]); setTrueFalseAnswers({});
    } catch (e: any) {
      if (requestId !== requestGeneration.current) return;
      setSessionId(null);
      setSessionToken(null);
      setError(e?.name === "AbortError" ? "Memulai sesi terlalu lama. Periksa koneksi lalu coba lagi." : (e.message || "Gagal memulai sesi."));
    }
    finally { if (requestId === requestGeneration.current) setLoading(false); }
  }

  async function sendMessage() {
    if (!canSend || !sessionId || !sessionToken) return;
    const requestId = requestGeneration.current;
    const requestSessionId = sessionId;
    const requestActivityId = String(activity?.activity_id || "");
    const text = input.trim();
    const chosen = activity?.options?.find((o:any)=>o.id===selectedOption);
    const isMatching = activity?.type === 'matching' && activity?.left?.length;
    const matchingDisplay = isMatching ? 'Jodohkan: ' + (activity.left||[]).map((l:any)=>{ const rr=(activity.right||[]).find((x:any)=>x.id===matchingAnswers[l.id]); return `${l.label} => ${rr ? rr.label : '?'}`; }).join('; ') : '';
    const multiDisplay = activity?.type === "multi_select" ? `Pilihan: ${selectedOptions.join(", ")}` : "";
    const tfDisplay = activity?.type === "true_false" ? (activity.statements || []).map((s:any)=>`${s.id}: ${trueFalseAnswers[s.id] ? "Benar" : "Salah"}`).join("; ") : "";
    const display = chosen ? `Pilihan: ${chosen.id}. ${chosen.label}${reason.trim() ? `\nAlasan: ${reason.trim()}` : (text ? `\nAlasan: ${text}` : "")}` : (isMatching ? matchingDisplay : (multiDisplay || tfDisplay || text));

    const bodyWithoutId = buildSubmissionBody({
      child_id: childId,
      session_token: sessionToken,
      activity_id: activity?.activity_id,
      message: text || display,
      ...(chosen ? { selected_option: selectedOption, reason: reason.trim() || text } : {}),
      ...(isMatching ? { matching_answer: matchingAnswers } : {}),
      ...(activity?.type === "multi_select" ? { selected_options: selectedOptions } : {}),
      ...(activity?.type === "true_false" ? { true_false_answers: trueFalseAnswers } : {}),
      ...(activity?.type === "short_answer" ? { text_answer: text } : {}),
    });
    const existingPending = pendingSubmissionRef.current;
    const pending = getOrCreatePendingSubmission(existingPending, {
      sessionId: requestSessionId,
      activityId: requestActivityId,
      bodyWithoutId,
    });
    const reusedSameAttempt = !!(
      existingPending &&
      existingPending.submissionId === pending.submissionId &&
      existingPending.fingerprint === pending.fingerprint &&
      existingPending.status !== "completed" &&
      existingPending.status !== "conflict"
    );
    persistPendingSubmission(pending, requestSessionId);
    const requestBody = pending.body; // stable for retries (same submission_id + same payload)

    const lastMsg = messages[messages.length - 1];
    const alreadyShown = lastMsg?.role === "child" && lastMsg.text === display;
    // Add optimistic child message only for a fresh attempt (not same retry after timeout/202/manual resend)
    const shouldAddOptimistic = !(reusedSameAttempt && alreadyShown);
    setInput(""); setError(null); setLoading(true);
    if (shouldAddOptimistic) {
      setMessages((m) => {
        const last = m[m.length - 1];
        if (last?.role === "child" && last.text === display) return m;
        return [...m, { role: "child", text: display }];
      });
    }

    const applySuccessSnapshot = (data: any) => {
      if (requestId !== requestGeneration.current || requestSessionId !== sessionId) return false;
      if (pendingSubmissionRef.current?.submissionId && pendingSubmissionRef.current.submissionId !== requestBody.submission_id) return false;
      setStage(data.stage || stage);
      setMode(data.mode || ((data.stage || stage) === "practice" ? "practice" : "learn"));
      if (data.learn_content) setLearnContent(data.learn_content);
      if (data.support_material) setSupportMaterial(data.support_material);
      setMessages((m) => [...m, { role: "kira", text: data.reply?.reply_text || "Maaf, KIRA belum bisa merespons." }]);
      const sameActivityRemains = !!data.current_activity && data.current_activity.activity_id === activity?.activity_id;
      // Server snapshot is source of truth for activity/selection state.
      setActivity(data.current_activity || null);
      setSelectedOption(sameActivityRemains && chosen ? selectedOption : "");
      setReason("");
      setSelectedOptions([]);
      setTrueFalseAnswers({});
      setMatchingAnswers({});
      persistPendingSubmission(markSubmissionCompleted(pendingSubmissionRef.current), requestSessionId);
      return true;
    };

    const restoreForRetryableFailure = (messageText: string) => {
      if (requestId !== requestGeneration.current || requestSessionId !== sessionId) return;
      setMessages((m) => {
        const last = m[m.length - 1];
        if (last?.role === "child" && last.text === display) return m.slice(0, -1);
        return m;
      });
      setInput(text);
      persistPendingSubmission(markSubmissionRetryable(pendingSubmissionRef.current), requestSessionId);
      setError(messageText);
    };

    const handleTerminalConflict = (msg: string, code?: string) => {
      if (requestId !== requestGeneration.current || requestSessionId !== sessionId) return;
      const kind = classify409(msg, code);
      if (kind === "stale_activity") {
        setMessages((m) => {
          const last = m[m.length - 1];
          if (last?.role === "child" && last.text === display) return m.slice(0, -1);
          return m;
        });
        setInput(text);
        setActivity(null);
        setSelectedOption("");
        setReason("");
        setSelectedOptions([]);
        setTrueFalseAnswers({});
        setMatchingAnswers({});
        persistPendingSubmission(null, requestSessionId); // new attempt/state needed after resync
        setError("Sesi dan soal sudah tidak sinkron. Muat ulang sesi/topik agar jawaban tidak terkirim ke soal yang keliru.");
        return;
      }
      // Payload/id conflict (or other conflict): do NOT retry same submission_id.
      persistPendingSubmission(markSubmissionConflict(pendingSubmissionRef.current), requestSessionId);
      setMessages((m) => {
        const last = m[m.length - 1];
        if (last?.role === "child" && last.text === display) return m.slice(0, -1);
        return m;
      });
      setInput(text);
      setError(msg || "Terjadi konflik pengiriman. Coba kirim ulang jawabanmu.");
    };

    const maxProcessingPolls = 4;
    let processingPoll = 0;
    try {
      while (true) {
        if (requestId !== requestGeneration.current || requestSessionId !== sessionId) return;
        const ctrl = new AbortController();
        pendingSubmissionAbortRef.current = ctrl;
        const timer = setTimeout(() => ctrl.abort(), 25000);
        let r: Response;
        try {
          r = await fetch(`${API_URL}/v1/learning/sessions/${sessionId}/message`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(requestBody),
            signal: ctrl.signal,
          });
        } finally {
          clearTimeout(timer);
          if (pendingSubmissionAbortRef.current === ctrl) pendingSubmissionAbortRef.current = null;
        }

        let data: any = null;
        try { data = await r.json(); } catch { data = null; }
        if (requestId !== requestGeneration.current || requestSessionId !== sessionId) return;
        if (pendingSubmissionRef.current?.submissionId && pendingSubmissionRef.current.submissionId !== requestBody.submission_id) return;

        if (shouldApplySuccess(r.status)) {
          applySuccessSnapshot(data);
          return;
        }

        if (shouldRetryProcessing(r.status)) {
          // Keep same submission_id+payload. Bounded backoff.
          processingPoll += 1;
          if (processingPoll > maxProcessingPolls) {
            restoreForRetryableFailure("Jawabanmu sedang diproses. Coba kirim ulang sebentar lagi (jawaban yang sama akan dilanjutkan).");
            return;
          }
          const waitMs = backoffDelayMs(processingPoll, Number(data?.retry_after_ms));
          await new Promise((resolve) => setTimeout(resolve, waitMs));
          continue;
        }

        if (r.status === 409) {
          handleTerminalConflict(String(data?.error || "Konflik pengiriman."), typeof data?.code === "string" ? data.code : undefined);
          return;
        }

        if (r.status === 400) {
          // Validation error. Do not auto-retry; user must correct input.
          persistPendingSubmission(markSubmissionConflict(pendingSubmissionRef.current), requestSessionId);
          setMessages((m) => {
            const last = m[m.length - 1];
            if (last?.role === "child" && last.text === display) return m.slice(0, -1);
            return m;
          });
          setInput(text);
          setError(data?.error || "Periksa jawabanmu lalu coba lagi.");
          return;
        }

        // Other non-ok: keep retryable for same logical attempt, but don't loop.
        restoreForRetryableFailure(data?.error || "Gagal mengirim pesan. Jawabanmu tetap tersedia untuk dikirim ulang.");
        return;
      }
    } catch (e: any) {
      if (requestId !== requestGeneration.current || requestSessionId !== sessionId) return;
      // Timeout/network: keep same submission_id+payload for retry (server may have committed).
      const msg = e?.name === "AbortError"
        ? "Respons KIRA terlalu lama. Jawabanmu tetap tersedia untuk dikirim ulang (akan memakai percobaan yang sama)."
        : "Koneksi terputus. Jawabanmu tetap tersedia untuk dikirim ulang (akan memakai percobaan yang sama).";
      restoreForRetryableFailure(msg);
    } finally {
      if (requestId === requestGeneration.current) setLoading(false);
    }
  }

  async function completeSession() {
    if (!sessionId || !sessionToken || loading) return;
    const requestId = requestGeneration.current;
    const requestSessionId = sessionId;
    setLoading(true); setError(null);
    try {
      const r = await fetch(`${API_URL}/v1/learning/sessions/${requestSessionId}/complete`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ child_id: childId, session_token: sessionToken }),
      });
      const data = await r.json();
      if (requestId !== requestGeneration.current || requestSessionId !== sessionId) return;
      if (!r.ok) throw new Error(data?.error || "Gagal menyelesaikan sesi.");
      setStage("progress");
      setSummary({ summary_text: data.summary_text, next_step: data.next_step, level: data.mastery?.level });
    } catch (e: any) {
      if (requestId !== requestGeneration.current || requestSessionId !== sessionId) return;
      setError(e.message || "Gagal menyelesaikan sesi.");
    } finally {
      if (requestId === requestGeneration.current && requestSessionId === sessionId) setLoading(false);
    }
  }

  function reset() {
    // Invalidate in-flight work before clearing loading so stale finally blocks
    // cannot keep the catalog locked or clear a newer request's loading state.
    requestGeneration.current += 1;
    try { pendingSubmissionAbortRef.current?.abort(); } catch {}
    pendingSubmissionAbortRef.current = null;
    if (sessionId) clearPendingSubmission(browserStorage, childId, sessionId);
    pendingSubmissionRef.current = null;
    setLoading(false);
    try { window.localStorage.removeItem("kira:session-token:" + childId); } catch {}
    setPendingRecovery(null); setSessionId(null); setSessionToken(null); setMessages([]);
    setSelected(null); setSummary(null); setError(null); setStage("diagnose"); setInput("");
    setLearnContent(null); setSupportMaterial(null); setActivity(null); setMode(initialMode);
    setSelectedOption(""); setReason(""); setMatchingAnswers({}); setSelectedOptions([]);
    setTrueFalseAnswers({});
  }

  return (
    <section className="session-page" aria-labelledby="session-title">
      <div className="session-heading session-heading-with-avatar">
        <div className="session-heading-copy">
          <span className="coach-kicker">SLICE MVP</span>
          <h1 id="session-title">{mode === 'learn' ? 'Belajar dengan KIRA' : 'Latihan dengan KIRA'}</h1>
          <p>{mode === 'learn'
            ? 'Mulai dari materi dulu. Pahami konsepnya, lalu jawab pertanyaan pemandu dengan kata-katamu.'
            : 'Coba terapkan pemahamanmu lewat soal. Jawab sendiri dulu, KIRA akan memberi umpan balik.'}</p>
        </div>
        <KiraAvatar
          expression={loading ? "mendengarkan" : summary ? "refleksi" : stage === "practice" ? "fokus" : stage === "learn" || stage === "focus" ? "berpikir" : "ceria"}
          alt="Ekspresi KIRA selama sesi belajar"
          className="session-kira-avatar"
        />
      </div>

      {pendingRecovery && !sessionId && (
        <div role="alertdialog" aria-modal="true" aria-labelledby="recovery-choice-title" aria-describedby="recovery-choice-description" style={{ margin: "12px 0", padding: 16, border: "1px solid #bfdbfe", borderRadius: 14, background: "#eff6ff", color: "#1e3a8a" }}>
          <strong id="recovery-choice-title">Ada sesi {pendingRecovery.data.mode === "practice" ? "Latihan" : "Belajar"} yang belum selesai.</strong>
          <p id="recovery-choice-description">
            Topik: {COMPETENCIES.find((item) => item.id === pendingRecovery.data.session?.competency_id)?.title || "Topik sebelumnya"}.
            Kamu sedang membuka mode {initialMode === "learn" ? "Belajar" : "Latihan"}. Pilih apakah ingin melanjutkan sesi lama atau memulai sesi baru. Progres sesi lama tidak akan dihapus.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <button type="button" className="session-card-cta" onClick={continueRecoveredSession}>
              Lanjutkan sesi {pendingRecovery.data.mode === "practice" ? "Latihan" : "Belajar"}
            </button>
            <button type="button" className="session-card-cta" onClick={chooseNewSession}>
              Mulai sesi {initialMode === "learn" ? "Belajar" : "Latihan"} baru
            </button>
          </div>
        </div>
      )}

      {!sessionId && !recoveryCheckComplete && (
        <p role="status" aria-live="polite" className="session-loading">Memeriksa sesi sebelumnya...</p>
      )}

      {!sessionId && recoveryCheckComplete && !pendingRecovery && (
        <section className="material-browser" aria-label="Pilih materi belajar">
          <div className="material-browser-heading">
            <div>
              <span className="material-browser-kicker"><GraduationCap size={16} /> PUSTAKA BELAJAR</span>
              <h2>{initialMode === "learn" ? "Temukan materi untuk dipelajari" : "Pilih topik untuk berlatih"}</h2>
              <p>Materi disusun berdasarkan kelas dan mata pelajaran. Cari topik yang ingin kamu pelajari.</p>
            </div>
            <span className="material-count">{visibleCompetencies.length} topik</span>
          </div>
          <label className="material-search">
            <Search size={19} aria-hidden="true" />
            <input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Cari kelas, mata pelajaran, atau topik..." aria-label="Cari materi" />
            {searchQuery && <button type="button" onClick={() => setSearchQuery("")} aria-label="Hapus pencarian"><X size={17} /></button>}
          </label>
          {groupedCompetencies.length ? groupedCompetencies.map(([grade, subjects]) => (
            <section className="material-grade-group" key={grade}>
              <h3><GraduationCap size={18} /> {grade}</h3>
              {[...subjects.entries()].map(([subject, items]) => (
                <div className="material-subject-group" key={subject}>
                  <h4>{subject === "Matematika" ? <Brain size={17} /> : <BookOpen size={17} />} {subject}</h4>
                  <div className="session-cards">
                    {items.map((c) => (
                      <article key={c.id} className="session-card">
                        <span className="session-card-subject">{c.grade} Â· {c.label}</span>
                        <strong>{c.title}</strong>
                        <p>{c.desc}</p>
                        <button className="session-card-cta" onClick={() => startSession(c, initialMode)} disabled={loading}>
                          {loading && selected?.id === c.id ? "Memulai..." : <>{initialMode === "learn" ? <BookOpen size={17} /> : <Brain size={17} />} {initialMode === "learn" ? "Mulai Belajar" : "Mulai Latihan"}</>}
                        </button>
                      </article>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          )) : (
            <div className="material-empty"><Search size={24} /><strong>Materi belum ditemukan</strong><p>Coba kata kunci lain, misalnya â€œpecahanâ€ atau â€œide pokokâ€.</p></div>
          )}
        </section>
      )}

      {sessionId && (
        <div className="session-workspace">
          <div className="session-meta">
            <div><span className="session-pill">{selected?.label}</span><span className="session-pill stage">{STAGE_LABEL[stage]}</span><span style={{marginLeft:8,fontSize:12,color:'#4b5563'}}>{MODE_DESC[mode] || ''}</span></div>
            <div className="session-meta-actions">
              <button className="session-link" onClick={reset}><ArrowLeft size={15} /> Ganti topik</button>
              {!summary && !(stage === "progress" && !activity) && <button className="session-link" onClick={completeSession} disabled={loading}><CheckCircle2 size={15} /> Selesaikan sesi</button>}
            </div>
          </div>

          {mode === 'learn' && learnContent && (
            <div style={{background:'#eff6ff', border:'1px solid #bfdbfe', borderRadius:14, padding:16, marginBottom:12}}>
              <div style={{fontSize:12, fontWeight:700, color:'#1d4ed8', marginBottom:6}}>Materi belajar Â· pahami dulu sebelum menjawab</div>
              {learnContent.objective && <div style={{fontSize:13, color:'#1e3a8a', marginBottom:10}}><strong>Tujuan belajar:</strong> <MathText text={String(learnContent.objective)} /></div>}
              <div style={{background:'#fff', borderRadius:10, padding:12, marginBottom:10}}>
                <div style={{fontSize:12, fontWeight:700, color:'#374151', marginBottom:6}}>Cerita / konteks</div>
                <div style={{fontSize:14, color:'#111827', lineHeight:1.7}}><MathText text={String(learnContent.stimulus || 'Perhatikan materi berikut.')} /></div>
              </div>
              {(learnContent.visual || learnContent.media) && <StimulusMedia visualId={learnContent.visual} media={learnContent.media} competencyId={selected?.id ?? null} mode={mode} />}
              {learnContent.modeling && <div style={{background:'#fff', borderRadius:10, padding:12, lineHeight:1.7, fontSize:14, color:'#374151'}}><div style={{fontSize:12, fontWeight:700, color:'#374151', marginBottom:6}}>Contoh / konsep</div><MathText text={String(learnContent.modeling)} /></div>}
              <div style={{marginTop:10, fontSize:12, color:'#1d4ed8'}}>Setelah baca materi, jawab pertanyaan pemandu dari KIRA di bawah.</div>
            </div>
          )}
          {mode === 'practice' && !summary && (
            <div style={{background:'#f0fdf4', border:'1px solid #bbf7d0', borderRadius:14, padding:'10px 14px', marginBottom:12, fontSize:13, color:'#166534'}}>
              <strong>Mode Latihan</strong> â€” coba jawab sendiri dulu. KIRA akan memberi umpan balik, bukan jawaban langsung.
            </div>
          )}


          {supportMaterial && (
            <div style={{background:'#fff7ed', border:'1px solid #fed7aa', borderRadius:14, padding:14, marginBottom:12}}>
              <div style={{fontSize:12, fontWeight:700, color:'#c2410c', marginBottom:6}}>Bantuan visual / penjelasan</div>
              {supportMaterial.explanation && <div style={{fontSize:14, color:'#7c2d12', lineHeight:1.7, marginBottom:8}}><MathText text={String(supportMaterial.explanation)} /></div>}
              {supportMaterial.example && <div style={{background:'#fff', borderRadius:10, padding:10, fontSize:13, color:'#374151', lineHeight:1.7, marginBottom:8}}><strong>Contoh:</strong> <MathText text={String(supportMaterial.example).replace(/^Contoh:\s*/i,'')} /></div>}
              {(supportMaterial.visual || supportMaterial.media) && <StimulusMedia visualId={supportMaterial.visual} media={supportMaterial.media} competencyId={selected?.id ?? null} mode={mode} />}
              {supportMaterial.prompt_hint && <div style={{fontSize:12, color:'#9a3412', marginTop:8}}><MathText text={String(supportMaterial.prompt_hint)} /></div>}
            </div>
          )}          <div className="session-chat" aria-live="polite">
            {messages.map((m, i) => (
              <div key={i} className={`session-msg ${m.role}`}>
                <span className="session-msg-role">{m.role === "kira" ? "KIRA" : "Kamu"}</span>
                <p><MathText text={m.text} /></p>
              </div>
            ))}
            {loading && <p className="session-loading">KIRA sedang berpikir...</p>}
          </div>

          {summary && (
            <div className="session-summary">
              <strong>Ringkasan belajar</strong>
              <p><MathText text={summary.summary_text} /></p>
              <p><b>Langkah berikutnya:</b> <MathText text={summary.next_step} /></p>
              <button className="coach-primary" onClick={reset}>Pilih topik lain</button>
            </div>
          )}

          {!summary && activity && (
            <div className="session-answer" key={activity?.activity_id || "no-activity"}>
              {activity?.context && (
                <div style={{background:'#fff', border:'1px solid #d1fae5', borderRadius:12, padding:'12px 14px', marginBottom:8, fontSize:14, color:'#111827', lineHeight:1.7}}>
                  <strong style={{display:'block', marginBottom:5}}>Bacaan / situasi soal</strong>
                  <MathText text={String(activity.context)} />
                </div>
              )}
              {activity?.prompt && (
                <div style={{background:'#fff', border:'1px solid #e5e7eb', borderRadius:12, padding:'10px 12px', marginBottom:8, fontSize:14, color:'#111827'}}>
                  <strong>Pertanyaan:</strong> {activity.prompt}
                </div>
              )}
              {(activity?.visual || activity?.media) && <StimulusMedia visualId={activity.visual} media={activity.media} competencyId={selected?.id ?? null} mode={mode} />}
              {activity?.type === "true_false" && activity?.statements?.length > 0 && (
                <div className="session-options" style={{display:"grid",gap:10,marginBottom:12}}>
                  {activity.statements.map((item:any)=>(
                    <div key={item.id} style={{background:"#fff",border:"1px solid #e5e7eb",borderRadius:10,padding:12}}>
                      <p style={{margin:"0 0 10px"}}><strong>{item.id}.</strong> {item.text}</p>
                      <div style={{display:"flex",gap:8}}>
                        {[true,false].map((value)=><button key={String(value)} type="button" className={trueFalseAnswers[item.id]===value?"session-option selected":"session-option"} aria-pressed={trueFalseAnswers[item.id]===value} onClick={()=>setTrueFalseAnswers(current=>({...current,[item.id]:value}))} disabled={loading}>{value?"Benar":"Salah"}</button>)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {activity?.type === "multi_select" && activity?.options?.length > 0 && (
                <div className="session-options" role="group" aria-label="Pilih semua jawaban yang benar">
                  <p style={{margin:"0 0 8px",fontSize:13}}>Pilih semua jawaban yang benar.</p>
                  {activity.options.map((opt:any)=>{const active=selectedOptions.includes(opt.id);return <button key={opt.id} type="button" className={`session-option${active?" selected":""}`} aria-pressed={active} onClick={()=>setSelectedOptions(current=>active?current.filter(id=>id!==opt.id):[...current,opt.id])} disabled={loading}><span className="session-option-id">{opt.id}</span><span><MathText text={String(opt.label)} /></span></button>;})}
                </div>
              )}
              {activity?.type === "matching" && activity?.left?.length > 0 && (
                <div className="session-matching" style={{display:"grid", gap:10, marginBottom:12}}>
                  {activity.left.map((item: any) => (
                    <label key={item.id} style={{display:"grid", gridTemplateColumns:"minmax(0,1fr) minmax(150px,1fr)", gap:10, alignItems:"center", background:"#fff", border:"1px solid #e5e7eb", borderRadius:10, padding:10}}>
                      <span>{item.label}</span>
                      <select aria-label={`Pasangan untuk ${item.label}`} value={matchingAnswers[item.id] || ""} onChange={(e)=>setMatchingAnswers((current)=>({...current,[item.id]:e.target.value}))} disabled={loading} className="session-input">
                        <option value="">Pilih pasangan</option>
                        {(activity.right || []).map((option: any)=><option key={option.id} value={option.id}>{option.id}. {option.label}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
              )}
              {activity?.options?.length > 0 && activity?.type !== "matching" && activity?.type !== "multi_select" && (
                <div className="session-options" role="radiogroup" aria-label={activity.type === "fill_blank" ? "Pilih kata untuk melengkapi kalimat" : "Pilih jawaban"}>
                  {activity.options.map((opt: any) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`session-option${selectedOption===opt.id ? " selected" : ""}`}
                      aria-pressed={selectedOption===opt.id}
                      onClick={()=>setSelectedOption(opt.id)}
                      disabled={loading}
                    >
                      <span className="session-option-id">{opt.id}</span>
                      <span><MathText text={String(opt.label)} /></span>
                    </button>
                  ))}
                </div>
              )}
              {activity?.ask_reason && activity?.options?.length > 0 && activity?.type !== "matching" && activity?.type !== "multi_select" && (
                <label className="session-reason">
                  <span>{activity.reason_prompt || "Kenapa kamu memilih itu?"}</span>
                  <input className="session-input" value={reason} onChange={(e)=>setReason(e.target.value)} placeholder="Tulis alasan singkatmu..." maxLength={400} disabled={loading} />
                </label>
              )}
              <div className="session-input-row">
                {!activity?.options?.length && activity?.type !== "matching" && activity?.type !== "true_false" && (
                  <input className="session-input" value={input} onChange={(e)=>setInput(e.target.value)} placeholder="Tulis jawabanmu..." onKeyDown={(e)=>{ if(e.key==='Enter') sendMessage(); }} maxLength={1200} />
                )}
                {activity?.options?.length > 0 && !activity?.ask_reason && activity?.type !== "matching" && (
                  <input className="session-input" value={input} onChange={(e)=>setInput(e.target.value)} placeholder="Catatan (opsional)..." onKeyDown={(e)=>{ if(e.key==='Enter') sendMessage(); }} maxLength={400} />
                )}
                <button className="coach-primary" onClick={sendMessage} disabled={!canSend}><Send size={16} /> Kirim</button>
              </div>
            </div>
          )}
          {!summary && !activity && stage === "progress" && (
            <div className="session-answer" role="status">
              <h3>{mode === "practice" ? "Latihan selesai" : "Tahap Belajar selesai"}</h3>
              <p>{mode === "practice"
                ? "Kamu sudah menyelesaikan rangkaian latihan untuk topik ini. Lanjutkan untuk melihat ringkasan dan saran belajar berikutnya."
                : "Kamu sudah menyelesaikan pertanyaan pemandu untuk topik ini. Lanjutkan untuk melihat ringkasan dan langkah berikutnya."}</p>
              <button className="coach-primary" onClick={completeSession} disabled={loading}>
                <CheckCircle2 size={16} /> {mode === "practice" ? "Lihat ringkasan latihan" : "Lihat ringkasan belajar"}
              </button>
            </div>
          )}
        </div>
      )}
      {error && <p className="session-error" role="alert">{error}</p>}
    </section>
  );
}




