import { whereIsMyAdi } from "../lib/where.mjs";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.writeHead(405, { allow: "GET" }).end();
  const answer = await whereIsMyAdi(new URL(req.url, "http://x").searchParams.get("q")?.slice(0, 80));
  // The same question again within 20 seconds gets the same answer, so ADI's node isn't asked twice.
  const cache = answer.answer === "unknown" ? "no-store" : "public, max-age=0, s-maxage=20";
  res.writeHead(200, { "content-type": "application/json", "cache-control": cache, "access-control-allow-origin": "*" }).end(JSON.stringify(answer));
}
