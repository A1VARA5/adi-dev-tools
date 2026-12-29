// A page on your own computer that registers the agent with your browser wallet.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { formatEther, getAddress, isHexString } from "ethers";
import { ADI_MAINNET, ERC8004_REGISTRIES } from "@adi-devtools/sdk";
import { registered, registry, rehearse } from "./agent.mjs";

const FILES = { "/": ["page.html", "text/html"], "/page.js": ["page.js", "text/javascript"] };

export async function servePage({ provider, uri, file, port = 4321 }) {
  const data = registry(provider).interface.encodeFunctionData("register(string)", [uri]);
  const routes = {
    "/agent": async () => ({ name: file.name, description: file.description, services: file.services ?? [], chain: { chainId: ADI_MAINNET.chainIdHex, chainName: ADI_MAINNET.name, rpcUrls: [ADI_MAINNET.rpcUrl], blockExplorerUrls: [ADI_MAINNET.explorerUrl], nativeCurrency: { name: "ADI", symbol: "ADI", decimals: 18 } } }),
    "/plan": async (q) => {
      const from = getAddress(q.get("from"));
      const [r, balance] = await Promise.all([rehearse(provider, uri, from), provider.getBalance(from)]);
      return { id: String(r.id), cost: formatEther(r.cost), balance: formatEther(balance), enough: balance > (r.cost * 3n) / 2n, tx: { from, to: ERC8004_REGISTRIES.identity, data, value: "0x0" } };
    },
    "/result": async (q) => {
      if (!isHexString(q.get("tx"), 32)) throw new Error("That's not a transaction hash.");
      const receipt = await provider.getTransactionReceipt(q.get("tx"));
      if (!receipt) return { waiting: true };
      const link = `${ADI_MAINNET.explorerUrl}/tx/${receipt.hash}`;
      if (receipt.status !== 1) return { failed: true, link };
      return { id: String(registered(receipt, q.get("from")).id), link };
    },
  };
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, "http://localhost");
    const send = (code, body, type = "application/json") => res.writeHead(code, { "content-type": `${type}; charset=utf-8`, "cache-control": "no-store", "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" }).end(type === "application/json" ? JSON.stringify(body) : body);
    if (req.method !== "GET") return send(405, {});
    if (Object.hasOwn(FILES, u.pathname)) return send(200, readFileSync(new URL(FILES[u.pathname][0], import.meta.url)), FILES[u.pathname][1]);
    if (!Object.hasOwn(routes, u.pathname)) return send(404, {});
    try { send(200, await routes[u.pathname](u.searchParams)); } catch (e) { send(502, { error: (e.shortMessage ?? e.message).slice(0, 200) }); }
  });
  // Only this computer can open it.
  await new Promise((ok, no) => server.once("error", no).listen(port, "127.0.0.1", ok));
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}
