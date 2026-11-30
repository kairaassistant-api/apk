// Kaira backend: chat (Claude / OpenAI / Gemini), admin users, TTS, file extract
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const env = (k: string) => Deno.env.get(k) || "";

const KEYS: Record<string, string> = {
  claude: env("ANTHROPIC_API_KEY"),
  openai: env("OPENAI_API_KEY"),
  gemini: env("GEMINI_API_KEY"),
};
const MODELS: Record<string, string> = {
  claude: env("CLAUDE_MODEL") || "claude-sonnet-5-5",
  openai: env("OPENAI_MODEL") || "gpt-5.5",
  gemini: env("GEMINI_MODEL") || "gemini-3.5-flash",
};
const providers = () => {
  const have = ["claude", "openai", "gemini"].filter((p) => KEYS[p]);
  const pref = env("AI_PROVIDER");
  return pref && have.includes(pref) ? [pref, ...have.filter((p) => p !== pref)] : have;
};

type Msg = { role: "user" | "assistant"; content: string };
type FileIn = { mime: string; data: string; name?: string };

async function callProvider(p: string, system: string, msgs: Msg[], file?: FileIn): Promise<string> {
  const lastIdx = msgs.length - 1;
  if (p === "claude") {
    const messages = msgs.map((m, i) => {
      if (file && i === lastIdx) {
        const block = file.mime === "application/pdf"
          ? { type: "document", source: { type: "base64", media_type: file.mime, data: file.data } }
          : { type: "image", source: { type: "base64", media_type: file.mime, data: file.data } };
        return { role: m.role, content: [block, { type: "text", text: m.content }] };
      }
      return m;
    });
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": KEYS.claude, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODELS.claude, max_tokens: 2000, system, messages }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error("claude: " + (j.error?.message || r.status));
    return (j.content || []).map((c: any) => c.text || "").join("");
  }
  if (p === "openai") {
    const messages: any[] = [{ role: "system", content: system }];
    msgs.forEach((m, i) => {
      if (file && i === lastIdx) {
        const part = file.mime === "application/pdf"
          ? { type: "file", file: { filename: file.name || "file.pdf", file_data: `data:${file.mime};base64,${file.data}` } }
          : { type: "image_url", image_url: { url: `data:${file.mime};base64,${file.data}` } };
        messages.push({ role: m.role, content: [{ type: "text", text: m.content }, part] });
      } else messages.push(m);
    });
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: "Bearer " + KEYS.openai, "content-type": "application/json" },
      body: JSON.stringify({ model: MODELS.openai, messages }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error("openai: " + (j.error?.message || r.status));
    return j.choices?.[0]?.message?.content || "";
  }
  // gemini
  const contents = msgs.map((m, i) => {
    const parts: any[] = [{ text: m.content }];
    if (file && i === lastIdx) parts.unshift({ inline_data: { mime_type: file.mime, data: file.data } });
    return { role: m.role === "assistant" ? "model" : "user", parts };
  });
  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODELS.gemini}:generateContent`,
    {
      method: "POST",
      headers: { "x-goog-api-key": KEYS.gemini, "content-type": "application/json" },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents }),
    },
  );
  const j = await r.json();
  if (!r.ok) throw new Error("gemini: " + (j.error?.message || r.status));
  return (j.candidates?.[0]?.content?.parts || []).map((x: any) => x.text || "").join("");
}

async function llm(system: string, msgs: Msg[], file?: FileIn): Promise<string> {
  const errs: string[] = [];
  for (const p of providers()) {
    try {
      return await callProvider(p, system, msgs, file);
    } catch (e) {
      errs.push(String((e as Error).message));
    }
  }
  throw new Error(errs.join(" | ") || "no provider");
}

function parseJSON(t: string): any {
  const s = t.replace(/```json|```/g, "").trim();
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a >= 0 && b > a) {
    try { return JSON.parse(s.slice(a, b + 1)); } catch { /* fall through */ }
  }
  return null;
}

const CHAT_SYSTEM = `You are Kaira, a smart, warm personal AI assistant. Answer any question accurately and helpfully (general knowledge, math, coding, writing, translation, business, planning, careful general info on health/law/money).
Reply in the same language the user writes in (Bangla or English). Keep answers short and clear for voice.
You also manage the user's small-business data. When the user asks to record something, add actions.
Return ONLY a JSON object, no markdown:
{"reply":"text to show/speak","actions":[ ... ]}
Action types (max 5):
{"type":"sale","amount":number,"note":"..."}
{"type":"expense","amount":number,"note":"..."}
{"type":"contact","name":"...","phone":"..."}
{"type":"note","text":"..."}
{"type":"task","text":"..."}
{"type":"learn","topic":"...","text":"..."}
Use "actions":[] when nothing should be saved.`;

function toPcmReply(b64: string) { return { audio: b64, rate: 24000 }; }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: ud } = await admin.auth.getUser(token);
  const user = ud?.user;
  if (!user) return json({ error: "unauthorized" }, 401);

  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  const adminEmail = env("ADMIN_EMAIL").toLowerCase();
  const isAdmin = !!adminEmail && (user.email || "").toLowerCase() === adminEmail;

  // ---- admin ----
  if (body.admin) {
    if (body.admin === "whoami") return json({ admin: isAdmin, email: user.email });
    if (!isAdmin) return json({ error: "শুধু অ্যাডমিন পারবেন" }, 403);
    if (body.admin === "list") {
      const { data, error } = await admin.auth.admin.listUsers({ perPage: 200 });
      if (error) return json({ error: error.message }, 500);
      return json({ users: data.users.map((u) => ({ id: u.id, email: u.email })) });
    }
    if (body.admin === "create") {
      const { error } = await admin.auth.admin.createUser({
        email: String(body.email), password: String(body.password), email_confirm: true,
      });
      return error ? json({ error: error.message }, 400) : json({ ok: true });
    }
    if (body.admin === "delete") {
      if (body.id === user.id) return json({ error: "নিজেকে মুছতে পারবেন না" }, 400);
      const { error } = await admin.auth.admin.deleteUser(String(body.id));
      return error ? json({ error: error.message }, 400) : json({ ok: true });
    }
    return json({ error: "unknown admin action" }, 400);
  }

  // ---- TTS (Gemini) ----
  if (body.tts) {
    if (!KEYS.gemini) return json({ error: "GEMINI_API_KEY সেট করা নেই" }, 503);
    const model = env("GEMINI_TTS_MODEL") || "gemini-2.5-flash-preview-tts";
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": KEYS.gemini, "content-type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: String(body.tts).slice(0, 500) }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: env("TTS_VOICE") || "Kore" } } },
        },
      }),
    });
    const j = await r.json();
    const b64 = j.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!r.ok || !b64) return json({ error: j.error?.message || "tts failed" }, 502);
    return json(toPcmReply(b64));
  }

  // ---- file extract ----
  if (body.extract) {
    const { mime, data, name } = body.extract as FileIn;
    if (!providers().length) return json({ error: "AI key সেট করা নেই" }, 503);
    try {
      const textLike = /^text\//.test(mime) || /json|csv|xml/.test(mime);
      let content = "";
      let out: string;
      if (textLike) {
        content = new TextDecoder().decode(Uint8Array.from(atob(data), (c) => c.charCodeAt(0))).slice(0, 20000);
        out = await llm("Summarize in 2-3 sentences, same language as the text. Return ONLY JSON {\"summary\":\"...\"}.",
          [{ role: "user", content: content.slice(0, 8000) }]);
        return json({ summary: parseJSON(out)?.summary || "", content });
      }
      out = await llm(
        "Read the attached file. Return ONLY JSON {\"summary\":\"2-3 sentence summary\",\"content\":\"full extracted text, max 20000 chars\"}.",
        [{ role: "user", content: "File: " + (name || "file") }], { mime, data, name },
      );
      const j = parseJSON(out) || {};
      return json({ summary: j.summary || "", content: String(j.content || "").slice(0, 20000) });
    } catch (e) {
      return json({ error: String((e as Error).message) }, 502);
    }
  }

  // ---- chat ----
  if (body.text) {
    if (!providers().length) return json({ error: "no AI key" }, 503);
    const history: Msg[] = (Array.isArray(body.history) ? body.history : [])
      .filter((m: any) => m && (m.role === "user" || m.role === "assistant") && m.content)
      .slice(-6).map((m: any) => ({ role: m.role, content: String(m.content).slice(0, 2000) }));
    const sys = CHAT_SYSTEM + "\n\nUser data (context):\n" + JSON.stringify(body.ctx || {}).slice(0, 8000);
    try {
      const out = await llm(sys, [...history, { role: "user", content: String(body.text).slice(0, 4000) }]);
      const j = parseJSON(out);
      return json({ reply: j?.reply ?? out, actions: Array.isArray(j?.actions) ? j.actions : [] });
    } catch (e) {
      return json({ error: String((e as Error).message) }, 502);
    }
  }

  return json({ error: "unknown request" }, 400);
});
