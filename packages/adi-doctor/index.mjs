import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";

const SKIP = new Set(["node_modules", ".git", "dist", "build", "out", "artifacts", "cache", "coverage", "broadcast", "typechain-types", ".next", ".vercel", ".turbo"]);
const CODE = /\.(m|c)?(j|t)sx?$|\.(json|toml|ya?ml|sh|ps1|py|go|rs|html|vue|svelte|sol)$/i;
const LOCK = /(^|[-.])lock(file)?([.-]|$)|package-lock|\.min\.js$/i;
// Values ADI has replaced. tools/check-retired.mjs proves every one of them again each day.
const RETIRED = JSON.parse(readFileSync(new URL("retired.json", import.meta.url), "utf8")).retired.map((r) => ({ ...r, find: new RegExp(`(?<![\\w.-])${r.value.replaceAll(".", "\\.")}(?![\\w-]|\\.\\w)`, "i") }));
const IDS = { "https://rpc.adifoundation.ai": 36900, "https://rpc.ab.testnet.adifoundation.ai": 99999 };
// Printed in every Hardhat and Anvil window on earth, so not a secret.
const PUBLIC_KEYS = ["ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80", "59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d", "5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a"];
const KEY_NAME = "(?:private[-_ ]?key|secret[-_ ]?key|deployer[-_ ]?key|relayer[-_ ]?key|agent[-_ ]?key|owner[-_ ]?key|wallet[-_ ]?key|\\bPK)";
const KEY = new RegExp(`${KEY_NAME}["'\`]?\\s*(?:[:=]\\s*|\\s)["'\`]?(?:0x)?([0-9a-f]{64})(?![0-9a-f])`, "i");

export const RULES = {
  "key-in-code": ["fix", "There's a private key in this file.", "Move your money to a new wallet first, then put the new key in .env. Deleting the line isn't enough if it was ever pushed."],
  "env-in-git": ["fix", "This file has a secret in it and git already tracks it.", "Move your money to a new wallet, then run: git rm --cached <the file>. Adding it to .gitignore now doesn't remove it."],
  "env-not-ignored": ["fix", "This file has a secret in it and git doesn't ignore it.", "Add .env to .gitignore before your next commit."],
  "retired": ["fix", "ADI doesn't use this any more.", "Take it out."], // retired.json has the real words
  "wrong-chain-id": ["fix", "This chain ID doesn't belong to that RPC.", "Mainnet is 36900 (0x9024), testnet is 99999 (0x1869F)."],
  "no-paymaster": ["fix", "ADI doesn't run zkSync paymasters.", "Let your server pay with a signed payment instead: https://github.com/A1VARA5/adi-dev-tools/tree/main/examples/pay-without-adi"],
  "too-many-blocks": ["look", "This asks for logs from the first block.", "ADI's node refuses more than 10,000 blocks at once. Ask in pieces."],
  "fixed-gas": ["look", "This gas limit is written by hand.", "On ADI the gas also pays for the data, so the number from Ethereum can be too low. ADI's own bridge got caught by that. Leave it out and let the wallet estimate."],
  "not-final": ["look", "This waits for a transaction, but nothing here checks if it's final.", "Fine for showing \"sent\". Before you ship or release money, use isFinal() from @adi-devtools/sdk."],
};

function* walk(dir) {
  const entries = readdirSync(dir, { withFileTypes: true }), foundry = entries.some((e) => e.name === "foundry.toml");
  for (const e of entries) {
    if (e.isDirectory()) { if (!SKIP.has(e.name) && !(foundry && e.name === "lib")) yield* walk(join(dir, e.name)); }
    else if (e.isFile()) yield join(dir, e.name);
  }
}
const git = (cwd, ...args) => { try { execFileSync("git", args, { cwd, stdio: "ignore" }); return true; } catch { return false; } };
/** Without git, only the simple lines of .gitignore count. */
function ignoredByHand(root, name) {
  const f = join(root, ".gitignore");
  return existsSync(f) && readFileSync(f, "utf8").split(/\r?\n/).some((l) => [name, `/${name}`, ".env*", "*.env", ".env.*"].includes(l.trim()) && (l.trim() !== ".env.*" || name !== ".env"));
}
const hasSecret = (text) => text.split(/\r?\n/).some((l) => {
  const m = /^\s*(?:export\s+)?([A-Z0-9_]*(?:KEY|SECRET|TOKEN|MNEMONIC|PASSWORD|SEED)[A-Z0-9_]*)\s*=\s*["']?([^"'\s#]{12,})/i.exec(l);
  return m && !/ADDRESS|PUBLIC/i.test(m[1]) && !/^(0x[0-9a-f]{40}|https?:.*|your[-_ ].*|<.*>)$/i.test(m[2]) && !PUBLIC_KEYS.includes(m[2].replace(/^0x/, "").toLowerCase());
});
/** Blanks out comments, keeps the line numbers. Links like https:// stay. */
const noComments = (line) => line.replace(/(^|\s)(\/\/|#(?!\w)).*$/, "$1").replace(/^\s*(\*|\/\*).*$/, "");

export function examine(root) {
  if (!statSync(root).isDirectory()) throw new Error("That's not a folder.");
  const found = [], sources = [];
  const add = (rule, file, line, problem = RULES[rule][1], fix = RULES[rule][2]) => found.push({ rule, level: RULES[rule][0], file: relative(root, file).split(sep).join("/"), ...(line && { line }), problem, fix });
  const checkRetired = (file, lines) => lines.forEach((l, i) => {
    if (/adi-doctor-ignore/.test(l)) return;
    for (const r of RETIRED) if (r.find.test(l)) add("retired", file, i + 1, `${r.value}: ${r.why}`, `${r.now ? `Use ${r.now}` : "Take it out, there's no new one."}${r.source ? `. Changed here: ${r.source}` : ""}`);
  });
  const inGit = git(root, "rev-parse", "--is-inside-work-tree");
  let files = 0, envText = "";

  for (const f of walk(root)) {
    const name = basename(f);
    if (/^\.env(\.|$)/.test(name)) {
      files++;
      const text = readFileSync(f, "utf8");
      envText += text;
      checkRetired(f, text.split(/\r?\n/));
      if (/example|sample|template/i.test(name) || !hasSecret(text)) continue;
      if (inGit && git(root, "ls-files", "--error-unmatch", "--", f)) add("env-in-git", f);
      else if (inGit ? !git(root, "check-ignore", "-q", "--", f) : !ignoredByHand(root, name)) add("env-not-ignored", f);
      continue;
    }
    if (!CODE.test(name) || LOCK.test(name) || statSync(f).size > 500_000) continue;
    files++;
    sources.push([f, readFileSync(f, "utf8").split(/\r?\n/)]);
  }

  const all = sources.map(([, l]) => l.join("\n")).join("\n");
  const usesAdi = /adifoundation\.ai|@adi-devtools|hardhat-adi-network|\b36900\b|0x9024\b/i.test(all + envText);
  const checksFinal = /isFinal\b|getTransactionFinality|zks_getTransactionFinality|zks_getFinalityStatus|getFinalityStatus/.test(all);
  let waited = false;
  for (const [f, raw] of sources) {
    const lines = raw.map((l) => (/adi-doctor-ignore/.test(l) ? "" : l));
    lines.forEach((l, i) => { const k = KEY.exec(l); if (k && !PUBLIC_KEYS.includes(k[1].toLowerCase())) add("key-in-code", f, i + 1); });
    const code = lines.map(noComments);
    checkRetired(f, code);
    if (!usesAdi) continue;
    code.forEach((l, i) => {
      const n = i + 1;
      const id = /chain_?id["']?\s*[:=]\s*["']?(0x[0-9a-f]+|\d+)/i.exec(l);
      if (id) {
        // The RPC that belongs to it is the closest one, up to 4 lines away.
        const near = code.flatMap((t, k) => (Math.abs(k - i) <= 4 ? [...t.matchAll(/https:\/\/rpc\.(?:ab\.testnet\.)?adifoundation\.ai/gi)].map((m) => [Math.abs(k - i), m[0].toLowerCase()]) : [])).sort((a, b) => a[0] - b[0]);
        const close = new Set(near.filter((x) => x[0] === near[0][0]).map((x) => IDS[x[1]]));
        if (near.length && !close.has(Number(id[1]))) add("wrong-chain-id", f, n);
      }
      if (/paymasterParams|customData\s*:\s*\{[^}]*paymaster/i.test(l)) add("no-paymaster", f, n);
      if (/fromBlock["']?\s*:\s*["']?(0x0|0n?|earliest)\b/i.test(l)) add("too-many-blocks", f, n);
      if (/\bgas(Limit)?["']?\s*:\s*["']?[\d_]{4,}n?\b/.test(l) && !/hardhat\.config|foundry\.toml/.test(f)) add("fixed-gas", f, n);
      if (!checksFinal && !waited && /\.wait\(|waitForTransactionReceipt/.test(l)) { waited = true; add("not-final", f, n); }
    });
  }
  return { files, usesAdi, found: found.sort((a, b) => a.level.localeCompare(b.level)) };
}
