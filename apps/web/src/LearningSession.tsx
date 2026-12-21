import { useMemo, useState } from "react";
import StimulusMedia from "./StimulusMedia";
import KiraAvatar from "./KiraAvatar";

type Stage = "diagnose" | "focus" | "learn" | "practice" | "progress";
type Msg = { role: "child" | "kira"; text: string };

const RAW_API = (import.meta.env.VITE_KIRA_API_URL as string | undefined)?.replace(/\/$/, "") || "";
// Honor the branch-specific Worker URL injected by the Pages Preview build.
const API_URL = RAW_API || "https://feat-kira-response-playground-kira-api-preview.psptskasa-officials.workers.dev";

const COMPETENCIES = [
  { id: "math_sd4_fractions_meaning_compare", subject: "math", label: "Matematika", title: "Pecahan: makna dan perbandingan", desc: "Memahami arti pecahan dan membandingkan pecahan sederhana." },
  { id: "math_sd4_place_value_10000", subject: "math", label: "Matematika", title: "Bilangan sampai 10.000", desc: "Memahami nilai tempat, membandingkan, dan menguraikan bilangan." },
  { id: "bi_sd4_main_idea", subject: "bahasa_indonesia", label: "Bahasa Indonesia", title: "Ide pokok paragraf", desc: "Menemukan ide pokok dengan bukti kalimat dalam teks." },
  { id: "bi_sd4_sequence_events", subject: "bahasa_indonesia", label: "Bahasa Indonesia", title: "Urutan peristiwa dalam teks", desc: "Memahami urutan peristiwa dan penanda waktu dengan bukti teks." },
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

  const canSend = useMemo(() => {
    if (!sessionId || !sessionToken || loading || !!summary) return false;
    if (activity?.type === "matching" && activity?.left?.length) {
      return activity.left.every((item: any) => !!matchingAnswers[item.id]);
    }
    if (activity?.options?.length) return !!selectedOption;
    return !!input.trim();
  }, [sessionId, sessionToken, input, loading, summary, activity, selectedOption, matchingAnswers]);

  async function startSession(comp: typeof COMPETENCIES[number], chosenMode: 'learn'|'practice' = initialMode) {
    setError(null); setLoading(true); setSummary(null); setMessages([]); setSelected(comp); setMode(chosenMode);
    try {
      const r = await fetch(`${API_URL}/v1/learning/sessions/start`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ child_id: childId, subject: comp.subject, competency_id: comp.id, mode: chosenMode }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error || "Gagal memulai sesi.");
      if (!data?.session?.id || !data?.session_token || !data?.tutor_opening?.reply_text) {
        throw new Error(data?.error || "Respons awal sesi tidak lengkap. Coba mulai lagi.");
      }
      setSessionId(data.session.id); setSessionToken(data.session_token);
      window.localStorage.setItem("kira:session-token:" + childId, data.session_token);
      setStage(data.session.stage || (chosenMode==='practice' ? 'practice' : 'learn'));
      setMode((data.mode as any) || chosenMode);
      setMessages([{ role: "kira", text: data.tutor_opening.reply_text }]);
      try { localStorage.setItem("kira:session-token:" + childId, data.session_token); localStorage.setItem("kira_demo_child_id", childId); } catch {}
      setActivity(data.current_activity || null);
      setLearnContent(data.learn_content || null);
      setSelectedOption(""); setReason(""); setMatchingAnswers({});
    } catch (e: any) {
      setSessionId(null);
      setSessionToken(null);
      setError(e?.name === "AbortError" ? "Memulai sesi terlalu lama. Periksa koneksi lalu coba lagi." : (e.message || "Gagal memulai sesi."));
    }
    finally { setLoading(false); }
  }

  async function sendMessage() {
    if (!canSend || !sessionId || !sessionToken) return;
    const text = input.trim();
    const chosen = activity?.options?.find((o:any)=>o.id===selectedOption);
    const isMatching = activity?.type === 'matching' && activity?.left?.length;
    const matchingDisplay = isMatching ? 'Jodohkan: ' + (activity.left||[]).map((l:any)=>{ const rr=(activity.right||[]).find((x:any)=>x.id===matchingAnswers[l.id]); return `${l.label} → ${rr ? rr.label : '?'}`; }).join('; ') : '';
    const display = chosen ? `Pilihan: ${chosen.id}. ${chosen.label}${reason.trim() ? `\nAlasan: ${reason.trim()}` : ""}${text ? `\nCatatan: ${text}` : ""}` : (isMatching ? matchingDisplay : text);
    setInput(""); setError(null); setLoading(true);
    setMessages((m) => [...m, { role: "child", text: display }]);
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const ctrl = new AbortController();
      timer = setTimeout(() => ctrl.abort(), 25000);
      const r = await fetch(`${API_URL}/v1/learning/sessions/${sessionId}/message`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ child_id: childId, session_token: sessionToken, activity_id: activity?.activity_id, message: text || display, ...(chosen ? { selected_option: selectedOption, reason: reason.trim() } : {}), ...(isMatching ? { matching_answer: matchingAnswers } : {}) }),
      signal: ctrl.signal,
      });
      clearTimeout(timer);
      timer = null;
      const data = await r.json();
      if (!r.ok) throw new Error(data?.error || "Gagal mengirim pesan.");
      setStage(data.stage || stage);
      setMode(data.mode || ((data.stage || stage) === "practice" ? "practice" : "learn"));
      if (data.learn_content) setLearnContent(data.learn_content);
      if (data.support_material) setSupportMaterial(data.support_material);
      setMessages((m) => [...m, { role: "kira", text: data.reply?.reply_text || "Maaf, KIRA belum bisa merespons." }]);
      setSelectedOption(""); setReason("");
      if (data.current_activity) setActivity(data.current_activity);
      else if (chosen || isMatching) setActivity(null);
      setMatchingAnswers({});
    } catch (e: any) {
      setMessages((m) => m.slice(0, -1));
      setInput(text);
      setError(e?.name === "AbortError" ? "Respons KIRA terlalu lama. Jawabanmu tetap tersedia untuk dikirim ulang." : (e.message || "Gagal mengirim pesan. Jawabanmu tetap tersedia untuk dikirim ulang."));
    }
    finally {
      if (timer) clearTimeout(timer);
      setLoading(false);
    }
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

  function reset() { setSessionId(null); setSessionToken(null); setMessages([]); setSelected(null); setSummary(null); setError(null); setStage("diagnose"); setInput(""); setLearnContent(null); setSupportMaterial(null); setActivity(null); setMode(initialMode); setSelectedOption(""); setReason(""); setMatchingAnswers({}); }

  return (
    <section className="session-page" aria-labelledby="session-title">
      <div className="session-heading session-heading-with-avatar">
        <div className="session-heading-copy">
          <span className="coach-kicker">SLICE MVP</span>
          <h1 id="session-title">{initialMode === 'learn' ? 'Belajar dengan KIRA' : 'Latihan dengan KIRA'}</h1>
          <p>{initialMode === 'learn'
            ? 'Mulai dari materi dulu. Pahami konsepnya, lalu jawab pertanyaan pemandu dengan kata-katamu.'
            : 'Coba terapkan pemahamanmu lewat soal. Jawab sendiri dulu, KIRA akan memberi umpan balik.'}</p>
        </div>
        <KiraAvatar
          expression={loading ? "mendengarkan" : summary ? "refleksi" : stage === "practice" ? "fokus" : stage === "learn" || stage === "focus" ? "berpikir" : "ceria"}
          alt="Ekspresi KIRA selama sesi belajar"
          className="session-kira-avatar"
        />
      </div>

      {!sessionId && (
        <div className="session-cards">
          {COMPETENCIES.map((c) => (
            <div key={c.id} className="session-card" style={{cursor:'default'}}>
              <span className="session-card-subject">{c.label} - SD Kelas 4</span>
              <strong>{c.title}</strong>
              <p>{c.desc}</p>
              <div style={{marginTop:10}}>
                <button className="session-card-cta" style={{border: initialMode==='learn'?'1px solid #bfdbfe':'1px solid #bbf7d0', background: initialMode==='learn'?'#eff6ff':'#f0fdf4', color: initialMode==='learn'?'#1d4ed8':'#166534', borderRadius:10, padding:'10px 14px', cursor:'pointer', fontWeight:700}} onClick={() => startSession(c, initialMode)} disabled={loading}>
                  {loading && selected?.id===c.id ? 'Memulai...' : (initialMode==='learn' ? 'ðŸ“˜ Mulai Belajar' : 'âœï¸ Mulai Latihan')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {sessionId && (
        <div className="session-workspace">
          <div className="session-meta">
            <div><span className="session-pill">{selected?.label}</span><span className="session-pill stage">{STAGE_LABEL[stage]}</span><span style={{marginLeft:8,fontSize:12,color:'#4b5563'}}>{MODE_DESC[mode] || ''}</span></div>
            <div className="session-meta-actions">
              <button className="session-link" onClick={reset}>Ganti topik</button>
              {!summary && <button className="session-link" onClick={completeSession} disabled={loading}>Selesaikan sesi</button>}
            </div>
          </div>

          {mode === 'learn' && learnContent && (
            <div style={{background:'#eff6ff', border:'1px solid #bfdbfe', borderRadius:14, padding:16, marginBottom:12}}>
              <div style={{fontSize:12, fontWeight:700, color:'#1d4ed8', marginBottom:6}}>ðŸ“˜ MATERI â€” pahami dulu sebelum menjawab</div>
              {learnContent.objective && <div style={{fontSize:13, color:'#1e3a8a', marginBottom:10}}><strong>Tujuan belajar:</strong> {learnContent.objective}</div>}
              <div style={{background:'#fff', borderRadius:10, padding:12, marginBottom:10}}>
                <div style={{fontSize:12, fontWeight:700, color:'#374151', marginBottom:6}}>Cerita / konteks</div>
                <div style={{fontSize:14, color:'#111827', lineHeight:1.7}}>{learnContent.stimulus || 'Perhatikan materi berikut.'}</div>
              </div>
              {learnContent.modeling && <div style={{background:'#fff', borderRadius:10, padding:12, lineHeight:1.7, fontSize:14, color:'#374151'}}><div style={{fontSize:12, fontWeight:700, color:'#374151', marginBottom:6}}>Contoh / konsep</div>{learnContent.modeling}</div>}
              <div style={{marginTop:10, fontSize:12, color:'#1d4ed8'}}>Setelah baca materi, jawab pertanyaan pemandu dari KIRA di bawah.</div>
            </div>
          )}
          {mode === 'practice' && !summary && (
            <div style={{background:'#f0fdf4', border:'1px solid #bbf7d0', borderRadius:14, padding:'10px 14px', marginBottom:12, fontSize:13, color:'#166534'}}>
              <strong>âœï¸ Mode Latihan</strong> â€” coba jawab sendiri dulu. KIRA akan memberi umpan balik, bukan jawaban langsung.
            </div>
          )}


          {supportMaterial && (
            <div style={{background:'#fff7ed', border:'1px solid #fed7aa', borderRadius:14, padding:14, marginBottom:12}}>
              <div style={{fontSize:12, fontWeight:700, color:'#c2410c', marginBottom:6}}>ðŸ’¡ Bantuan visual / penjelasan</div>
              {supportMaterial.explanation && <div style={{fontSize:14, color:'#7c2d12', lineHeight:1.7, marginBottom:8}}>{supportMaterial.explanation}</div>}
              {supportMaterial.example && <div style={{background:'#fff', borderRadius:10, padding:10, fontSize:13, color:'#374151', lineHeight:1.7, marginBottom:8}}><strong>Contoh:</strong> {String(supportMaterial.example).replace(/^Contoh:\s*/i,'')}</div>}
              {supportMaterial.visual && <StimulusMedia visualId={supportMaterial.visual} competencyId={selected?.id ?? null} mode={mode} />}
              {supportMaterial.prompt_hint && <div style={{fontSize:12, color:'#9a3412', marginTop:8}}>{supportMaterial.prompt_hint}</div>}
            </div>
          )}          <div className="session-chat" aria-live="polite">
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
            <div className="session-answer" key={activity?.activity_id || "no-activity"}>
              {activity?.context && (
                <div style={{background:'#fff', border:'1px solid #d1fae5', borderRadius:12, padding:'12px 14px', marginBottom:8, fontSize:14, color:'#111827', lineHeight:1.7}}>
                  <strong style={{display:'block', marginBottom:5}}>Bacaan / situasi soal</strong>
                  {activity.context}
                </div>
              )}
              {activity?.prompt && (
                <div style={{background:'#fff', border:'1px solid #e5e7eb', borderRadius:12, padding:'10px 12px', marginBottom:8, fontSize:14, color:'#111827'}}>
                  <strong>Pertanyaan:</strong> {activity.prompt}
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
              {activity?.options?.length > 0 && activity?.type !== "matching" && (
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
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              )}
              {activity?.ask_reason && activity?.options?.length > 0 && activity?.type !== "matching" && (
                <label className="session-reason">
                  <span>{activity.reason_prompt || "Kenapa kamu memilih itu?"}</span>
                  <input className="session-input" value={reason} onChange={(e)=>setReason(e.target.value)} placeholder="Tulis alasan singkatmu..." maxLength={400} disabled={loading} />
                </label>
              )}
              <div className="session-input-row">
                {!activity?.options?.length && activity?.type !== "matching" && (
                  <input className="session-input" value={input} onChange={(e)=>setInput(e.target.value)} placeholder="Tulis jawabanmu..." onKeyDown={(e)=>{ if(e.key==='Enter') sendMessage(); }} maxLength={1200} />
                )}
                {activity?.options?.length > 0 && !activity?.ask_reason && activity?.type !== "matching" && (
                  <input className="session-input" value={input} onChange={(e)=>setInput(e.target.value)} placeholder="Catatan (opsional)..." onKeyDown={(e)=>{ if(e.key==='Enter') sendMessage(); }} maxLength={400} />
                )}
                <button className="coach-primary" onClick={sendMessage} disabled={!canSend}>Kirim</button>
              </div>
            </div>
          )}
        </div>
      )}
      {error && <p className="session-error" role="alert">{error}</p>}
    </section>
  );
}




