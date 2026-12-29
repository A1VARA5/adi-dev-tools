// Keeps packages/adi-doctor/retired.json true.
//
//   pnpm retired
//
// 1. Proves every retired value again: the host is still gone, the contract is still replaced.
// 2. Reads the whole history of ADI's public docs and lists values that disappeared but nobody looked at yet.
// It never adds anything by itself, because "not in the docs any more" doesn't mean "wrong".
// Exit 0: all good. 1: something to look at. 2: a network didn't answer, so not checked.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const DOCS = "https://github.com/ADI-Foundation-Labs/ADI-Network-Documentation.git";
const ETH = "https://ethereum-rpc.publicnode.com", ADI = "https://rpc.adifoundation.ai", TEST = "https://rpc.ab.testnet.adifoundation.ai";
const IMPLEMENTATION = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";

export function valuesIn(text) {
  const out = new Set();
  for (const m of text.matchAll(/(?<![0-9a-z])0x[0-9a-f]{40}(?![0-9a-f])/gi)) out.add(m[0].toLowerCase());
  for (const m of text.matchAll(/https?:\/\/([a-z0-9.-]+\.(?:adifoundation\.ai|adi\.foundation))/gi)) out.add(m[1].toLowerCase());
  return out;
}

/** docs: [commit, date, Set of values], oldest first. */
export function goneValues(docs) {
  const gone = new Map();
  let before = new Set();
  for (const [commit, since, now] of docs) {
    for (const v of before) if (!now.has(v)) gone.set(v, { value: v, commit, since });
    for (const v of now) gone.delete(v);
    before = now;
  }
  return [...gone.values()];
}

function readDocs() {
  const dir = mkdtempSync(join(tmpdir(), "adi-docs-"));
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] });
  try {
    execFileSync("git", ["clone", "-q", "--bare", DOCS, dir], { stdio: "ignore", timeout: 90_000 });
    return git("log", "--first-parent", "--reverse", "--format=%h %ad", "--date=short").trim().split("\n").map((l) => {
      const [h, date] = l.split(" ");
      let text = "";
      // git grep exits with 1 when nothing matches, which is fine for the first commits.
      try { text = git("grep", "-hiE", "0x[0-9a-f]{40}|adifoundation|adi\\.foundation", h, "--", "*.md"); } catch (e) { if (e.status !== 1) throw e; }
      return [h, date, valuesIn(text)];
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

class Offline extends Error {}
async function rpc(url, method, params) {
  for (let i = 0; ; i++) try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(12_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = await r.json();
    if (j.error) return { error: j.error.message };
    return j.result;
  } catch (e) { if (i === 2) throw new Offline(`${method}: ${e.message}`); await new Promise((ok) => setTimeout(ok, 1500 * (i + 1))); }
}

/** true when it's still retired, otherwise what we found. */
async function prove(r) {
  const { id } = createRequire(new URL("../packages/sdk/package.json", import.meta.url))("ethers");
  const has = (hex) => (typeof hex === "string" && r.now && hex.toLowerCase().includes(r.now.slice(2)) ? true : `the chain says ${JSON.stringify(hex)}, we say ${r.now}`);
  const p = r.proof;
  if (p.type === "host-gone") {
    const { lookup } = await import("node:dns/promises");
    try { await lookup(r.value); return "it exists again"; } catch (e) { if (e.code === "ENOTFOUND") return true; throw new Offline(e.message); }
  }
  if (p.type === "no-code") {
    for (const url of [ETH, ADI, TEST]) { const c = await rpc(url, "eth_getCode", [r.value, "latest"]); if (c !== "0x") return `there's something at this address on ${url}`; }
    return true;
  }
  if (p.type === "behind") {
    const slot = await rpc(ETH, "eth_getStorageAt", [r.now, IMPLEMENTATION, "latest"]);
    return String(slot).toLowerCase().endsWith(r.value.slice(2)) ? true : `${r.now} runs on other code now: ${JSON.stringify(slot)}`;
  }
  if (p.type === "rpc") return has(await rpc(ADI, p.method, []));
  if (p.type === "getter") return has(await rpc(ETH, "eth_call", [{ to: p.at, data: id(p.call).slice(0, 10) }, "latest"]));
  return `no such proof: ${p.type}`;
}

async function main() {
  const { retired, leftAlone } = JSON.parse(readFileSync(new URL("../packages/adi-doctor/retired.json", import.meta.url), "utf8"));
  let wrong = 0, unchecked = 0;
  for (const r of retired) {
    let s;
    try { s = await prove(r); } catch (e) { if (!(e instanceof Offline)) throw e; unchecked++; console.log(`NO ANSWER  ${r.value}  ${e.message}`); continue; }
    if (s !== true) wrong++;
    console.log(`${s === true ? "PROVEN   " : "WRONG    "}  ${r.value}${s === true ? "" : `\n           ${s}`}`);
  }
  try {
    const docs = readDocs(), now = docs.at(-1)[2], known = new Set([...retired.map((r) => r.value), ...Object.keys(leftAlone)]);
    const fresh = goneValues(docs).filter((g) => !known.has(g.value));
    for (const g of fresh) { wrong++; console.log(`NEW        ${g.value} left ADI's docs on ${g.since}, commit ${g.commit}. Is it wrong to use? Then add it to retired.json with a proof, or to leftAlone.`); }
    for (const r of retired) if (now.has(r.value)) { wrong++; console.log(`BACK       ${r.value} is in ADI's docs again`); }
    console.log(`\nread ${docs.length} versions of ADI's docs, the last one from ${docs.at(-1)[1]}`);
  } catch (e) { unchecked++; console.log(`NO ANSWER  ADI's docs: ${e.message}`); }
  console.log(`${retired.length} retired values, ${wrong} to look at, ${unchecked} not checked`);
  process.exitCode = wrong ? 1 : unchecked ? 2 : 0;
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
