/**
 * "Write it for me": drafts a listing description from what the seller has filled in.
 *
 * POST /api/v1/ai/describe  { title, category?, price?, currency?, condition?, delivery?,
 *                             city?, notes?, language? }  →  { description }
 *
 * Signed-in users only: the access token is checked here with the same secret the services
 * use, so this costs nothing for anonymous traffic. The draft goes back to the form for the
 * seller to edit; nothing is saved or published by this endpoint.
 */

const MODEL = "@cf/meta/llama-3.1-8b-instruct";
const MAX_FIELD = 200;
const MAX_NOTES = 400;

interface DescribeEnv {
  AI: Ai;
  JWT_SECRET?: unknown;
}

const clean = (v: unknown, max = MAX_FIELD) =>
  typeof v === "string" || typeof v === "number" ? String(v).replace(/\s+/g, " ").trim().slice(0, max) : "";

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

/** Verifies an HS256/384/512 access token from the Authorization header. Returns its subject or null. */
export async function verifyAccessToken(request: Request, secret: unknown): Promise<string | null> {
  const header = request.headers.get("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || typeof secret !== "string" || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const head = JSON.parse(new TextDecoder().decode(b64url(parts[0])));
    const hash = ({ HS256: "SHA-256", HS384: "SHA-384", HS512: "SHA-512" } as Record<string, string>)[head.alg];
    if (!hash) return null;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash }, false, ["verify"]);
    const ok = await crypto.subtle.verify("HMAC", key, b64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;
    const claims = JSON.parse(new TextDecoder().decode(b64url(parts[1])));
    if (claims.typ && claims.typ !== "access") return null;
    if (typeof claims.exp === "number" && claims.exp * 1000 < Date.now()) return null;
    return typeof claims.sub === "string" ? claims.sub : null;
  } catch {
    return null;
  }
}

export async function describeListing(request: Request, env: DescribeEnv): Promise<Response> {
  if (request.method !== "POST") return Response.json({ error: "Use POST" }, { status: 405 });
  if (!(await verifyAccessToken(request, env.JWT_SECRET))) {
    return Response.json({ error: "Sign in to use the description writer." }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return Response.json({ error: "Send the listing details as JSON." }, { status: 400 }); }

  const title = clean(body.title);
  if (title.length < 3) return Response.json({ error: "Add a title first, so there is something to describe." }, { status: 400 });
  const polish = clean(body.language, 5).toLowerCase().startsWith("pl");
  const facts = [
    ["Title", title],
    ["Category", clean(body.category)],
    ["Price", [clean(body.price, 20), clean(body.currency, 5)].filter(Boolean).join(" ")],
    ["Condition", clean(body.condition)],
    ["Delivery", clean(body.delivery)],
    ["City", clean(body.city)],
    ["Seller's notes", clean(body.notes, MAX_NOTES)],
  ].filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("\n");

  const system = [
    "You write short, honest listing descriptions for a local student marketplace.",
    `Write in ${polish ? "Polish" : "English"}.`,
    "2 to 4 sentences, under 90 words, plain text only: no headings, lists, emojis, hashtags or quotation marks.",
    "Use only the facts given. Never invent brand names, sizes, specifications, guarantees or condition details.",
    "Do not repeat the price. Mention delivery or collection and the city if given.",
    "Friendly and clear, like a trustworthy seller. Do not address the reader as 'dear'.",
  ].join(" ");

  try {
    const result = await env.AI.run(MODEL as Parameters<Ai["run"]>[0], {
      messages: [{ role: "system", content: system }, { role: "user", content: `Listing details:\n${facts}` }],
      max_tokens: 220,
      temperature: 0.7,
    } as never) as { response?: string };
    const description = String(result?.response || "").replace(/^["'\s]+|["'\s]+$/g, "").trim().slice(0, 1200);
    if (!description) throw new Error("empty");
    return Response.json({ description }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("describe failed:", error);
    return Response.json({ error: "Could not write a description right now. Please try again." }, { status: 502 });
  }
}
