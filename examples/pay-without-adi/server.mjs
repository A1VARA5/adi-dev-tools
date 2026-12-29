import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { Wallet, formatEther, getAddress } from "ethers";
import { ADI_MAINNET, ADI_TESTNET, getADIProvider } from "@adi-devtools/sdk";
import { Refused, createShop } from "./shop.mjs";

const ITEMS = { sticker: { name: "One sticker", price: 1_000_000 } }; // 1.00, prices live on the server
const here = (f) => new URL(f, import.meta.url);
const PAGE = { "/": [here("index.html"), "text/html"], "/app.js": [here("app.js"), "text/javascript"], "/ethers.js": [pathToFileURL(createRequire(import.meta.url).resolve("ethers").replace(/lib\.commonjs.*/, "dist/ethers.min.js")), "text/javascript"] };

export async function start({ relayer, tokenAddress, shopAddress, net, port = 3000, perMinute = 20, testMoney = net.chainId === ADI_TESTNET.chainId }) {
  const shop = await createShop({ relayer, tokenAddress, shopAddress });
  const hits = new Map();
  const given = new Set();
  setInterval(() => hits.clear(), 60_000).unref();

  const routes = {
    "GET /config": async () => ({ network: { name: net.name, chainId: net.chainId, chainIdHex: net.chainIdHex, rpcUrl: net.rpcUrl, explorerUrl: net.explorerUrl }, decimals: shop.decimals, items: ITEMS, testMoney }),
    "GET /balance": async (_, q) => {
      const a = address(q.get("address"));
      const [adi, dollars] = await Promise.all([relayer.provider.getBalance(a), shop.token.balanceOf(a)]);
      return { adi: formatEther(adi), dollars: dollars.toString() };
    },
    "POST /order": async (b) => {
      if (!Object.hasOwn(ITEMS, b.item)) throw new Refused("We don't sell that.");
      const from = address(b.from);
      const order = shop.createOrder(b.item, ITEMS[b.item].price);
      return { id: order.id, sign: shop.toSign(order, from) };
    },
    "POST /pay": async (b) => view(await shop.pay(b.id, b.from, b.signature)),
    "GET /order": async (_, q) => view(await shop.status(q.get("id"))),
    // Testnet only, so you can try it without hunting for play money.
    "POST /test-money": async (b) => {
      if (!testMoney) throw new Refused("Only on testnet.");
      const to = address(b.address);
      if (given.has(to) || given.size >= 500) throw new Refused("You already got some.");
      given.add(to);
      try { await shop.inLine(async () => (await shop.token.mint(to, 5_000_000)).wait()); } catch (e) { given.delete(to); throw e; }
      return { ok: true };
    },
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const send = (code, body, type = "application/json") => res.writeHead(code, {
      "content-type": `${type}; charset=utf-8`, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
      "content-security-policy": `default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    }).end(type === "application/json" ? JSON.stringify(body) : body);
    try {
      if (req.method === "GET" && Object.hasOwn(PAGE, url.pathname)) return send(200, readFileSync(PAGE[url.pathname][0]), PAGE[url.pathname][1]);
      const route = Object.hasOwn(routes, `${req.method} ${url.pathname}`) && routes[`${req.method} ${url.pathname}`];
      if (!route) return send(404, { error: "Nothing here." });
      if (req.method === "POST") {
        // Every POST can cost you ADI. Behind a proxy, use the address the proxy gives you instead.
        const who = req.socket.remoteAddress;
        hits.set(who, (hits.get(who) ?? 0) + 1);
        if (hits.get(who) > perMinute) return send(429, { error: "Slow down, try again in a minute." });
      }
      let raw = "";
      for await (const chunk of req) if ((raw += chunk).length > 5_000) return send(413, { error: "Too big." });
      let body = {};
      if (raw) try { body = JSON.parse(raw); } catch { throw new Refused("That's not JSON."); }
      if (!body || typeof body !== "object") throw new Refused("That's not JSON.");
      send(200, await route(body, url.searchParams));
    } catch (e) {
      if (e instanceof Refused) return send(400, { error: e.message });
      console.error(`${req.method} ${url.pathname} failed:`, e.shortMessage ?? e.message);
      send(502, { error: "Something broke on our side. Check the order again before you pay twice." });
    }
  });
  await new Promise((ok, no) => server.once("error", no).listen(port, ok));
  return server;
}

const view = ({ id, item, status, tx }) => ({ id, item, status, tx });
function address(a) { try { return getAddress(a); } catch { throw new Refused("That's not an address."); } }

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { RELAYER_KEY, SHOP_ADDRESS, TOKEN_ADDRESS, NETWORK = "testnet", PORT = "3000" } = process.env;
  if (!RELAYER_KEY || !SHOP_ADDRESS || !TOKEN_ADDRESS) throw new Error("Fill in RELAYER_KEY, SHOP_ADDRESS and TOKEN_ADDRESS in .env first");
  if (!["testnet", "mainnet"].includes(NETWORK)) throw new Error("NETWORK is testnet or mainnet");
  const relayer = new Wallet(RELAYER_KEY, getADIProvider(NETWORK));
  await start({ relayer, tokenAddress: TOKEN_ADDRESS, shopAddress: SHOP_ADDRESS, net: NETWORK === "mainnet" ? ADI_MAINNET : ADI_TESTNET, port: Number(PORT) });
  console.log(`http://localhost:${PORT}  fees paid by ${relayer.address}, ${formatEther(await relayer.provider.getBalance(relayer.address))} ADI left`);
}
