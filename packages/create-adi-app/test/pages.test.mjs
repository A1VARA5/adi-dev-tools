// Every page in this repo that talks to a wallet: does it stop when the wallet is on another chain?
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../../../", import.meta.url);
const pages = execFileSync("git", ["ls-files", "examples/*.html", "packages/create-adi-app/templates/*.html"], { cwd: root, encoding: "utf8" }).trim().split("\n")
  .filter((p) => readFileSync(new URL(p, root), "utf8").includes("wallet_addEthereumChain"));
const html = (p) => readFileSync(new URL(p, root), "utf8").replaceAll("\r\n", "\n");

/** Runs only connectWallet, with a wallet that says yes to everything but stays on its own chain. */
async function connect(page, chainId) {
  const source = html(page);
  const body = [...source.matchAll(/^( *)(?:async function (?:connectWallet|ensureADINetwork)\(|window\.connectWallet = async)[^]*?^\1\}/gm)].map((m) => m[0]).join(";\n");
  const el = () => new Proxy({ classList: { add() {}, remove() {}, toggle() {} }, style: {} }, { get: (t, k) => t[k] ?? "", set: (t, k, v) => ((t[k] = v), true) });
  const made = [], hex = "0x" + chainId.toString(16), signer = { getAddress: async () => "0x" + "11".repeat(20) };
  class BrowserProvider { async getSigner() { made.push(1); return signer; } async getNetwork() { return { chainId: BigInt(chainId) }; } async send(m) { return m === "eth_chainId" ? hex : [await signer.getAddress()]; } }
  class Contract {}
  const ethers = { BrowserProvider, Contract, JsonRpcProvider: class {} };
  const quiet = () => {}, known = { ...ethers, ethers, console, Number, BigInt, String, Error, Promise, parseInt, ADI_TESTNET: { chainId: "0x1869F" }, CONTRACT_ADDRESS: "0x1", CONTRACT_ABI: [], VOTING_ABI: [], document: { getElementById: el, querySelector: el }, window: { ethereum: { on: quiet, request: async ({ method }) => (method === "eth_chainId" ? hex : method.includes("ccounts") ? ["0x" + "11".repeat(20)] : null) } } };
  const world = new Proxy(known, { has: () => true, get: (t, k) => (k === Symbol.unscopables ? undefined : k in t ? t[k] : quiet), set: (t, k, v) => ((t[k] = v), true) });
  await vm.runInNewContext(`(world) => { with (world) { ${body};\n return (window.connectWallet ?? connectWallet)(); } }`)(world);
  return made.length;
}

test("there are pages to test", () => assert.ok(pages.length >= 10, String(pages.length)));
for (const page of pages) {
  test(`${page}: connects on ADI testnet, and stops on Ethereum`, async () => {
    assert.ok(await connect(page, 99999) > 0, "it should connect here");
    assert.equal(await connect(page, 1), 0, "it's ready to send a transaction on Ethereum");
  });
  test(`${page}: reloads when the wallet changes the chain, and has no broken characters`, () => {
    assert.match(html(page), /\.on(\?\.)?\(["']chainChanged["']/);
    assert.doesNotMatch(html(page), /\uFFFD/);
  });
}
