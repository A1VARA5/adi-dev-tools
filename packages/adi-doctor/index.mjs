import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";

const SKIP = new Set(["node_modules", ".git", "dist", "build", "out", "artifacts", "cache", "coverage", "broadcast", "typechain-types", ".next", ".vercel", ".turbo"]);
const CODE = /\.(m|c)?(j|t)sx?$|\.(json|toml|ya?ml|sh|ps1|py|go|rs|html|vue|svelte|sol)$/i;
const LOCK = /(^|[-.])lock(file)?([.-]|$)|package-lock|\.min\.js$/i;
// Values ADI has replaced. tools/check-retired.mjs proves every one of them again each day.
const RETIRED = JSON.parse(readFileSync(new URL("retired.json", import.meta.url), "utf8")).retired.map((r) => ({ ...r, find: new RegExp(`(?<!\\w|\\.|(?<!:)-)${r.value.replaceAll(".", "\\.")}(?![\\w-]|\\.\\w)`, "i") }));
const IDS = { "https://rpc.adifoundation.ai": 36900, "https://rpc.ab.testnet.adifoundation.ai": 99999 };
// Printed in every Hardhat and Anvil window on earth, so not a secret.
const PUBLIC_PHRASE = "test test test test test test test test test test test junk";
const PUBLIC_KEYS = [
  "ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  "7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  "47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a",
  "8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba",
  "92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e",
  "4bbbf85ce3377467afe5d46f804f221813b2bb87f24d81f60f1fcdbf7cbf4356",
  "dbda1821b80551c9d65939329250298aa3472ba22feea921c0cf5d620ea67b97",
  "2a871d0798f97d79848a013d4936a73bf4cc922c825d33c1cf7073dff6d409c6",
  "f214f2b2cd398c806f84e317254e0f0b801d0643303237d97a22a48e01628897",
  "701b615bbdfb9de65240bc28bd21bbc0d996645a3dd57e7b12bc2bdf6f192c82",
  "a267530f49f8280200edf313ee7af6b827f2a8bce2897751d06a843f644967b1",
  "47c99abed3324a2707c28affff1267e45918ec8c3f20b8aa892e8b065d2942dd",
  "c526ee95bf44d8fc405a158bb884d9d1238d99f0612e9f33d006bb0789009aaa",
  "8166f546bab6da521a8369cab06c5d2b9e46670292d85c875ee9ec20e84ffb61",
  "ea6c44ac03bff858b476bba40716402b03e41b8e97e276d1baec7c37d42484a0",
  "689af8efa8c651a91ad287602527f3af2fe9f6501a7ac4b061667b5a93e037fd",
  "de9be858da4a475276426320d5e9262ecfc3ba460bfac56360bfa6c4c28b4ee0",
  "df57089febbacf7ba0bc227dafbffa9fc08a93fdc68e1e42411a14efcf23656e",
];
const KEY_NAME = "(?:(?:private|secret|deployer|relayer|agent|owner|wallet)[-_ ]?key|(?:\\b|_)PK(?=\\b|_|\\d))(?!\\w*hash)\\w*";
const LONG_HEX = /(?<![0-9a-z])(?:0x)?([0-9a-f]{64})(?![0-9a-z])/gi;
// A transaction hash looks exactly like a key, so what stands in front of it decides.
const BEFORE_KEY = [
  // privateKey = "0x..", --private-key 0x.., KEY: string = env ?? "0x..", a ? b : "0x..", | Private key | `0x..` |
  new RegExp(`${KEY_NAME}["'\`*]*\\s*(?::\\s*\\w+\\s*(?==))?(?:(?:\\|\\||\\?\\?)?[:=|]\\**\\s*|\\s)(?:[^;,"'\`\\n]*(?:\\?\\?|\\|\\||\\?[^;,"'\`\\n:]*:)\\s*)?(?:uint256\\()?["'\`]?$`, "i"),
  new RegExp(`envOr\\(\\s*["']${KEY_NAME}["']\\s*,\\s*(?:uint256\\()?$`, "i"),
  /\b(?:accounts|private_?keys)["']?\s*[:=]\s*\[[^\]{]*$/i,
  /(?:\bWallet|\bSigningKey|privateKeyTo(?:Account|Address)|startBroadcast|rememberKey|from_key|\bvm\.addr)\(\s*(?:uint256\()?["'`]?$/,
];
/** 000..., 1111..., 0123456789abcdef0123... are made up. */
const isKey = (hex) => !PUBLIC_KEYS.includes(hex.toLowerCase()) && !/^(.{1,16})\1+$/.test(hex);
const WORD = new Map(readFileSync(new URL("words.txt", import.meta.url), "utf8").trim().split(/\r?\n/).map((w, i) => [w, i]));
const WORDS = "([a-z]{3,8}(?: [a-z]{3,8}){11,23})(?![a-z ])";
const PHRASE = new RegExp(`(?:mnemonic|phrase|\\bseed)\\w*["'\`*]*\\s*(?::\\s*\\w+\\s*(?==))?[:=(|]\\**\\s*["'\`]?${WORDS}`, "gi");
const ENV_PHRASE = new RegExp(`^\\s*(?:export\\s+)?\\w*(?:MNEMONIC|SEED|PHRASE)\\w*\\s*=\\s*["']?${WORDS}`, "i");
/** The last bits of a real seed phrase are a checksum, so a normal sentence doesn't pass. */
function isPhrase(text) {
  const words = text.toLowerCase().split(" "), at = words.map((w) => WORD.get(w));
  if (words.length % 3 || at.includes(undefined) || new Set(words).size < 4 || words.join(" ") === PUBLIC_PHRASE) return false;
  const bits = at.map((n) => n.toString(2).padStart(11, "0")).join(""), check = words.length / 3, data = bits.slice(0, -check);
  const bytes = Buffer.from(data.match(/.{8}/g).map((b) => parseInt(b, 2)));
  return createHash("sha256").update(bytes).digest()[0].toString(2).padStart(8, "0").startsWith(bits.slice(-check));
}

/** The line numbers where somebody pasted a private key or a seed phrase. */
function keyLines(text) {
  const at = new Set(), line = (i) => at.add(text.slice(0, i).split("\n").length);
  for (const m of text.matchAll(LONG_HEX)) {
    const before = text.slice(Math.max(0, m.index - 400), m.index);
    if (isKey(m[1]) && BEFORE_KEY.some((b) => b.test(before))) line(m.index);
  }
  for (const m of text.matchAll(PHRASE)) if (isPhrase(m[1])) line(m.index);
  return [...at].sort((a, b) => a - b);
}

export const RULES = {
  "key-in-code": ["fix", "There's a private key or a seed phrase in this file.", "Move your money to a new wallet first, then put the new key in .env. Deleting the line isn't enough if it was ever pushed."],
  "env-in-git": ["fix", "This file has a secret in it and git already tracks it.", "Move your money to a new wallet, then run: git rm --cached <the file>. Adding it to .gitignore now doesn't remove it."],
  "env-not-ignored": ["fix", "This file has a secret in it and git doesn't ignore it.", "Add .env to .gitignore before your next commit."],
  "retired": ["fix", "ADI doesn't use this any more.", "Take it out."], // retired.json has the real words
  "wrong-chain-id": ["fix", "This chain ID doesn't belong to that RPC.", "Mainnet is 36900 (0x9024), testnet is 99999 (0x1869F)."],
  "no-paymaster": ["fix", "ADI doesn't run zkSync paymasters.", "Let your server pay with a signed payment instead: https://github.com/A1VARA5/adi-dev-tools/tree/main/examples/pay-without-adi"],
  "not-random": ["fix", "This isn't random on ADI. block.prevrandao is always 1, so anybody can work out the winner before it happens.", "Let everybody commit to a secret first and show it later, or use a random number service that works on ADI."],
  "bridge-gas": ["fix", "This is too little gas for a deposit over ADI's bridge.", "Since December 2026 a plain one needs about 381,600 and with 300,000 it fails. Use 1,000,000, and send at least 10 percent more than the fee, because a deposit that's a tiny bit short fails too."],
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
const isSecret = (l) => {
  const words = ENV_PHRASE.exec(l);
  if (words && isPhrase(words[1])) return true;
  const m = /^\s*(?:export\s+)?([A-Z0-9_]*(?:KEY|SECRET|TOKEN|MNEMONIC|PASSWORD|SEED|(?:\b|_)PK(?=_|\d|\s*=))[A-Z0-9_]*)\s*=\s*["']?([^"'\s#]{12,})/i.exec(l);
  return m && !/ADDRESS|PUBLIC/i.test(m[1]) && !/^(0x[0-9a-f]{40}|https?:.*|your[-_ ].*|<.*>)$/i.test(m[2]) && isKey(m[2].replace(/^0x/, ""));
};
/** In .env.example everybody writes made up values, so only a real key or phrase counts there. */
const isRealKey = (l) => isSecret(l) && (ENV_PHRASE.test(l) || /=\s*["']?(?:0x)?[0-9a-f]{64}\b/i.test(l));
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
      const lines = text.split(/\r?\n/);
      checkRetired(f, lines);
      if (/example|sample|template/i.test(name)) { lines.forEach((l, i) => { if (isRealKey(l)) add("key-in-code", f, i + 1); }); continue; }
      if (!lines.some(isSecret)) continue;
      if (inGit && git(root, "ls-files", "--error-unmatch", "--", f)) add("env-in-git", f);
      else if (inGit ? !git(root, "check-ignore", "-q", "--", f) : !ignoredByHand(root, name)) add("env-not-ignored", f);
      continue;
    }
    if (!(CODE.test(name) || /\.mdx?$/i.test(name)) || LOCK.test(name) || statSync(f).size > 500_000) continue;
    files++;
    sources.push([f, readFileSync(f, "utf8").split(/\r?\n/)]);
  }

  const isCode = ([f]) => CODE.test(f);
  const all = sources.filter(isCode).map(([, l]) => l.join("\n")).join("\n");
  const usesAdi = /adifoundation\.ai|@adi-devtools|hardhat-adi-network|\b36900\b|0x9024\b/i.test(all + envText);
  const checksFinal = /isFinal\b|getTransactionFinality|zks_getTransactionFinality|zks_getFinalityStatus|getFinalityStatus/.test(all);
  let waited = false;
  for (const [f, raw] of sources) {
    const lines = raw.map((l) => (/adi-doctor-ignore/.test(l) ? "" : l));
    for (const n of keyLines(lines.join("\n"))) add("key-in-code", f, n);
    if (!isCode([f])) continue; // a README can talk about old things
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
      if (/\.sol$/i.test(f) && /\bblock\.(prevrandao|difficulty)\b/.test(l)) add("not-random", f, n);
      const deposit = /l2_?Gas_?Limit["']?\s*(?::\s*\w+\s*(?==))?[:=]\s*["']?(?:BigInt\()?["']?(0x[\da-f]+|[\d_]+(?:e\d+)?)n?["')]*\s*(?:[,;}]|$)/i.exec(l);
      if (deposit && Number(deposit[1].replaceAll("_", "")) < 400_000) add("bridge-gas", f, n);
      if (/fromBlock["']?\s*:\s*["']?(0x0|0n?|earliest)\b/i.test(l)) add("too-many-blocks", f, n);
      if (/\bgas(Limit)?["']?\s*:\s*["']?[\d_]{4,}n?\b/.test(l) && !/hardhat\.config|foundry\.toml/.test(f)) add("fixed-gas", f, n);
      if (!checksFinal && !waited && /\.wait\(|waitForTransactionReceipt/.test(l)) { waited = true; add("not-final", f, n); }
    });
  }
  return { files, usesAdi, found: found.sort((a, b) => a.level.localeCompare(b.level)) };
}
