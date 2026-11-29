// Wholewell AI: server-side proxy to the Claude API.
// Set ANTHROPIC_API_KEY in Vercel (Project > Settings > Environment Variables).
// Free alternative: set NVIDIA_API_KEY (from build.nvidia.com) instead; optional NVIDIA_MODEL.
// Optional: WHOLEWELL_MODEL (default claude-opus-5-5), WHOLEWELL_ORIGINS (comma-separated allowed origins).
import Anthropic from "@anthropic-ai/sdk";

const MODEL = process.env.WHOLEWELL_MODEL || "claude-opus-5-5";
const MAX_MESSAGES = 24;
const MAX_CHARS = 60000;

function allowedOrigin(req) {
  const origin = req.headers.origin || "";
  if (!origin) return true; // same-origin requests may omit it
  const host = req.headers.host || "";
  const list = (process.env.WHOLEWELL_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  try {
    const o = new URL(origin);
    if (o.host === host) return true;
    if (list.includes(origin)) return true;
    return /\.vercel\.app$/.test(o.hostname) && o.hostname.startsWith("wholewell");
  } catch { return false; }
}

export default async function handler(req, res) {
  if (req.method === "GET") {
    const provider = process.env.ANTHROPIC_API_KEY ? "claude" : process.env.NVIDIA_API_KEY ? "nvidia" : null;
    return res.status(200).json({ ok: true, configured: !!provider, provider });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "method_not_allowed" });
  if (!allowedOrigin(req)) return res.status(403).json({ error: "forbidden_origin" });
  if (!process.env.ANTHROPIC_API_KEY && !process.env.NVIDIA_API_KEY) return res.status(503).json({ error: "not_configured" });

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const system = String(body.system || "").slice(0, 30000);
  const messages = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-MAX_MESSAGES)
    .map((m) => ({ role: m.role, content: m.content }));
  if (!messages.length || messages[0].role !== "user") return res.status(400).json({ error: "bad_messages" });
  if (system.length + messages.reduce((n, m) => n + m.content.length, 0) > MAX_CHARS) return res.status(413).json({ error: "prompt_too_large" });

  if (!process.env.ANTHROPIC_API_KEY) return nvidia(system, messages, res);
  const client = new Anthropic();
  try {
    const msg = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      system,
      messages,
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    if (msg.stop_reason === "refusal") return res.status(200).json({ error: "refused" });
    const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    if (!text) return res.status(502).json({ error: "empty_completion" });
    return res.status(200).json({ text, model: msg.model });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return res.status(429).json({ error: "rate_limited" });
    if (e instanceof Anthropic.AuthenticationError) return res.status(503).json({ error: "not_configured" });
    if (e instanceof Anthropic.BadRequestError) return res.status(400).json({ error: "bad_request", message: String(e.message).slice(0, 200) });
    if (e instanceof Anthropic.APIError) return res.status(502).json({ error: "upstream", status: e.status });
    return res.status(500).json({ error: "server_error" });
  }
}

// NVIDIA API catalog (OpenAI-compatible, free developer credits). Used only when no Claude key is set.
// NVIDIA retires models often, so pick from the live catalog instead of hard-coding one.
const NV_BASE = "https://integrate.api.nvidia.com/v1";
// Prefer plain instruct models: reasoning models can spend the whole token budget thinking and return no answer.
const NV_PREFER = [/llama-4-maverick/i, /llama-4-scout/i, /mistral.*(large|medium|small).*instruct/i, /llama-3\.\d+-70b-instruct/i, /qwen2\.5.*(72b|instruct)/i, /llama-3\.\d+-nemotron.*70b/i, /nemotron.*super/i, /qwen/i, /gpt-oss-120b/i, /instruct/i];
const REASONING = /nemotron|qwen3|gpt-oss|deepseek-r1|qwq|magistral|think|reason/i;
let nvCatalog = null, nvCatalogAt = 0;
async function nvModels() {
  if (nvCatalog && Date.now() - nvCatalogAt < 6 * 3600e3) return nvCatalog;
  try {
    const r = await fetch(NV_BASE + "/models", { headers: { Authorization: "Bearer " + process.env.NVIDIA_API_KEY }, signal: AbortSignal.timeout(8000) });
    const j = await r.json();
    const ids = (j?.data || []).map((m) => m.id).filter((id) => !/embed|rerank|vision|vlm|guard|safety|reward|retriever|parse|ocr|clip|deplot|kosmos|paligemma|coder|code|math|audio|asr|tts/i.test(id));
    const ranked = [];
    for (const re of NV_PREFER) for (const id of ids) if (re.test(id) && !ranked.includes(id)) ranked.push(id);
    nvCatalog = ranked.slice(0, 4); nvCatalogAt = Date.now();
  } catch (e) { console.error("nvidia models", String(e?.message || e)); nvCatalog = nvCatalog || []; }
  return nvCatalog;
}
async function nvidia(system, messages, res) {
  let last = { status: 0, detail: "" };
  const tried = new Set();
  const queue = [process.env.NVIDIA_MODEL].filter(Boolean);
  if (!queue.length) queue.push(...(await nvModels()));
  const deadline = Date.now() + 52000; // stay inside Vercel's 60 s limit
  for (let i = 0; i < queue.length && tried.size < 4 && deadline - Date.now() > 5000; i++) {
    const model = queue[i]; if (tried.has(model)) continue; tried.add(model);
    try {
      const r = await fetch(NV_BASE + "/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + process.env.NVIDIA_API_KEY },
        body: JSON.stringify({ model, messages: [{ role: "system", content: (REASONING.test(model) ? "detailed thinking off\n/no_think\n" : "") + system }, ...messages], temperature: 0.3, max_tokens: REASONING.test(model) ? 6000 : 2048, stream: false }),
        signal: AbortSignal.timeout(Math.min(45000, deadline - Date.now())),
      });
      const raw = await r.text();
      let j = null; try { j = JSON.parse(raw); } catch {}
      const text = String(j?.choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?(<\/think>|$)/g, "").trim();
      if (r.ok && text) return res.status(200).json({ text, model: j.model || model });
      if (r.ok) { // answered with reasoning only (or nothing): try the next model
        last = { status: 200, detail: "The model returned no answer." };
        console.error("nvidia empty", model, j?.choices?.[0]?.finish_reason);
        if (i === queue.length - 1) for (const m of await nvModels()) if (!tried.has(m)) queue.push(m);
        continue;
      }
      last = { status: r.status, detail: String(j?.detail || j?.error?.message || j?.message || "").slice(0, 200) || "Upstream error." };
      console.error("nvidia", model, r.status, last.detail);
      if (r.status === 429) return res.status(429).json({ error: "rate_limited" });
      if (r.status === 401 || r.status === 403) return res.status(503).json({ error: "not_configured", detail: last.detail });
      if ([400, 404, 410, 422].includes(r.status) || r.status >= 500) {
        nvCatalog = null; // refresh the catalog and try the next model
        if (i === queue.length - 1) for (const m of await nvModels()) if (!tried.has(m)) queue.push(m);
        continue;
      }
      break;
    } catch (e) {
      last = { status: 0, detail: String(e?.name === "TimeoutError" ? "timed out" : e?.message || e).slice(0, 200) };
      console.error("nvidia", model, last.detail);
    }
  }
  if (!tried.size) last.detail = "No NVIDIA chat model available for this key.";
  return res.status(502).json({ error: "upstream", status: last.status, detail: last.detail });
}
