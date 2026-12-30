// Checks what this repo says about ADI Chain against ADI Chain.
//
//   pnpm facts
//
// Read only. It needs no key and spends nothing: the EIP-7702 check signs with a wallet it makes
// up on the spot and asks the node to simulate the call.
// Exit 0: all true today. 1: something we say is wrong. 2: the network didn't answer, so not checked.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import * as sdk from "../packages/sdk/dist/index.js";
const NULLIFIER = /NULLIFIER = "(0x\w{40})"/.exec(readFileSync(new URL("../apps/ship-or-wait/lib/where.mjs", import.meta.url), "utf8"))[1];
const BRIDGEHUB = "0x7a38c18a229ef8a0ae7104ba272a46280f2d59cb";
const { Wallet, Interface, id } = createRequire(new URL("../packages/sdk/package.json", import.meta.url))("ethers");

const results = [];
// One question at a time for each network, ADI blocks you for a while if you ask too much at once.
const queue = new Map();
const down = new Map(); // a network that didn't answer three times won't answer the next forty questions either
const call = (net, method, params = []) => {
  const mine = (queue.get(net.rpcUrl) ?? Promise.resolve()).then(() => ask(net, method, params));
  queue.set(net.rpcUrl, mine.catch(() => {}));
  return mine;
};
const ask = async (net, method, params) => {
  if (down.has(net.rpcUrl)) throw new Offline(down.get(net.rpcUrl));
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(net.rpcUrl, {
        method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      if (r.status === 429 || r.status >= 500) throw new Error("http " + r.status);
      const j = await r.json();
      if (!("result" in j) && !j.error) throw new Error("half an answer");
      // "No such method" and "it reverted" are answers. Everything else, like a rate limit, means nobody checked.
      if (j.error && ![-32601, 3].includes(j.error.code)) throw new Error(j.error.message);
      return j;
    } catch (e) {
      if (i === 2) { down.set(net.rpcUrl, `${method}: ${e.message}`); throw new Offline(down.get(net.rpcUrl)); }
      await new Promise((ok) => setTimeout(ok, 1000 * (i + 1)));
    }
  }
};
class Offline extends Error {}
const fact = async (name, test) => {
  try {
    const got = await test();
    results.push([got === true ? "TRUE" : "WRONG", name, got === true ? "" : got]);
  } catch (e) {
    results.push([e instanceof Offline ? "NO ANSWER" : "WRONG", name, e.message]);
  }
};
const is = (got, want) => (got === want ? true : `got ${JSON.stringify(got)}, we say ${JSON.stringify(want)}`);
// An error isn't "no code". It means nobody checked.
const answer = async (...q) => { const r = await call(...q); if (typeof r.result !== "string") throw new Offline(`${q[1]}: ${r.error?.message ?? "no result"}`); return r.result; };
const hasCode = async (net, a) => (await answer(net, "eth_getCode", [a, "latest"])).length > 2;
const text = (hex) => Buffer.from(hex.slice(2), "hex").toString().replace(/[^\x21-\x7e]/g, "");

const nets = { mainnet: sdk.ADI_MAINNET, testnet: sdk.ADI_TESTNET };
const jobs = [];
for (const [n, net] of Object.entries(nets)) {
  jobs.push(fact(`${n}: chain id is ${net.chainId}`, async () => is(Number((await call(net, "eth_chainId")).result), net.chainId)));
  jobs.push(fact(`${n}: hex chain id matches`, async () => is(Number(net.chainIdHex), net.chainId)));
  for (const [k, a] of Object.entries(sdk.AA_ENTRY_POINTS)) jobs.push(fact(`${n}: EntryPoint ${k} is deployed`, async () => is(await hasCode(net, a), true)));
  for (const [k, a] of Object.entries(sdk.L2_CONTRACTS)) {
    const want = n === "mainnet" || !["ddsc", "usdc"].includes(k);
    jobs.push(fact(`${n}: ${k} is ${want ? "" : "not "}deployed`, async () => is(await hasCode(net, a), want)));
  }
  for (const [k, a] of Object.entries(sdk.ERC8004_REGISTRIES)) jobs.push(fact(`${n}: ERC-8004 ${k} registry is ${n === "mainnet" ? "" : "not "}deployed`, async () => is(await hasCode(net, a), n === "mainnet")));
  for (const m of ["eth_sendUserOperation", "eth_supportedEntryPoints"]) jobs.push(fact(`${n}: the RPC is not a bundler (${m})`, async () => is((await call(net, m)).error?.code, -32601)));
  jobs.push(fact(`${n}: finality methods answer`, async () => is(typeof (await call(net, "zks_getFinalityStatus")).result?.lastExecutedBlock, "number")));
  jobs.push(fact(`${n}: the RPC knows the pending tag`, async () => is(!!(await call(net, "eth_getBlockByNumber", ["pending", false])).result, true)));
  jobs.push(fact(`${n}: block.prevrandao is always 1`, async () => is(Number(await answer(net, "eth_call", [{ data: "0x445f5260205ff3" }, "latest"])), 1)));
  // With no code there is nothing to call, so our docs tell people not to.
  for (const [k, a] of [["nonce holder", "0x8003"], ["contract deployer", "0x8006"]]) jobs.push(fact(`${n}: ${k} (${a}) has no code`, async () => is(await hasCode(net, "0x" + a.slice(2).padStart(40, "0")), false)));
  jobs.push(fact(`${n}: EIP-7702 works`, async () => {
    const w = Wallet.createRandom(), address = sdk.L2_CONTRACTS.multicall3;
    const a = await w.authorize({ address, nonce: 0, chainId: net.chainId });
    const tx = { from: "0x1111111111111111111111111111111111111111", to: w.address, data: "0x3408e470" }; // getChainId()
    const hex = (x) => "0x" + BigInt(x).toString(16);
    const authorizationList = [{ address, nonce: "0x0", chainId: hex(net.chainId), yParity: hex(a.signature.yParity), r: hex(a.signature.r), s: hex(a.signature.s) }];
    const plain = await call(net, "eth_call", [tx, "latest"]);
    const delegated = await call(net, "eth_call", [{ ...tx, authorizationList }, "latest"]);
    if (plain.result !== "0x") return `an empty wallet answered ${JSON.stringify(plain)}`;
    return delegated.result ? is(Number(delegated.result), net.chainId) : `the delegated call answered ${JSON.stringify(delegated)}`;
  }));
}
for (const [k, a, want] of [["ddsc", sdk.L2_CONTRACTS.ddsc, "DDSC"], ["usdc", sdk.L2_CONTRACTS.usdc, "USDC.e"], ["wadi", sdk.L2_CONTRACTS.wadi, "WADI"]])
  jobs.push(fact(`mainnet: ${k} calls itself ${want}`, async () => { const s = text((await call(nets.mainnet, "eth_call", [{ to: a, data: "0x95d89b41" }, "latest"])).result ?? "0x"); return s.endsWith(want) ? true : `it says ${s}`; }));

// Bridge Watch pays people through this contract, so it has to be the one ADI's bridge really uses.
const ethereum = { rpcUrl: "https://ethereum-rpc.publicnode.com" };
jobs.push(fact("ethereum: ADI's bridge still uses our L1 Nullifier", async () => {
  const router = "0x" + (await answer(ethereum, "eth_call", [{ to: BRIDGEHUB, data: id("assetRouter()").slice(0, 10) }, "latest"])).slice(26);
  const now = "0x" + (await answer(ethereum, "eth_call", [{ to: router, data: id("L1_NULLIFIER()").slice(0, 10) }, "latest"])).slice(26);
  return is(now, NULLIFIER.toLowerCase());
}));

// The registries are proxies, so look for each function in the contract behind them.
for (const [k, a, abi] of [["identity", sdk.ERC8004_REGISTRIES.identity, sdk.ERC8004_IDENTITY_ABI], ["reputation", sdk.ERC8004_REGISTRIES.reputation, sdk.ERC8004_REPUTATION_ABI], ["validation", sdk.ERC8004_REGISTRIES.validation, sdk.ERC8004_VALIDATION_ABI]])
  jobs.push(fact(`mainnet: ERC-8004 ${k} has every function in our ABI`, async () => {
    const slot = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
    const impl = "0x" + (await call(nets.mainnet, "eth_getStorageAt", [a, slot, "latest"])).result.slice(26);
    const code = (await call(nets.mainnet, "eth_getCode", [impl, "latest"])).result;
    const missing = new Interface(abi).fragments.filter((f) => f.type === "function" && !code.includes(f.selector.slice(2).replace(/^0+/, ""))).map((f) => f.name);
    return code.length > 2 && !missing.length ? true : `not there: ${missing.join(", ") || "any code"}`;
  }));

// Every ADI address in the docs, the site and the code has to exist.
const files = execFileSync("git", ["ls-files", "*.md", "*.ts", "*.tsx", "*.mjs", "*.html", "*.sol", "*.toml", "*.js"], { encoding: "utf8" }).trim().split("\n")
  .filter((f) => !f.startsWith("packages/adi-doctor/test/")); // those are dead on purpose
const hosts = new Map();
for (const f of files) for (const m of readFileSync(f, "utf8").matchAll(/https?:\/\/([a-z0-9.-]+\.(?:adifoundation\.ai|adi\.foundation))/g)) hosts.set(m[1], (hosts.get(m[1]) ?? new Set()).add(f));
for (const [h, where] of hosts) jobs.push(fact(`link: ${h} exists`, async () => {
  const { lookup } = await import("node:dns/promises");
  try { await lookup(h); return true; } catch (e) {
    try { await lookup("github.com"); } catch { throw new Offline("no internet here"); }
    if (e.code === "ENOTFOUND") return `no such address, used in ${[...where].join(", ")}`;
    throw new Offline(e.message);
  }
}));

// ADI moves its docs pages around, and the host still answers when the page is gone.
const pages = new Map();
for (const f of files) for (const m of readFileSync(f, "utf8").matchAll(/https:\/\/docs\.adi\.foundation\/[\w./~-]*\w/g)) pages.set(m[0], (pages.get(m[0]) ?? new Set()).add(f));
for (const [url, where] of pages) jobs.push(fact(`page: ${url} opens`, async () => {
  let r;
  try { r = await fetch(url, { signal: AbortSignal.timeout(15000) }); } catch (e) { throw new Offline(e.message); }
  if (r.status === 404 || r.status === 410) return `http ${r.status}, used in ${[...where].join(", ")}`;
  if (!r.ok) throw new Offline(`http ${r.status}`);
  return true;
}));

await Promise.all(jobs);
results.sort((a, b) => a[1].localeCompare(b[1]));
for (const [s, name, why] of results) console.log(s.padEnd(10), name, why && `\n           ${why}`);
const n = (s) => results.filter((r) => r[0] === s).length;
console.log(`\n${n("TRUE")} true, ${n("WRONG")} wrong, ${n("NO ANSWER")} not checked. ${new Date().toISOString().slice(0, 16)} UTC`);
process.exitCode = n("WRONG") ? 1 : n("NO ANSWER") ? 2 : 0;
