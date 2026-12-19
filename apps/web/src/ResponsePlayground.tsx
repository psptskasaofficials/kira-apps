import { useState, type ReactNode } from "react";
import { ArrowLeft, Bot, KeyRound, LoaderCircle, Send, ShieldCheck, Trash2 } from "lucide-react";


type ChatMessage = { role: "user" | "assistant"; content: string };

function renderMessageContent(content: string) {
  const fractionPattern = /\\$?\\\\frac\\{(\\d+)\\}\\{(\\d+)\\}\\$?/g;
  return content.split("\\n").map((line, lineIndex) => {
    const parts: ReactNode[] = [];
    let lastIndex = 0;
    for (const match of line.matchAll(fractionPattern)) {
      const index = match.index ?? 0;
      if (index > lastIndex) parts.push(line.slice(lastIndex, index));
      parts.push(
        <span className="playground-fraction" role="img" aria-label={`${match[1]} per ${match[2]}`} key={`fraction-${lineIndex}-${index}`}>
          <span className="playground-fraction-numerator">{match[1]}</span>
          <span className="playground-fraction-line" />
          <span className="playground-fraction-denominator">{match[2]}</span>
        </span>
      );
      lastIndex = index + match[0].length;
    }
    if (lastIndex < line.length) parts.push(line.slice(lastIndex));
    return <span className="playground-message-line" key={`line-${lineIndex}`}>{parts.length ? parts : " "}</span>;
  }).reduce<ReactNode[]>((result, line, index) => {
    if (index > 0) result.push(<br key={`break-${index}`} />);
    result.push(line);
    return result;
  }, []);
}

const API_URL = (import.meta.env.VITE_KIRA_API_URL as string | undefined)?.replace(/\/$/, "") ?? "";

export default function ResponsePlayground() {
  const [ageBand, setAgeBand] = useState<"SD" | "SMP">("SD");
  const [accessCode, setAccessCode] = useState("");
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function sendMessage() {
    const message = draft.trim();
    if (!message || busy) return;
    if (!API_URL) {
      setError("Alamat API belum dikonfigurasi. Atur VITE_KIRA_API_URL pada environment frontend.");
      return;
    }
    if (!accessCode.trim()) {
      setError("Masukkan kode akses penguji terlebih dahulu.");
      return;
    }

    const nextMessages: ChatMessage[] = [...messages, { role: "user", content: message }];
    setMessages(nextMessages);
    setDraft("");
    setError("");
    setBusy(true);

    try {
      const response = await fetch(`${API_URL}/playground/respond`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-kira-playground-key": accessCode,
        },
        body: JSON.stringify({
          ageBand,
          message,
          history: messages.slice(-6),
        }),
      });
      const payload = await response.json() as { response?: string; error?: string; model?: string };
      if (!response.ok || !payload.response) {
        throw new Error(payload.error || "Respons belum dapat dibuat. Coba lagi.");
      }
      setMessages((current) => [...current, { role: "assistant", content: payload.response! }]);
    } catch (err) {
      setMessages((current) => current.slice(0, -1));
      setDraft(message);
      setError(err instanceof Error ? err.message : "Terjadi kendala saat menghubungi KIRA.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="playground-shell">
      <header className="playground-header">
        <a href="/" className="playground-back"><ArrowLeft size={17} /> Kembali ke KIRA</a>
        <span className="playground-label">INTERNAL TESTING</span>
      </header>
      <section className="playground-content">
        <div className="playground-title">
          <span className="playground-icon"><Bot size={25} /></span>
          <div>
            <p className="eyebrow">KIRA RESPONSE PLAYGROUND</p>
            <h1>Uji cara KIRA merespons</h1>
            <p>Uji percakapan untuk melihat apakah respons KIRA sudah hangat, membantu, akurat, dan sesuai usia.</p>
          </div>
        </div>

        <div className="playground-safety">
          <ShieldCheck size={18} />
          <p><strong>Ruang pengujian.</strong> Jangan masukkan nama lengkap, alamat, nomor telepon, nama sekolah, atau informasi pribadi anak. Percakapan tidak disimpan oleh aplikasi ini.</p>
        </div>

        <div className="playground-settings">
          <label>
            <span>Jenjang simulasi</span>
            <select value={ageBand} onChange={(event) => setAgeBand(event.target.value as "SD" | "SMP")} disabled={busy}>
              <option value="SD">SD kelas 4–6</option>
              <option value="SMP">SMP kelas 7–9</option>
            </select>
          </label>
          <label>
            <span><KeyRound size={14} /> Kode akses penguji</span>
            <input type="password" autoComplete="off" value={accessCode} onChange={(event) => setAccessCode(event.target.value)} placeholder="Masukkan kode akses" />
          </label>
        </div>

        <section className="playground-chat" aria-label="Percakapan uji KIRA">
          {messages.length === 0 ? (
            <div className="playground-empty">
              <Bot size={30} />
              <strong>Mulai dengan satu pesan</strong>
              <p>Contoh: “Aku masih bingung kenapa 1/2 lebih besar daripada 1/4.”</p>
            </div>
          ) : (
            <div className="playground-messages" aria-live="polite">
              {messages.map((item, index) => (
                <div key={index} className={`playground-message ${item.role}`}>
                  <span>{item.role === "user" ? "Murid (simulasi)" : "KIRA"}</span>
                  <p>{renderMessageContent(item.content)}</p>
                </div>
              ))}
              {busy && <div className="playground-thinking"><LoaderCircle size={16} /> KIRA sedang menyusun respons…</div>}
            </div>
          )}
        </section>

        {error && <p className="playground-error" role="alert">{error}</p>}
        <form className="playground-composer" onSubmit={(event) => { event.preventDefault(); void sendMessage(); }}>
          <textarea value={draft} onChange={(event) => setDraft(event.target.value.slice(0, 1200))} rows={3} maxLength={1200} placeholder="Tulis pesan simulasi murid..." aria-label="Pesan simulasi murid" disabled={busy} />
          <div className="playground-composer-footer">
            <small>{draft.length}/1.200 karakter · Hindari data pribadi</small>
            <button type="submit" disabled={busy || !draft.trim()}><Send size={16} /> Kirim</button>
          </div>
        </form>

        <div className="playground-actions">
          <button type="button" className="playground-clear" onClick={() => { setMessages([]); setDraft(""); setError(""); }} disabled={busy || messages.length === 0}><Trash2 size={15} /> Hapus percakapan di layar</button>
          <span>Model AI: Cloudflare Workers AI</span>
        </div>
      </section>
    </main>
  );
}
