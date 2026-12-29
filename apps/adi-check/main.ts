import { ADI_MAINNET, ADI_TESTNET, type ADINetwork } from "../../packages/sdk/src/chains.js";
import { getFinalityStatus, getTransactionFinality, type Finality, type RpcSender } from "../../packages/sdk/src/finality.js";
import { checkAuthorizations, parseDelegation } from "../../packages/sdk/src/delegation.js";

const NETS = [ADI_MAINNET, ADI_TESTNET];
const $ = (id: string) => document.getElementById(id)!;
const out = $("out");

const rpc = (net: ADINetwork): RpcSender => ({
  async send(method, params) {
    const r = await fetch(net.rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(15000),
    }).catch(() => {
      throw new Error("ADI's node didn't answer. Try again in a minute.");
    });
    if (r.status === 429) throw new Error("ADI's node is busy. Give it a minute and try again.");
    const j = await r.json().catch(() => null);
    if (!j) throw new Error("ADI's node sent something I can't read. Try again in a minute.");
    if (j.error) throw new Error(`The node said: ${String(j.error.message).slice(0, 160)}`);
    return j.result;
  },
});

type Part = string | Node;
function el(tag: string, cls: string, ...parts: Part[]) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...parts);
  return e;
}
const p = (...parts: Part[]) => el("p", "", ...parts);
const addr = (a: string) => el("span", "addr", a);
function link(net: ADINetwork, path: string, text: string) {
  const a = el("a", "", text) as HTMLAnchorElement;
  a.href = `${net.explorerUrl}/${path}`;
  a.rel = "noreferrer";
  return a;
}
const card = (net: ADINetwork | null, tone: string, title: string, ...body: Part[]) =>
  el("article", "", ...(net ? [el("p", "net", net.chainId === 99999 ? "ADI testnet" : "ADI mainnet")] : []), el("h2", tone, title), ...body);

function ago(hex: string) {
  const m = Math.max(0, Math.round((Date.now() / 1000 - Number(hex)) / 60));
  const n = (x: number, w: string) => `${x} ${w}${x === 1 ? "" : "s"} ago`;
  return m < 1 ? "just now" : m < 60 ? n(m, "minute") : m < 2880 ? n(Math.round(m / 60), "hour") : n(Math.round(m / 1440), "day");
}

function steps(stage: Finality["stage"]) {
  const at = ["pending", "committed", "executed"].indexOf(stage);
  const names = [["In a block", "ADI's sequencer took it"], ["Sent to Ethereum", "the data is there, the proof comes after"], ["Proven on Ethereum", "nobody can undo it"]];
  return el("ol", "", ...names.map(([a, b], i) => {
    const li = el("li", i <= at ? "done" : "", el("b", "", a), b);
    if (i > at) li.append(" (not yet)");
    return li;
  }));
}

async function transaction(net: ADINetwork, tx: any) {
  const r = rpc(net);
  const more = p(link(net, `tx/${tx.hash}`, "See it in the explorer"));
  if (!tx.blockNumber) return [card(net, "wait", "It's still waiting.", p("The node knows about it but it isn't in a block yet."), more)];

  const [receipt, fin, block, status] = await Promise.all([
    r.send("eth_getTransactionReceipt", [tx.hash]),
    getTransactionFinality(r, tx.hash),
    r.send("eth_getBlockByNumber", [tx.blockNumber, false]),
    getFinalityStatus(r),
  ]);
  if (!receipt || !fin || !block) throw new Error("The node gave half an answer. Try again in a minute.");
  const cards: Node[] = [];
  const when = ago(block.timestamp);
  const failed = receipt.status !== "0x1";
  const what = failed ? "It failed" : "It went through";
  if (fin.stage === "executed") {
    cards.push(card(net, failed ? "bad" : "ok", failed ? "It failed, and that's final." : "It's final.", p(`${what} ${when}. The proof is verified on Ethereum.`), steps(fin.stage), more));
  } else {
    const behind = Number(tx.blockNumber) - status.lastExecutedBlock;
    cards.push(card(net, failed ? "bad" : "wait", failed ? "It failed, and it's not final yet either." : "It's in, but it's not final.",
      p(`${what} ${when}. ${behind > 0 ? `Ethereum still has to prove ${behind.toLocaleString("en")} blocks up to this one. ` : ""}Don't release money because of it yet.`),
      steps(fin.stage), more));
  }

  if (tx.authorizationList?.length) {
    for (const a of await checkAuthorizations(r, tx.hash)) {
      const clearing = /^0x0+$/.test(a.delegate);
      if (a.applied) {
        cards.push(card(net, "ok", clearing ? "The wallet is back to normal." : "The wallet upgrade worked.",
          p("Wallet ", addr(a.authority!)), clearing ? p("It had no contract attached at the end of that block.") : p("By the end of that block it was running the code of ", addr(a.delegate))));
      } else {
        cards.push(card(net, "bad", clearing ? "The wallet was not cleared." : "The wallet upgrade was skipped.",
          p(a.authority ? "Wallet " : "", a.authority ? addr(a.authority) : "I can't tell whose wallet it was."),
          p(a.reason ? `Why: ${a.reason}.` : "At the end of that block the wallet didn't have it, and I can't tell why."),
          p(failed ? "" : "The transaction still says success, which is the annoying part.")));
      }
    }
  }
  return cards;
}

async function wallet(net: ADINetwork, address: string) {
  const code: string = await rpc(net).send("eth_getCode", [address, "latest"]);
  const more = p(link(net, `address/${address}`, "See it in the explorer"));
  const to = parseDelegation(code);
  if (to) {
    const there: string = await rpc(net).send("eth_getCode", [to, "latest"]);
    return card(net, "wait", "This wallet runs somebody's contract.",
      p("Whenever it gets called, this code runs: ", addr(to)),
      there === "0x" ? p("There's no code at that address, so right now it does nothing.") : p(link(net, `address/${to}`, "Look at that contract"), " before you trust it. If it's your wallet and you didn't set this up, move your money to a new wallet."),
      p("It stays like this until the wallet clears it."), more);
  }
  if (code !== "0x") return card(net, "", "This is a contract, not a wallet.", p("It has its own code, so there's nothing to delegate."), more);
  return card(net, "ok", "Nobody else's code runs here.", p("A normal wallet, or one that's never been used on this network."), more);
}

async function check(q: string): Promise<Node[]> {
  if (/^0x[0-9a-f]{40}$/i.test(q)) {
    const done = await Promise.allSettled(NETS.map((n) => wallet(n, q)));
    return done.map((d, i) => (d.status === "fulfilled" ? d.value : card(NETS[i], "bad", "I couldn't check this one.", p(d.reason.message))));
  }
  if (!/^0x[0-9a-f]{64}$/i.test(q)) return [card(null, "bad", "That's not a hash or an address.", p("A transaction hash is 0x and 64 characters. A wallet address is 0x and 40. You've got ", String(q.length), "."))];
  const found = await Promise.allSettled(NETS.map((n) => rpc(n).send("eth_getTransactionByHash", [q])));
  for (const [i, f] of found.entries()) if (f.status === "fulfilled" && f.value) return transaction(NETS[i], f.value);
  const down = found.flatMap((f, i) => (f.status === "rejected" ? [NETS[i].chainId === 99999 ? "testnet" : "mainnet"] : []));
  if (down.length) return [card(null, "bad", "I couldn't check everywhere.", p(`ADI ${down.join(" and ")} didn't answer, so I can't say it doesn't exist. Try again in a minute.`))];
  return [card(null, "bad", "ADI has never seen it.", p("Not on mainnet, not on testnet. Check you copied all of it, or that it wasn't sent on another chain."))];
}

let run = 0;
async function go() {
  const mine = ++run;
  const q = ($("q") as HTMLInputElement).value.trim();
  if (!q) return void $("q").focus();
  const b = $("go") as HTMLButtonElement;
  b.disabled = true;
  out.replaceChildren(p("Asking both networks..."));
  let cards: Node[];
  try {
    cards = await check(q);
  } catch (e) {
    cards = [card(null, "bad", "I couldn't check it.", p((e as Error).message))];
  }
  if (mine !== run) return;
  out.replaceChildren(...cards);
  b.disabled = false;
  history.replaceState(null, "", "#" + encodeURIComponent(q));
}

$("f").addEventListener("submit", (e) => { e.preventDefault(); void go(); });
document.querySelectorAll<HTMLButtonElement>("[data-q]").forEach((b) => b.addEventListener("click", () => { ($("q") as HTMLInputElement).value = b.dataset.q!; void go(); }));
const open = decodeURIComponent(location.hash.slice(1));
if (/^0x[0-9a-f]+$/i.test(open)) { ($("q") as HTMLInputElement).value = open; void go(); }
