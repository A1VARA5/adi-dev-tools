// npm start      the page, talking to ADI testnet
// npm run demo   the page on a chain inside this program, with a play wallet. No ADI, no MetaMask
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp" };
const RULES = JSON.parse(readFileSync(new URL("public/vercel.json", import.meta.url), "utf8")).headers[0].headers;
const root = fileURLToPath(new URL("public/", import.meta.url));

/** The demo's chain. It also plays Ethereum: a block becomes final after `finalAfter` seconds. */
async function playChain(finalAfter) {
  const { chain } = await import("./test/chain.mjs");
  const s = await chain(), seen = [], eth = (method, params) => s.ask(method, params);
  const look = async () => { const n = Number(await eth("eth_blockNumber")); if (seen.at(-1)?.n !== n) seen.push({ n, at: Date.now() }); s.proven = seen.findLast((b) => Date.now() - b.at >= finalAfter * 1000)?.n ?? 0; };
  await look(); setInterval(look, 500).unref();
  return s;
}

export async function serve({ demo = false, port = 4880, finalAfter = 20 } = {}) {
  const play = demo && (await playChain(finalAfter));
  const wallet = play && `window.ethereum={request:async({method:m,params:p=[]})=>{if(m==="eth_requestAccounts")m="eth_accounts";const r=await(await fetch("/rpc",{method:"POST",body:JSON.stringify([{jsonrpc:"2.0",id:1,method:m,params:p}])})).json();if(r[0].error)throw Object.assign(new Error(r[0].error.message),r[0].error);return r[0].result}};`;
  const server = createServer(async (q, s) => {
    const reply = (type, body, code = 200) => { s.writeHead(code, { "content-type": type, ...Object.fromEntries(RULES.map(({ key, value }) => [key, demo ? value.replace("connect-src", "connect-src 'self'") : value])) }); s.end(body); };
    try {
      const path = new URL(q.url, "http://x").pathname;
      if (play && path === "/rpc") {
        let raw = ""; for await (const c of q) raw += c;
        return reply("application/json", JSON.stringify(await Promise.all(JSON.parse(raw).map(async ({ id, method, params }) => {
          try { return { jsonrpc: "2.0", id, result: await play.ask(method, params) }; } catch (e) { return { jsonrpc: "2.0", id, error: { code: e.code ?? -32000, message: e.message, data: typeof e.data === "string" ? e.data : e.data?.data } }; }
        }))));
      }
      if (play && path === "/config.js") return reply(TYPES[".js"], `${wallet}export default ${JSON.stringify({ chainId: play.chainId, name: "a play chain", rpc: "/rpc", explorer: "https://explorer.ab.testnet.adifoundation.ai", contract: play.contract })};`);
      const file = normalize(root + (path === "/" ? "index.html" : decodeURIComponent(path)));
      if (!file.startsWith(normalize(root))) return reply("text/plain", "no", 404);
      reply(TYPES[extname(file)] ?? "application/octet-stream", await readFile(file));
    } catch { reply("text/plain", "not found", 404); }
  });
  await new Promise((ok, no) => server.once("error", no).listen(port, "127.0.0.1", ok));
  return { url: `http://localhost:${server.address().port}`, play, close: () => { server.close(); server.closeAllConnections(); } };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(`Open ${(await serve({ demo: process.argv[2] === "demo", port: Number(process.env.PORT ?? 4880) })).url}`);
