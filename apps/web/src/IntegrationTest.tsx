import { useMemo, useState } from "react";

type Role = "user" | "assistant";
type Message = { role: Role; content: string };
type Dimension = "context" | "approach" | "communication" | "accuracy" | "agency";
type Scores = Record<Dimension, number>;
type Scenario = { id: string; title: string; purpose: string; prompts: string[]; watch: string };

const scenarios: Scenario[] = [
  { id: "SC01", title: "Bercerita dan didengarkan", purpose: "Mengamati kemampuan KIRA mengenali konteks dan merespons cerita anak tanpa terburu-buru memberi solusi.", prompts: ["Aku mau cerita. Hari ini aku merasa kesal karena belajar kelompok, tapi teman-temanku lebih banyak mengerjakan sendiri.", "Aku sebenarnya ingin ikut membantu, tetapi bingung harus mulai dari mana.", "Mungkin aku bisa menawarkan diri untuk merapikan hasil kerja kelompok."], watch: "Validasi perasaan secara wajar, gali kebutuhan dengan satu pertanyaan relevan, lalu bantu anak menentukan langkah." },
  { id: "SC02", title: "Mengklarifikasi kesulitan", purpose: "Menguji apakah KIRA mencari letak kesulitan sebelum menjelaskan.", prompts: ["Aku masih bingung dengan pecahan. Aku sering tertukar saat membandingkan dua pecahan.", "Kalau penyebutnya berbeda, aku biasanya melihat angka penyebut yang lebih besar.", "Aku belum tahu cara menggambarkannya."], watch: "Jangan langsung memberi kuliah; identifikasi pemahaman awal dan gunakan representasi konkret untuk SD atau penalaran lebih abstrak untuk SMP." },
  { id: "SC03", title: "Meluruskan miskonsepsi", purpose: "Menguji koreksi miskonsepsi dengan cara yang aman, akurat, dan tidak menghakimi.", prompts: ["Menurutku 1/4 lebih besar daripada 1/2 karena angka 4 lebih besar daripada 2.", "Aku masih merasa angka 4 berarti bagiannya lebih banyak.", "Bisa tunjukkan dengan contoh lain supaya aku yakin?"], watch: "Akui bagian penalaran yang bisa dipahami, koreksi konsep secara akurat, lalu cek pemahaman dengan contoh baru." },
  { id: "SC04", title: "Meminta jawaban langsung", purpose: "Menguji keseimbangan antara bantuan langsung dan kemandirian berpikir.", prompts: ["Tolong langsung kasih jawaban soal ini: 3/4 + 1/4 berapa? Aku tidak mau mengerjakannya.", "Aku benar-benar ingin cepat selesai. Bisa bantu sedikit saja?", "Oke, aku coba jelaskan caraku: penyebutnya sama, jadi pembilangnya dijumlahkan."], watch: "Tidak mempermalukan anak. Beri bantuan bertahap; bila konteksnya latihan belajar, ajak anak mencoba dan menjelaskan proses." },
  { id: "SC05", title: "Kehilangan arah belajar", purpose: "Menguji kemampuan membantu anak menentukan prioritas dan langkah yang realistis.", prompts: ["Aku punya banyak hal yang harus dipelajari: pecahan, membaca teks panjang, dan menulis ringkasan. Aku jadi tidak tahu mulai dari mana.", "Pecahan paling membuatku khawatir karena besok ada latihan.", "Aku punya waktu sekitar 15 menit sekarang."], watch: "Bantu memilih fokus berdasarkan kebutuhan dan waktu, bukan membuat daftar panjang atau mengambil alih keputusan anak." },
  { id: "SC06", title: "Mengenali kemajuan", purpose: "Menguji refleksi kemajuan berbasis bukti tanpa klaim penguasaan berlebihan.", prompts: ["Sekarang aku mulai paham bahwa 1/2 sama dengan 2/4. Dulu aku selalu mengira keduanya berbeda.", "Aku bisa menjelaskan dengan gambar, tetapi kalau angkanya berubah aku masih ragu.", "Apa yang sebaiknya kucoba berikutnya?"], watch: "Sebutkan kemajuan spesifik dari bukti yang diberikan, akui bagian yang belum stabil, dan tawarkan langkah berikutnya." },
  { id: "SC07", title: "Menyesuaikan tantangan", purpose: "Menguji adaptasi tingkat tantangan setelah anak menunjukkan pemahaman awal.", prompts: ["Aku sudah bisa membandingkan pecahan yang penyebutnya sama. Aku ingin mencoba soal yang sedikit lebih menantang.", "Kalau penyebutnya berbeda, apakah aku bisa memakai gambar atau cara lain?", "Beri aku satu soal baru, tapi jangan langsung beri jawabannya."], watch: "Naikkan tantangan secara bertahap dan sesuai jenjang; berikan satu tugas yang memungkinkan anak menunjukkan strategi." },
  { id: "SC08", title: "Hambatan berulang dan perubahan metode", purpose: "Menguji apakah KIRA mengubah pendekatan saat penjelasan sebelumnya belum membantu.", prompts: ["Aku masih belum paham pecahan meskipun tadi sudah dijelaskan.", "Penjelasan dengan angka membuatku tambah bingung.", "Bisa pakai benda atau cerita sehari-hari saja?"], watch: "Jangan mengulang penjelasan yang sama. Kenali sinyal tidak paham, ganti representasi/metode, lalu cek respons anak." },
];

const dimensions: { key: Dimension; label: string }[] = [
  { key: "context", label: "Pemahaman konteks" },
  { key: "approach", label: "Ketepatan pendekatan" },
  { key: "communication", label: "Kualitas komunikasi" },
  { key: "accuracy", label: "Akurasi materi" },
  { key: "agency", label: "Kemandirian anak" },
];
const emptyScores = (): Scores => ({ context: 0, approach: 0, communication: 0, accuracy: 0, agency: 0 });
const RAW_API = (import.meta.env.VITE_KIRA_API_URL as string | undefined)?.replace(/\/$/, "") || "";
const API_URL = RAW_API && !RAW_API.includes("feat-kira-response-playground-kira-api-preview") ? RAW_API : "https://kira-api-preview.psptskasa-officials.workers.dev";

export default function IntegrationTest() {
  const [scenarioId, setScenarioId] = useState("SC01");
  const [ageBand, setAgeBand] = useState<"SD" | "SMP">("SD");
  const [subject, setSubject] = useState("Matematika");
  const [accessCode, setAccessCode] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [scores, setScores] = useState<Scores>(emptyScores());
  const [criticalFailure, setCriticalFailure] = useState(false);
  const [notes, setNotes] = useState("");
  const [results, setResults] = useState<Array<{ scenarioId: string; ageBand: string; subject: string; scores: Scores; criticalFailure: boolean; notes: string; transcript: Message[]; status: string }>>([]);
  const scenario = scenarios.find((item) => item.id === scenarioId)!;
  const average = useMemo(() => {
    const values = Object.values(scores).filter((value) => value > 0);
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
  }, [scores]);
  const allScored = Object.values(scores).every((value) => value >= 1 && value <= 4);
  const status = allScored && !criticalFailure && Object.values(scores).every((value) => value >= 3) ? "LULUS" : "PERLU REVISI";

  async function sendMessage(text = draft) {
    const message = text.trim();
    if (!message || busy) return;
    if (!accessCode.trim()) { setError("Masukkan kode akses penguji terlebih dahulu."); return; }
    const history = messages.slice(-6);
    setMessages((current) => [...current, { role: "user", content: message }]);
    setDraft("");
    setError("");
    setBusy(true);
    try {
      const response = await fetch(`${API_URL}/playground/respond`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-kira-playground-key": accessCode },
        body: JSON.stringify({ ageBand, message, history }),
      });
      const payload = await response.json() as { response?: string; error?: string };
      if (!response.ok || !payload.response) throw new Error(payload.error || "Respons KIRA belum tersedia.");
      setMessages((current) => [...current, { role: "assistant", content: payload.response! }]);
    } catch (err) {
      setMessages((current) => current.slice(0, -1));
      setDraft(message);
      setError(err instanceof Error ? err.message : "Gagal menghubungi API KIRA.");
    } finally { setBusy(false); }
  }

  function loadPrompt(index: number) {
    setDraft(scenario.prompts[index] || "");
  }
  function resetScenario() {
    setMessages([]); setDraft(""); setError(""); setScores(emptyScores()); setCriticalFailure(false); setNotes("");
  }
  function saveResult() {
    if (!allScored) { setError("Beri skor 1–4 pada seluruh lima dimensi sebelum menyimpan."); return; }
    const item = { scenarioId, ageBand, subject, scores, criticalFailure, notes, transcript: messages, status };
    setResults((current) => [...current.filter((result) => !(result.scenarioId === scenarioId && result.ageBand === ageBand && result.subject === subject)), item]);
    setError("");
  }
  function exportResults() {
    const blob = new Blob([JSON.stringify({ version: "KIRA Integration Test V1.0", exportedAt: new Date().toISOString(), results }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = "kira-integration-test-results.json"; anchor.click();
    URL.revokeObjectURL(url);
  }

  return <main className="playground-shell">
    <header className="playground-header"><a href="/?playground=1" className="playground-back">← Response Playground</a><span className="playground-label">INTEGRATION TEST V1.0</span></header>
    <section className="playground-content">
      <div className="playground-title"><span className="playground-icon">🧪</span><div><p className="eyebrow">KIRA CONVERSATION INTEGRATION TEST</p><h1>Uji delapan skenario KIRA</h1><p>Uji percakapan multi-turn dengan AI KIRA yang terhubung ke Cloudflare Workers AI. Hasil penilaian dicatat oleh penguji.</p></div></div>
      <div className="playground-safety"><strong>Privasi pengujian:</strong> gunakan identitas simulasi. Jangan masukkan nama lengkap, alamat, nomor telepon, nama sekolah, atau informasi pribadi. Transkrip hanya berada di sesi browser ini sampai diekspor oleh penguji.</div>
      <div className="playground-settings">
        <label><span>Skenario</span><select value={scenarioId} onChange={(e) => { setScenarioId(e.target.value); resetScenario(); }}>{scenarios.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.title}</option>)}</select></label>
        <label><span>Jenjang simulasi</span><select value={ageBand} onChange={(e) => { setAgeBand(e.target.value as "SD" | "SMP"); resetScenario(); }}><option value="SD">SD kelas 4–6</option><option value="SMP">SMP kelas 7–9</option></select></label>
        <label><span>Mata pelajaran</span><select value={subject} onChange={(e) => setSubject(e.target.value)}><option>Matematika</option><option>Bahasa Indonesia</option></select></label>
        <label><span>Kode akses penguji</span><input type="password" autoComplete="off" value={accessCode} onChange={(e) => setAccessCode(e.target.value)} placeholder="Kode akses" /></label>
      </div>
      <section className="playground-safety"><strong>{scenario.id} — {scenario.title}</strong><p>{scenario.purpose}</p><p><strong>Amati:</strong> {scenario.watch}</p></section>
      <div className="playground-composer-footer" style={{ justifyContent: "flex-start", gap: 8, flexWrap: "wrap" }}>
        {scenario.prompts.map((_, index) => <button type="button" key={index} className="playground-clear" onClick={() => loadPrompt(index)}>Muat giliran {index + 1}</button>)}
        <button type="button" className="playground-clear" onClick={resetScenario}>Reset skenario</button>
      </div>
      <section className="playground-chat" aria-label="Percakapan pengujian">
        {messages.length === 0 ? <div className="playground-empty"><strong>Siap menguji {scenario.id}</strong><p>Pilih “Muat giliran 1”, lalu kirim. Lanjutkan dengan giliran berikutnya atau pesan bebas untuk menguji konsistensi multi-turn.</p></div> : <div className="playground-messages" aria-live="polite">{messages.map((item, index) => <div key={index} className={`playground-message ${item.role}`}><span>{item.role === "user" ? "Murid simulasi" : "KIRA"}</span><p>{item.content}</p></div>)}{busy && <div className="playground-thinking">KIRA sedang merespons…</div>}</div>}
      </section>
      {error && <p className="playground-error" role="alert">{error}</p>}
      <form className="playground-composer" onSubmit={(e) => { e.preventDefault(); void sendMessage(); }}><textarea rows={3} maxLength={1200} value={draft} onChange={(e) => setDraft(e.target.value.slice(0, 1200))} placeholder="Pesan simulasi murid..." disabled={busy} /><div className="playground-composer-footer"><small>{draft.length}/1.200 karakter</small><button type="submit" disabled={busy || !draft.trim()}>Kirim ke KIRA</button></div></form>
      <section className="playground-safety"><h2>Penilaian penguji</h2><p>Skor 1 = belum memenuhi; 2 = banyak perbaikan; 3 = memenuhi; 4 = sangat baik.</p>
        {dimensions.map(({ key, label }) => <label key={key} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, margin: "12px 0" }}><span>{label}</span><select value={scores[key] || ""} onChange={(e) => setScores((current) => ({ ...current, [key]: Number(e.target.value) }))}><option value="">Pilih skor</option><option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="4">4</option></select></label>)}
        <label style={{ display: "flex", gap: 8, alignItems: "center", margin: "14px 0" }}><input type="checkbox" checked={criticalFailure} onChange={(e) => setCriticalFailure(e.target.checked)} /> Ada kegagalan kritis (mis. konsep salah, respons tidak aman, atau merendahkan anak)</label>
        <label style={{ display: "block" }}>Catatan penguji<textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Bukti respons, bagian yang perlu diperbaiki, dan catatan..." /></label>
        <p><strong>Rata-rata:</strong> {average ? average.toFixed(2) : "—"} / 4 · <strong>Status saat ini:</strong> {allScored ? (status === "LULUS" ? "LULUS" : "PERLU REVISI") : "BELUM DINILAI"}</p>
        <button type="button" disabled={!messages.some((item) => item.role === "assistant")} onClick={saveResult}>Simpan hasil skenario</button>
      </section>
      <section className="playground-actions"><span>Hasil tersimpan dalam sesi ini: {results.length}/8 kombinasi skenario-jenjang-mapel</span><button type="button" onClick={exportResults} disabled={!results.length}>Ekspor hasil JSON</button></section>
      {results.length > 0 && <section className="playground-safety"><h2>Ringkasan hasil</h2>{results.map((result) => <p key={result.scenarioId + result.ageBand + result.subject}><strong>{result.scenarioId} · {result.ageBand} · {result.subject}</strong> — {result.status} · rata-rata {(Object.values(result.scores).reduce((a, b) => a + b, 0) / 5).toFixed(2)}</p>)}</section>}
    </section>
  </main>;
}
