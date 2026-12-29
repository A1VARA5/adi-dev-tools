import { forgotten } from "../lib/forgotten.mjs";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.writeHead(405, { allow: "GET" }).end();
  const send = (code, cache, body) => res.writeHead(code, { "content-type": "application/json", "cache-control": cache, "access-control-allow-origin": "*" }).end(JSON.stringify(body));
  let list;
  try { list = await forgotten(); }
  catch (e) { console.error("forgotten:", e.message); return send(503, "no-store", { error: "ADI or Ethereum didn't answer. Try again in a minute." }); }
  // Everybody gets the same list for 30 seconds, so ADI's node isn't asked by every visitor.
  send(200, "public, max-age=0, s-maxage=30", list);
}
