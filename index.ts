// Supabase Edge Function "fb-messenger" (separate from the app backend "dynamic-handler", do NOT deploy this under that name).
// Facebook Page Messenger -> Kaira AI auto-reply
// Secrets: FB_VERIFY_TOKEN, FB_APP_SECRET, FB_PAGE_TOKEN, ANTHROPIC_API_KEY, optional PAGE_INFO (shop details)
const env = (k: string) => Deno.env.get(k) ?? "";
async function sigOk(req: Request, raw: string) {
  const sig = (req.headers.get("x-hub-signature-256") ?? "").replace("sha256=", "");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env("FB_APP_SECRET")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  return sig.length === hex.length && sig === hex;
}
async function ai(text: string) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": env("ANTHROPIC_API_KEY"), "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: "claude-sonnet-5-5", max_tokens: 500,
      system: "You are Kaira, a polite customer-support assistant for a Facebook page. Reply in the customer's language (Bengali by default), short and clear, plain text. Use only this page info: " + env("PAGE_INFO") + ". If unsure about price, stock or orders, say a team member will confirm soon. Never ask for passwords or OTP.",
      messages: [{ role: "user", content: text.slice(0, 1500) }],
    }),
  });
  const j = await r.json();
  return j?.content?.[0]?.text ?? "ধন্যবাদ! আমাদের টিম শীঘ্রই আপনাকে জানাবে।";
}
async function send(psid: string, text: string) {
  await fetch("https://graph.facebook.com/v21.0/me/messages?access_token=" + env("FB_PAGE_TOKEN"), {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ recipient: { id: psid }, messaging_type: "RESPONSE", message: { text: text.slice(0, 1900) } }),
  });
}
Deno.serve(async (req) => {
  const u = new URL(req.url);
  if (req.method === "GET") {
    return u.searchParams.get("hub.verify_token") === env("FB_VERIFY_TOKEN") && env("FB_VERIFY_TOKEN")
      ? new Response(u.searchParams.get("hub.challenge")) : new Response("forbidden", { status: 403 });
  }
  const raw = await req.text();
  if (!(await sigOk(req, raw))) return new Response("bad signature", { status: 401 });
  const body = JSON.parse(raw);
  const jobs: Promise<void>[] = [];
  for (const en of body.entry ?? []) for (const m of en.messaging ?? []) {
    if (m.message?.text && !m.message.is_echo) jobs.push((async () => send(m.sender.id, await ai(m.message.text)))().catch((e) => console.error("reply failed", e)));
  }
  // ack Facebook immediately (avoids webhook retries); replies finish in background
  // @ts-ignore EdgeRuntime is provided by Supabase
  EdgeRuntime.waitUntil(Promise.all(jobs));
  return new Response("ok");
});
