import { buildKiraMessages } from "./kira-prompt";
import { learningRoute } from "./learning";

interface Env {
  AI: Ai;
  DB: D1Database;
  PLAYGROUND_ACCESS_CODE: string;
  ALLOWED_ORIGIN?: string;
}

const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 8;
const requestWindows = new Map<string, { count: number; resetAt: number }>();

function allowedOrigin(origin: string | null, env: Env): string | null {
  if (!origin) return null;
  const configured = (env.ALLOWED_ORIGIN ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (configured.length) return configured.includes(origin) ? origin : null;

  try {
    const url = new URL(origin);
    const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    const isKiraPreview = url.hostname === "kira-web-bd2.pages.dev"
      || url.hostname.endsWith(".kira-web-bd2.pages.dev");
    return isLocal || isKiraPreview ? origin : null;
  } catch {
    return null;
  }
}

function corsHeaders(origin: string, request: Request): Headers {
  const headers = new Headers({
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type, x-kira-playground-key",
    "access-control-max-age": "600",
    "vary": "Origin",
  });
  return headers;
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
    for (const [key, value] of requestWindows) {
      if (value.resetAt <= now) requestWindows.delete(key);
    }
  }
  const current = requestWindows.get(ip);
  if (!current || current.resetAt <= now) {
    requestWindows.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  current.count += 1;
  return current.count > MAX_REQUESTS_PER_WINDOW;
}

function containsContactDetails(value: string): boolean {
  const email = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(value);
  const phone = /(?:\+?62|0)\s?8[1-9](?:[\s-]?\d){7,11}\b/.test(value);
  return email || phone;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = allowedOrigin(request.headers.get("origin"), env);
    if (!origin) return Response.json({ error: "Origin tidak diizinkan." }, { status: 403 });

    const cors = corsHeaders(origin, request);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);
    if (url.pathname.startsWith("/v1/learning/")) { const response = await learningRoute(request, env, url); if (response) { const headers = new Headers(response.headers); cors.forEach((v,k)=>headers.set(k,v)); headers.set("cache-control","no-store"); return new Response(response.body,{status:response.status,headers}); } }
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: "kira-api", playground: "configured" }, 200, cors);
    }
    if (request.method !== "POST" || url.pathname !== "/playground/respond") {
      return json({ error: "Not found" }, 404, cors);
    }

    if (!env.PLAYGROUND_ACCESS_CODE) {
      return json({ error: "Kode akses belum dikonfigurasi pada Worker." }, 503, cors);
    }
    const suppliedCode = request.headers.get("x-kira-playground-key") ?? "";
    if (!safeEqual(suppliedCode, env.PLAYGROUND_ACCESS_CODE)) {
      return json({ error: "Kode akses penguji tidak sesuai." }, 401, cors);
    }

    const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
    if (isRateLimited(ip)) {
      return json({ error: "Terlalu banyak percobaan. Tunggu sebentar sebelum mencoba lagi." }, 429, cors);
    }

    let body: {
      ageBand?: unknown;
      message?: unknown;
      history?: unknown;
    };
    try {
      const rawBody = await request.text();
      if (rawBody.length > 12_000) return json({ error: "Pesan terlalu besar." }, 413, cors);
      body = JSON.parse(rawBody) as typeof body;
    } catch {
      return json({ error: "Format permintaan tidak valid." }, 400, cors);
    }

    const ageBand = body.ageBand;
    const message = body.message;
    const history = body.history;
    if (ageBand !== "SD" && ageBand !== "SMP") {
      return json({ error: "Pilih jenjang SD atau SMP." }, 400, cors);
    }
    if (typeof message !== "string" || !message.trim() || message.length > 1200) {
      return json({ error: "Pesan wajib diisi dan maksimal 1.200 karakter." }, 400, cors);
    }
    if (containsContactDetails(message)) {
      return json({ error: "Sepertinya pesan memuat alamat email atau nomor telepon. Hapus informasi kontak pribadi sebelum mengirim." }, 400, cors);
    }

    const safeHistory = Array.isArray(history)
      ? history.slice(-6).filter((item): item is { role: "user" | "assistant"; content: string } =>
          !!item
          && typeof item === "object"
          && ((item as { role?: unknown }).role === "user" || (item as { role?: unknown }).role === "assistant")
          && typeof (item as { content?: unknown }).content === "string"
          && ((item as { content: string }).content.length <= 1200)
          && !containsContactDetails((item as { content: string }).content))
      : [];

    try {
      const result = await env.AI.run(MODEL, {
        messages: buildKiraMessages(ageBand, safeHistory, message),
        max_completion_tokens: 280,
        temperature: 0.55,
        chat_template_kwargs: { enable_thinking: false },
      });
      const aiResult = result as {
        response?: unknown;
        choices?: Array<{ message?: { content?: unknown } }>;
      };
      // Gemma 4 returns the OpenAI-compatible choices format. Prefer it:
      // some runtimes may also include an empty legacy "response" field.
      const choiceContent = aiResult.choices?.[0]?.message?.content;
      const output = typeof choiceContent === "string" && choiceContent.trim()
        ? choiceContent
        : aiResult.response;
      if (typeof output !== "string" || !output.trim()) {
        return json({ error: "KIRA belum menghasilkan respons yang bisa ditampilkan. Coba ulangi." }, 502, cors);
      }
      return json({ response: output.trim(), model: MODEL }, 200, cors);
    } catch {
      return json({ error: "Layanan AI sedang tidak tersedia. Coba lagi beberapa saat." }, 502, cors);
    }
  },
};
