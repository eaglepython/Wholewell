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
const NV_MODELS = [process.env.NVIDIA_MODEL, "meta/llama-3.3-70b-instruct", "meta/llama-3.1-70b-instruct", "meta/llama-3.1-8b-instruct"].filter(Boolean);
async function nvidia(system, messages, res) {
  let last = { status: 0, detail: "" };
  for (const model of [...new Set(NV_MODELS)]) {
    try {
      const r = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer " + process.env.NVIDIA_API_KEY },
        body: JSON.stringify({ model, messages: [{ role: "system", content: system }, ...messages], temperature: 0.3, max_tokens: 1024, stream: false }),
        signal: AbortSignal.timeout(50000),
      });
      const raw = await r.text();
      let j = null; try { j = JSON.parse(raw); } catch {}
      const text = j?.choices?.[0]?.message?.content;
      if (r.ok && text) return res.status(200).json({ text, model: j.model || model });
      last = { status: r.status, detail: String(j?.detail || j?.error?.message || j?.message || raw).slice(0, 200) };
      console.error("nvidia", model, r.status, last.detail);
      if (r.status === 429) return res.status(429).json({ error: "rate_limited" });
      if (r.status === 401 || r.status === 403) return res.status(503).json({ error: "not_configured", detail: last.detail });
      if (r.status !== 404 && r.status !== 400 && r.status < 500) break;
    } catch (e) {
      last = { status: 0, detail: String(e?.name === "TimeoutError" ? "timed out" : e?.message || e).slice(0, 200) };
      console.error("nvidia", model, last.detail);
    }
  }
  return res.status(502).json({ error: "upstream", status: last.status, detail: last.detail });
}
