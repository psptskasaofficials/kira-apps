import { useState, type ReactNode } from "react";
import { ArrowLeft, Bot, KeyRound, LoaderCircle, Send, ShieldCheck, Trash2 } from "lucide-react";


type ChatMessage = { role: "user" | "assistant"; content: string };

function readLatexGroup(source: string, start: number) {
  if (source[start] !== "{") return null;
  let depth = 0;
  for (let index = start; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) {
        return { content: source.slice(start + 1, index), end: index + 1 };
      }
    }
  }
  return null;
}

function renderInlineMath(source: string, keyPrefix: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const symbols: Record<string, string> = {
    "\\times": "Ã—",
    "\\cdot": "Â·",
    "\\div": "Ã·",
    "\\le": "â‰¤",
    "\\leq": "â‰¤",
    "\\ge": "â‰¥",
    "\\geq": "â‰¥",
    "\\neq": "â‰ ",
    "\\approx": "â‰ˆ",
    "\\pm": "Â±",
  };
  let plainStart = 0;
  let index = 0;
  let partIndex = 0;

  const pushText = (end: number) => {
    if (end > plainStart) parts.push(source.slice(plainStart, end));
  };

  while (index < source.length) {
    const fractionCommand = ["\\dfrac", "\\tfrac", "\\frac"].find((command) => source.startsWith(command, index));
    if (fractionCommand) {
      let groupStart = index + fractionCommand.length;
      while (source[groupStart] === " ") groupStart += 1;
      const numerator = readLatexGroup(source, groupStart);
      if (numerator) {
        let denominatorStart = numerator.end;
        while (source[denominatorStart] === " ") denominatorStart += 1;
        const denominator = readLatexGroup(source, denominatorStart);
        if (denominator) {
          pushText(index);
          parts.push(
            <span className="playground-fraction" role="img" aria-label="pecahan" key={keyPrefix + "-fraction-" + partIndex++}>
              <span className="playground-fraction-numerator">{renderInlineMath(numerator.content, keyPrefix + "-n")}</span>
              <span className="playground-fraction-line" />
              <span className="playground-fraction-denominator">{renderInlineMath(denominator.content, keyPrefix + "-d")}</span>
            </span>
          );
          index = denominator.end;
          plainStart = index;
          continue;
        }
      }
    }

    const symbol = Object.keys(symbols).find((command) => source.startsWith(command, index));
    if (symbol) {
      pushText(index);
      parts.push(<span key={keyPrefix + "-symbol-" + partIndex++}>{symbols[symbol]}</span>);
      index += symbol.length;
      plainStart = index;
      continue;
    }
    index += 1;
  }

  pushText(source.length);
  return parts;
}

function renderMessageContent(content: string) {
  // Remove common inline/display math delimiters while retaining the expression.
  const normalized = content.replace(/\\\(|\\\)|\\\[|\\\]|\$/g, "");
  return normalized.split("\n").map((line, lineIndex) => (
    <span className="playground-message-line" key={"line-" + lineIndex}>
      {renderInlineMath(line, "line-" + lineIndex)}
    </span>
  )).reduce<ReactNode[]>((result, line, index) => {
    if (index > 0) result.push(<br key={"break-" + index} />);
    result.push(line);
    return result;
  }, []);
}

const RAW_API = (import.meta.env.VITE_KIRA_API_URL as string | undefined)?.replace(/\/$/, "") || "";
const API_URL = RAW_API && !RAW_API.includes("feat-kira-response-playground-kira-api-preview")
  ? RAW_API
  : "https://kira-api-preview.psptskasa-officials.workers.dev";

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
              <option value="SD">SD kelas 4â€“6</option>
              <option value="SMP">SMP kelas 7â€“9</option>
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
              <p>Contoh: â€œAku masih bingung kenapa 1/2 lebih besar daripada 1/4.â€</p>
            </div>
          ) : (
            <div className="playground-messages" aria-live="polite">
              {messages.map((item, index) => (
                <div key={index} className={`playground-message ${item.role}`}>
                  <span>{item.role === "user" ? "Murid (simulasi)" : "KIRA"}</span>
                  <p>{renderMessageContent(item.content)}</p>
                </div>
              ))}
              {busy && <div className="playground-thinking"><LoaderCircle size={16} /> KIRA sedang menyusun responsâ€¦</div>}
            </div>
          )}
        </section>

        {error && <p className="playground-error" role="alert">{error}</p>}
        <form className="playground-composer" onSubmit={(event) => { event.preventDefault(); void sendMessage(); }}>
          <textarea value={draft} onChange={(event) => setDraft(event.target.value.slice(0, 1200))} rows={3} maxLength={1200} placeholder="Tulis pesan simulasi murid..." aria-label="Pesan simulasi murid" disabled={busy} />
          <div className="playground-composer-footer">
            <small>{draft.length}/1.200 karakter Â· Hindari data pribadi</small>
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



