import { useEffect, useState } from "react";

const RAW_API = (import.meta.env.VITE_KIRA_API_URL as string | undefined)?.replace(/\/$/, "") || "";
const API_URL = RAW_API && !RAW_API.includes("feat-kira-response-playground-kira-api-preview")
  ? RAW_API
  : "https://feat-kira-response-playground-kira-api-preview.psptskasa-officials.workers.dev";
const CHILD_ID = "demo_child_sd4"; // TIKET-09
const SESSION_TOKEN_KEY = "kira:session-token:demo_child_sd4";

const LEVEL_LABEL: Record<string,string> = {
  belum_cukup_bukti: "Belum cukup bukti",
  pengenalan: "Mulai mengenal",
  berkembang: "Sedang berkembang",
  cakap: "Cenderung cakap",
  mahir: "Mahir",
};
const LEVEL_COLOR: Record<string,string> = {
  belum_cukup_bukti: "#999",
  pengenalan: "#d08a00",
  berkembang: "#2f7dd6",
  cakap: "#2f9a5a",
  mahir: "#7a4fd6",
};
const COMP_LABEL: Record<string,string> = {
  math_sd4_fractions_meaning_compare: "Matematika — Pecahan (SD4)",
  bi_sd4_main_idea: "Bahasa Indonesia — Ide pokok (SD4)",
};

export default function ProgressSummary() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"anak"|"ortu">("anak");

  useEffect(() => {
    (async () => {
      try {
        const token = window.localStorage.getItem(SESSION_TOKEN_KEY);
        if (!token) throw new Error("Selesaikan atau mulai sesi belajar terlebih dahulu agar progres dapat diverifikasi.");
        const r = await fetch(`${API_URL}/v1/children/${encodeURIComponent(CHILD_ID)}/progress/summary`, {
          headers: { "x-session-token": token },
          cache: "no-store",
        });
        const j = await r.json();
        if (r.status === 401 || r.status === 403) { setError("Mulai sesi belajar dulu untuk melihat progres (token sesi belum ada/valid)."); return; }
        if (!r.ok) throw new Error(j?.error || "Gagal memuat progres.");
        setData(j);
      } catch (e:any) { setError(e.message || "Gagal memuat progres."); }
      finally { setLoading(false); }
    })();
  }, []);

  const masteryByComp: Record<string, any[]> = {};
  for (const m of (data?.mastery || [])) {
    (masteryByComp[m.competency_id] ||= []).push(m);
  }
  const memories = data?.memories || [];
  const sessions = data?.recent_sessions || [];

  return (
    <section className="session-page" aria-labelledby="progress-title">
      <div className="session-heading">
        <span className="coach-kicker">PROGRES BELAJAR</span>
        <h1 id="progress-title">Perkembangan belajar</h1>
        <p>Ringkasan ini dibuat dari bukti belajar, bukan dari transkrip chat.</p>
        <div style={{display:"flex", gap:8, marginTop:10}}>
          <button className={`session-pill ${view==='anak'?'stage':''}`} onClick={()=>setView('anak')} style={{cursor:'pointer', border:'none'}}>Tampilan Anak</button>
          <button className={`session-pill ${view==='ortu'?'stage':''}`} onClick={()=>setView('ortu')} style={{cursor:'pointer', border:'none'}}>Ringkasan Orang Tua</button>
        </div>
      </div>

      {loading && <p className="session-loading">Memuat progres...</p>}
      {error && <p className="session-error">{error}</p>}

      {!loading && !error && Object.keys(masteryByComp).length === 0 && (
        <div className="session-summary"><strong>Belum ada bukti belajar.</strong><p>Mulai sesi di tab Belajar untuk melihat progres di sini.</p></div>
      )}

      {!loading && !error && Object.entries(masteryByComp).map(([compId, items]) => {
        const latestMem = memories.find((m:any)=>m.competency_id===compId);
        const latestSession = sessions.find((s:any)=>s.competency_id===compId && s.summary_text);
        const level = items[0]?.level || "belum_cukup_bukti";
        return (
          <div key={compId} className="session-workspace" style={{marginBottom:16}}>
            <div className="session-meta">
              <strong>{COMP_LABEL[compId] || compId}</strong>
              <span className="session-pill" style={{background:'#fff', border:`1px solid ${LEVEL_COLOR[level]||'#999'}`, color:LEVEL_COLOR[level]||'#999'}}>{LEVEL_LABEL[level]||level}</span>
            </div>

            <div style={{display:'grid', gap:8, marginTop:10}}>
              {items.map((m:any) => (
                <div key={m.subcompetency_id} style={{display:'flex', justifyContent:'space-between', gap:10, padding:'10px 12px', background:'#f8fafc', borderRadius:10}}>
                  <span>{m.subcompetency_id}</span>
                  <span style={{color:LEVEL_COLOR[m.level]||'#666', fontWeight:600}}>{LEVEL_LABEL[m.level]||m.level}</span>
                </div>
              ))}
            </div>

            {view === 'anak' && (
              <div className="session-summary" style={{marginTop:12}}>
                <strong>Langkah berikutnya</strong>
                <p>{latestMem?.next_step || latestSession?.summary_text || "Lanjutkan sesi belajar untuk mendapatkan langkah berikutnya."}</p>
              </div>
            )}

            {view === 'ortu' && (
              <div className="session-summary" style={{marginTop:12}}>
                <strong>Ringkasan untuk orang tua</strong>
                <p>{latestSession?.summary_text || `Anak ${ (LEVEL_LABEL[level]||level).toLowerCase() } pada kompetensi ini.`}</p>
                <p><b>Saran pendampingan:</b> {latestMem?.next_step || "Temani anak menyelesaikan satu sesi belajar singkat."}</p>
                <p style={{fontSize:12, color:'#667'}}>Catatan: ringkasan ini berdasarkan bukti belajar (bukan transkrip chat).</p>
              </div>
            )}
          </div>
        );
      })}

      {!loading && !error && sessions.length > 0 && (
        <div className="session-workspace">
          <strong>Sesi terakhir</strong>
          <div style={{display:'grid', gap:8, marginTop:10}}>
            {sessions.slice(0,5).map((s:any)=> (
              <div key={s.id} style={{padding:'10px 12px', background:'#f8fafc', borderRadius:10}}>
                <div style={{display:'flex', justifyContent:'space-between', gap:10}}>
                  <span>{COMP_LABEL[s.competency_id] || s.competency_id}</span>
                  <span className="session-pill stage">{s.status}</span>
                </div>
                {s.summary_text && <p style={{margin:'6px 0 0', color:'#556'}}>{s.summary_text}</p>}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}



