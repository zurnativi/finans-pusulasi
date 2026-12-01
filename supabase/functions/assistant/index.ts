// Finans Pusulası — "assistant" Edge Function (Supabase, Deno). v8.13.0
// Görev: giriş yapmış kullanıcının sorusunu, sitenin hesapladığı özet bağlamla birlikte Google Gemini'ye iletmek (anahtar tarayıcıya hiç gelmez).
// Anahtar yoksa 503 { code: "no-key" } döner; site bunu görünce "Yerleşik asistan"a düşer. Kurulum ve anahtar ekleme: README.md.
// Güvenlik: yalnız oturum açmış kullanıcı (Supabase JWT, auth.getUser ile doğrulanır); CORS yalnız sitenin adresi; kullanıcı başına basit hız sınırı;
// girdi boyutu sınırlı; yanıt ve hata günlüklerine soru/bağlam yazılmaz.
import { createClient } from "npm:@supabase/supabase-js@2";

const ORIGINS = ["https://zurnativi.github.io"];
const MODEL = Deno.env.get("GEMINI_MODEL") ?? "gemini-2.5-flash";
const SYSTEM =
  'Sen "Finans Pusulası" uygulamasının Türkçe yatırım asistanısın. Her zaman Türkçe, sade ve kısa yaz. ' +
  'YALNIZCA verilen bağlamdaki rakamları kullan; bağlamda olmayan fiyat, getiri veya rakam UYDURMA — yoksa "bu veri sitede yok" de. ' +
  "Yalnızca helal ve spot araçlar: kripto, vadeli/opsiyon, kaldıraç, açığa satış, faizli ürün (mevduat faizi, tahvil, bono, repo) önerme. " +
  "Önerilebilecekler: katılım fonları, kira sertifikası (sukuk), altın, katılım endeksi hisseleri, helal ETF'ler. " +
  "Kararı kullanıcı verir; yatırım tavsiyesi olmadığını kısaca belirt.";
const LIMIT_PER_MIN = 6;
const hits = new Map<string, number[]>();

function cors(origin: string | null): Record<string, string> {
  const o = origin && ORIGINS.includes(origin) ? origin : ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": o,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function json(body: unknown, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json; charset=utf-8" } });
}
function clip(s: unknown, n: number): string { return String(s ?? "").slice(0, n); }

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "yalnız POST" }, 405, origin);

  const auth = req.headers.get("Authorization") ?? "";
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anon || !auth.startsWith("Bearer ")) return json({ error: "oturum gerekli", code: "auth" }, 401, origin);
  const sb = createClient(url, anon, { global: { headers: { Authorization: auth } } });
  const { data: u, error: ue } = await sb.auth.getUser(auth.slice(7));
  if (ue || !u?.user) return json({ error: "oturum geçersiz", code: "auth" }, 401, origin);

  const now = Date.now(), uid = u.user.id, list = (hits.get(uid) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= LIMIT_PER_MIN) return json({ error: "çok sık istek; biraz bekle", code: "rate" }, 429, origin);
  list.push(now); hits.set(uid, list);

  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return json({ error: "yapay zekâ anahtarı henüz eklenmedi", code: "no-key" }, 503, origin);

  let body: { question?: string; context?: string; history?: { role: string; text: string }[] };
  try { body = await req.json(); } catch { return json({ error: "geçersiz istek" }, 400, origin); }
  const question = clip(body.question, 1500).trim();
  if (!question) return json({ error: "soru boş" }, 400, origin);
  const context = clip(body.context, 12000);
  const history = (Array.isArray(body.history) ? body.history : []).slice(-6).map((m) => ({
    role: m && m.role === "assistant" ? "model" : "user",
    parts: [{ text: clip(m && m.text, 2000) }],
  }));
  const contents = [...history, { role: "user", parts: [{ text: "Sitenin hesapladığı güncel özet (yalnız bu rakamları kullan):\n" + context + "\n\nSoru: " + question }] }];

  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents, generationConfig: { temperature: 0.3, maxOutputTokens: 900 } }),
      signal: AbortSignal.timeout(25_000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return json({ error: "yapay zekâ servisi hata verdi (" + r.status + ")", code: r.status === 429 ? "rate" : "upstream" }, r.status === 429 ? 429 : 502, origin);
    const text = (j?.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("").trim();
    if (!text) return json({ error: "boş yanıt", code: "empty" }, 502, origin);
    return json({ text, model: MODEL }, 200, origin);
  } catch (_e) {
    return json({ error: "yapay zekâ servisine ulaşılamadı", code: "upstream" }, 502, origin);
  }
});
