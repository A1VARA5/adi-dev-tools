// Put an AI agent on ADI's ERC-8004 registry.
//
//   node agent.mjs check agent.json            is my file right?
//   node agent.mjs register agent.json         try it for real, without sending anything
//   node agent.mjs page agent.json             register with MetaMask, no key in a file
//   node agent.mjs register agent.json --send  send it with AGENT_KEY (costs real ADI, mainnet only)
//   node agent.mjs who 0                       show an agent
//   node agent.mjs count                       how many agents ADI has
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { Contract, Wallet, formatEther } from "ethers";
import { ADI_MAINNET, ERC8004_IDENTITY_ABI, ERC8004_REGISTRIES, getADIProvider } from "@adi-devtools/sdk";

const TYPE = "https://eips.ethereum.org/EIPS/eip-8004#registration-v1";
const NOBODY = "0x000000000000000000000000000000000000dEaD";
const FIRST_BLOCK = 8_225; // where the registry starts on ADI
export const registry = (runner) => new Contract(ERC8004_REGISTRIES.identity, ERC8004_IDENTITY_ABI, runner);

const isUrl = (s, ...kinds) => { try { return kinds.includes(new URL(s).protocol); } catch { return false; } };

/** Everything wrong with an agent file. `errors` have to be fixed, `notes` are worth a look. */
export function check(f) {
  const errors = [], notes = [];
  if (!f || typeof f !== "object" || Array.isArray(f)) return { errors: ["The file has to be one JSON object."], notes };
  const text = (k) => typeof f[k] === "string" && f[k].trim() !== "";
  if (f.type !== TYPE) errors.push(`"type" has to be exactly ${TYPE}`);
  for (const k of ["name", "description"]) if (!text(k)) errors.push(`"${k}" is missing.`);
  if (!text("image")) errors.push(`"image" is missing.`);
  else if (!isUrl(f.image, "https:", "ipfs:", "ar:", "data:")) errors.push(`"image" has to be a full https or ipfs link.`);
  const list = f.services;
  if (list !== undefined && !Array.isArray(list)) errors.push(`"services" has to be a list.`);
  else if (!list?.length) notes.push("No services, so nobody can find out how to talk to your agent.");
  else list.forEach((s, i) => {
    if (!s?.name || !s?.endpoint) errors.push(`Service ${i + 1} needs a name and an endpoint.`);
    else if (isUrl(s.endpoint, "http:")) errors.push(`${s.name}: use https, anyone on the way can change http.`);
    if (/\/\/(localhost|127\.|10\.|192\.168\.)/.test(s?.endpoint ?? "")) errors.push(`${s.name}: that address only works on your own computer.`);
  });
  if (/example\.(com|org)|Change my name/.test(JSON.stringify(f))) errors.push("There's still example text in it.");
  if (f.supportedTrust !== undefined && !Array.isArray(f.supportedTrust)) errors.push(`"supportedTrust" has to be a list.`);
  if (/0x[0-9a-f]{64}|sk-[a-z0-9_-]{16,}|"[^"]*(private_?key|secret|password|api_?key)[^"]*":/i.test(JSON.stringify(f))) errors.push("That looks like a key or a password. This goes on a public chain forever, take it out.");
  const size = Buffer.byteLength(JSON.stringify(f));
  if (size > 8_000) notes.push(`${size} bytes is a lot to keep on chain. Host the file and use --url instead.`);
  return { errors, notes };
}

export const toUri = (f) => `data:application/json;base64,${Buffer.from(JSON.stringify(f)).toString("base64")}`;

/** Read an agent back. Whatever it says about itself was written by a stranger, so treat it like that. */
export async function who(provider, id) {
  const c = registry(provider);
  let owner;
  try { owner = await c.ownerOf(id); } catch (e) { if (e.revert?.name === "ERC721NonexistentToken") return null; throw e; }
  const [uri, wallet] = await Promise.all([c.tokenURI(id), c.getAgentWallet(id)]);
  let file = null, problem = null;
  try {
    if (uri.startsWith("data:application/json;base64,")) file = JSON.parse(Buffer.from(uri.split(",")[1], "base64").toString("utf8"));
    else problem = "The file is hosted somewhere else, this tool doesn't open strangers' links.";
  } catch { problem = "The file isn't readable JSON."; }
  return { id: String(id), owner, wallet, uri, file, problem };
}

export async function count(provider, from = FIRST_BLOCK) {
  const c = registry(provider), head = await provider.getBlockNumber(), starts = [];
  for (let b = from; b <= head; b += 10_000) starts.push(b);
  let total = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (starts.length) { const b = starts.shift(); total += (await c.queryFilter("Registered", b, Math.min(b + 9_999, head))).length; }
  }));
  return total;
}

/** Runs the registration on the real chain without sending it. */
export async function rehearse(provider, uri, from = NOBODY) {
  const c = registry(provider);
  const register = c["register(string)"];
  const id = await register.staticCall(uri, { from });
  // Ask with no gas price, so an empty wallet can still find out what it would cost.
  const [gas, fees] = await Promise.all([register.estimateGas(uri, { from }), provider.getFeeData()]);
  return { id, gas, cost: gas * (fees.gasPrice ?? fees.maxFeePerGas) };
}

export async function register(wallet, uri) {
  const c = registry(wallet);
  return registered(await (await c["register(string)"](uri)).wait(), wallet.address);
}

/** Which agent came out of this transaction? */
export function registered(receipt, owner) {
  const c = registry();
  const mine = receipt.logs.filter((l) => l.address.toLowerCase() === ERC8004_REGISTRIES.identity.toLowerCase()).map((l) => c.interface.parseLog(l)).find((l) => l?.name === "Registered" && l.args.owner.toLowerCase() === owner.toLowerCase());
  if (!mine) throw new Error(`Sent, but no agent came out of it. Look at ${ADI_MAINNET.explorerUrl}/tx/${receipt.hash}`);
  return { id: mine.args.agentId, tx: receipt.hash };
}

// Strangers write these, and terminals obey control characters.
const safe = (s) => String(s ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").slice(0, 300);

async function main() {
  const { values: o, positionals: [what, arg] } = parseArgs({ allowPositionals: true, options: { send: { type: "boolean" }, url: { type: "string" } } });
  const provider = getADIProvider("mainnet");
  if (what === "count") return console.log(`${await count(provider)} agents registered on ADI.`);
  if (what === "who" && /^\d+$/.test(arg ?? "")) {
    const a = await who(provider, arg);
    if (!a) return console.log(`There's no agent ${arg} yet.`);
    console.log(`Agent ${a.id}, owned by ${a.owner}`);
    if (!a.file) return console.log(`${a.problem}\n${safe(a.uri)}`);
    console.log(`Name: ${safe(a.file.name)}\nSays: ${safe(a.file.description)}`);
    for (const s of Array.isArray(a.file.services) ? a.file.services : []) console.log(`${safe(s?.name)}: ${safe(s?.endpoint)}`);
    return console.log("Anyone can write anything in here. The registry proves who owns it, not that it's true.");
  }
  if (!["check", "register", "page"].includes(what) || !arg) { console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(0, 8).map((l) => l.slice(3)).join("\n")); process.exitCode = 1; return; }

  const file = JSON.parse(readFileSync(arg, "utf8"));
  const { errors, notes } = check(file);
  for (const e of errors) console.log(`FIX   ${e}`);
  for (const n of notes) console.log(`NOTE  ${n}`);
  if (errors.length) { process.exitCode = 1; return; }
  console.log("The file is good.");
  if (what === "check") return;

  if (o.url && !isUrl(o.url, "https:", "ipfs:")) throw new Error("--url has to be a full https or ipfs link");
  const uri = o.url ?? toUri(file);
  if (what === "page") {
    const { servePage } = await import("./page.mjs");
    const { url } = await servePage({ provider, uri, file });
    return console.log(`Open ${url} in the browser that has your wallet. Ctrl+C stops it.`);
  }
  const wallet = process.env.AGENT_KEY ? new Wallet(process.env.AGENT_KEY, provider) : null;
  if (o.send && !wallet) throw new Error("Put AGENT_KEY in .env and run it with: node --env-file=.env agent.mjs register agent.json --send");
  const r = await rehearse(provider, uri, wallet?.address);
  console.log(`It works. Right now it would be agent ${r.id} and cost about ${Number(formatEther(r.cost)).toFixed(4)} ADI.`);
  if (!o.send) return console.log("Nothing was sent. Add --send when you want it for real. Everything in the file becomes public forever.");
  const done = await register(wallet, uri);
  console.log(`You're agent ${done.id} on ADI. ${ADI_MAINNET.explorerUrl}/tx/${done.tx}`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e.shortMessage ?? e.message); process.exitCode = 1; });
