import { checkPayment } from "../lib/check.mjs";

export default async function handler(req, res) {
  if (req.method !== "GET") return res.writeHead(405, { allow: "GET" }).end();
  const q = new URL(req.url, "http://x").searchParams, take = (k) => q.get(k)?.trim().slice(0, 80) || undefined;
  const answer = await checkPayment({ tx: take("tx") ?? "", to: take("to"), amount: take("amount"), token: take("token"), network: take("network") });
  res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" }).end(JSON.stringify(answer));
}
