import { useMemo, useState } from "react";
import FractionVisual from "./FractionVisual";

type Stage = "diagnose" | "focus" | "learn" | "practice" | "progress";
type Msg = { role: "child" | "kira"; text: string };

const RAW_API = (import.meta.env.VITE_KIRA_API_URL as string | undefined)?.replace(/\/$/, "") || "";
const API_URL = RAW_API && !RAW_API.includes("feat-kira-response-playground-kira-api-preview")
  ? RAW_API
  : "https://kira-api-preview.psptskasa-officials.workers.dev";

const COMPETENCIES = [
  { id: "math_sd4_fractions_meaning_compare", subject: "math", label: "Matematika", title: "Pecahan: makna dan perbandingan", desc: "Memahami arti pecahan dan membandingkan pecahan sederhana." },
  { id: "bi_sd4_main_idea", subject: "bahasa_indonesia", label: "Bahasa Indonesia", title: "Ide pokok paragraf", desc: "Menemukan ide pokok dengan bukti kalimat dalam teks." },
];

const STAGE_LABEL: Record<Stage, string> = { diagnose: "Belajar (Diagnosa)", focus: "Belajar (Fokus)", learn: "Belajar", practice: "Latihan", progress: "Progress" };

export default function LearningSession() {
  const [childId] = useState(() => "demo_child_sd4");
  const [selected, setSelected] = useState<typeof COMPETENCIES[number] | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>("diagnose");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<{summary_text:string; next_step:string; level?:string} | null>(null);
  const [activity, setActivity] = useState<any>(null);
  const [selectedOption, setSelectedOption] = useState<string>("");
  const [reason, setReason] = useState("");

  const canSend = useMemo(() => {
    if (!sessionId || !sessionToken || loading || !!summary) return false;
    if (activity?.options?.length) return !!selectedOption;
    return !!input.trim();
  }, [sessionId, sessionToken, input, loading, summary, activity, selectedOption]);

  async function startSession(comp: typeof COMPETENCIES[number]) {
    setError(null); setLoading(true); setSummary(null); setMessages([]); setSelected(comp);
    try {
      const r = await fetch(`${API_URL}/v1/learning/sessions/start`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ child_id: childId, subject: comp.subject, competency_id: comp.id }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error || "Gagal memulai sesi.");
      setSessionId(data.session.id); setSessionToken(data.session_token);
      window.localStorage.setItem("kira:session-token:" + childId, data.session_token);
      setStage(data.session.stage || "diagnose");
      setMessages([{ role: "kira", text: data.tutor_opening.reply_text }]);
      try { localStorage.setItem("kira:session-token:" + childId, data.session_token); localStorage.setItem("kira_demo_child_id", childId); } catch {}
      setActivity(data.current_activity || null);
      setSelectedOption(""); setReason("");
    } catch (e: any) { setError(e.message || "Gagal memulai sesi."); }
    finally { setLoading(false); }
  }

  async function sendMessage() {
    if (!canSend || !sessionId || !sessionToken) return;
    const text = input.trim();
    const chosen = activity?.options?.find((o:any)=>o.id===selectedOption);
    const display = chosen ? `Pilihan: ${chosen.id}. ${chosen.label}${reason.trim() ? `\nAlasan: ${reason.trim()}` : ""}${text ? `\nCatatan: ${text}` : ""}` : text;
    setInput(""); setError(null); setLoading(true);
    setMessages((m) => [...m, { role: "child", text: display }]);
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 25000);
      const r = await fetch(`${API_URL}/v1/learning/sessions/${sessionId}/message`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ child_id: childId, session_token: sessionToken, message: text || display, ...(chosen ? { selected_option: selectedOption, reason: reason.trim() } : {}) }),
      signal: ctrl.signal,
      });
      clearTimeout(timer);
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error || "Gagal mengirim pesan.");
      setStage(data.stage || stage);
      setMessages((m) => [...m, { role: "kira", text: data.reply?.reply_text || "Maaf, KIRA belum bisa merespons." }]);
      setSelectedOption(""); setReason("");
      if (data.current_activity) setActivity(data.current_activity);
      else if (chosen) setActivity(null);
    } catch (e: any) { setError(e?.name === "AbortError" ? "Respons KIRA terlalu lama. Coba kirim lagi." : (e.message || "Gagal mengirim pesan.")); }
    finally { setLoading(false); }
  }

  async function completeSession() {
    if (!sessionId || !sessionToken || loading) return;
    setLoading(true); setError(null);
    try {
      const r = await fetch(`${API_URL}/v1/learning/sessions/${sessionId}/complete`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ child_id: childId, session_token: sessionToken }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error || "Gagal menyelesaikan sesi.");
      setStage("progress");
      setSummary({ summary_text: data.summary_text, next_step: data.next_step, level: data.mastery?.level });
    } catch (e: any) { setError(e.message || "Gagal menyelesaikan sesi."); }
    finally { setLoading(false); }
  }

  function reset() { setSessionId(null); setSessionToken(null); setMessages([]); setSelected(null); setSummary(null); setError(null); setStage("diagnose"); setInput(""); }

  return (
    <section className="session-page" aria-labelledby="session-title">
      <div className="session-heading">
        <span className="coach-kicker">SLICE MVP</span>
        <h1 id="session-title">Belajar dengan KIRA</h1>
        <p>Pilih satu topik, lalu belajar langkah demi langkah. KIRA akan menemani, bukan langsung memberi jawaban.</p>
      </div>

      {!sessionId && (
        <div className="session-cards">
          {COMPETENCIES.map((c) => (
            <button key={c.id} className="session-card" onClick={() => startSession(c)} disabled={loading}>
              <span className="session-card-subject">{c.label} - SD Kelas 4</span>
              <strong>{c.title}</strong>
              <p>{c.desc}</p>
              <span className="session-card-cta">{loading && selected?.id===c.id ? "Memulai..." : "Mulai sesi"}</span>
            </button>
          ))}
        </div>
      )}

      {sessionId && (
        <div className="session-workspace">
          <div className="session-meta">
            <div><span className="session-pill">{selected?.label}</span><span className="session-pill stage">{STAGE_LABEL[stage]}</span></div>
            <div className="session-meta-actions">
              <button className="session-link" onClick={reset}>Ganti topik</button>
              {!summary && <button className="session-link" onClick={completeSession} disabled={loading}>Selesaikan sesi</button>}
            </div>
          </div>

          <FractionVisual competencyId={selected?.id ?? null} />

          <div className="session-chat" aria-live="polite">
            {messages.map((m, i) => (
              <div key={i} className={`session-msg ${m.role}`}>
                <span className="session-msg-role">{m.role === "kira" ? "KIRA" : "Kamu"}</span>
                <p>{m.text}</p>
              </div>
            ))}
            {loading && <p className="session-loading">KIRA sedang berpikir...</p>}
          </div>

          {summary && (
            <div className="session-summary">
              <strong>Ringkasan belajar</strong>
              <p>{summary.summary_text}</p>
              <p><b>Langkah berikutnya:</b> {summary.next_step}</p>
              <button className="coach-primary" onClick={reset}>Pilih topik lain</button>
            </div>
          )}

          {!summary && (
            <div className="session-answer">
              {activity?.options?.length > 0 && (
                <div className="session-options" role="radiogroup" aria-label="Pilih jawaban">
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
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              )}
              {activity?.ask_reason && activity?.options?.length > 0 && (
                <label className="session-reason">
                  <span>{activity.reason_prompt || "Kenapa kamu memilih itu?"}</span>
                  <input className="session-input" value={reason} onChange={(e)=>setReason(e.target.value)} placeholder="Tulis alasan singkatmu..." maxLength={400} disabled={loading} />
                </label>
              )}
              <div className="session-input-row">
                {!activity?.options?.length && (
                  <input className="session-input" value={input} onChange={(e)=>setInput(e.target.value)} placeholder="Tulis jawabanmu..." onKeyDown={(e)=>{ if(e.key==='Enter') sendMessage(); }} maxLength={1200} />
                )}
                {activity?.options?.length > 0 && !activity?.ask_reason && (
                  <input className="session-input" value={input} onChange={(e)=>setInput(e.target.value)} placeholder="Catatan (opsional)..." onKeyDown={(e)=>{ if(e.key==='Enter') sendMessage(); }} maxLength={400} />
                )}
                <button className="coach-primary" onClick={sendMessage} disabled={!canSend}>Kirim</button>
              </div>
            </div>
          )}
          {error && <p className="session-error">{error}</p>}
        </div>
      )}
    </section>
  );
}




