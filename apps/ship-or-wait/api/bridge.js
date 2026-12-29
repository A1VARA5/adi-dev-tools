import { bridgeNow } from "../lib/bridge.mjs";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.writeHead(405, { allow: "GET" }).end();
  const send = (code, cache, body) => res.writeHead(code, { "content-type": "application/json", "cache-control": cache, "access-control-allow-origin": "*" }).end(JSON.stringify(body));
  let now;
  try { now = await bridgeNow(); }
  catch (e) { console.error("bridge:", e.message); return send(503, "no-store", { error: "ADI or Ethereum didn't answer. Try again in a minute." }); }
  send(200, "public, max-age=0, s-maxage=60", now);
}
