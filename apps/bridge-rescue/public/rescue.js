import { rescue } from "./claim.js";
const API = "https://ship-or-wait.vercel.app/forgotten";
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const link = (href, text) => el("a", { href, rel: "noreferrer", textContent: text });
const short = (a) => `${a.slice(0, 6)}...${a.slice(-4)}`;
const nice = (s) => { const [a, b = ""] = s.split("."), cut = b.slice(0, 4).replace(/0+$/, ""); return a === "0" && !cut ? "under 0.0001" : a + (cut ? `.${cut}` : ""); };
const people = (n) => (n === 1 ? "1 withdrawal" : `${n} withdrawals`);
const day = (d, month = "long") => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month });
const paid = new Set(); // the shared list can be 30 seconds old, so remember what just went out
let list, busy = false, doneHere = 0;

async function load() {
  const r = await fetch(API);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const got = await r.json();
  got.items = got.items.filter((i) => !paid.has(i.data));
  if (list && got.claimedSince >= list.claimedSince + doneHere) doneHere = 0; // the server knows about ours now
  return (list = got).items;
}

function fee(items) {
  const eth = items.reduce((n, i) => n + i.gas, 0) * Number(list.gasPrice) / 1e18;
  return eth < 0.0001 ? "under 0.0001 ETH" : `about ${Number(eth.toPrecision(2))} ETH`;
}

function draw() {
  const { items } = list, sum = items.reduce((n, i) => n + Number(i.amount), 0);
  $("sum").textContent = items.length ? `${sum.toFixed(2)} ADI` : "Nobody's waiting.";
  $("about").textContent = items.length ? `is waiting in ${people(items.length)} nobody claimed.` : "Every withdrawal I can check has been claimed.";
  const done = list.claimedSince + doneHere;
  $("since").textContent = `On ${day(list.since)} there were ${list.waitingThen}. ${done ? `${done >= list.waitingThen ? "All" : done} of them got their ADI since then.` : "None of them has been claimed since then."}`;
  $("all").hidden = items.length < 2;
  $("all").textContent = `Send all ${items.length}`;
  $("fee").textContent = items.length ? `The Ethereum fee is ${fee(items)} right now${items.length > 1 ? ", for all of them in one go" : ""}. Your wallet shows the exact number.` : "";
  $("rows").replaceChildren(...items.map((i) => {
    const b = el("button", { type: "button", className: "one", textContent: "Send" });
    b.setAttribute("aria-label", `Send ${nice(i.amount)} ADI to ${short(i.to)}`);
    b.addEventListener("click", () => send([i]));
    return el("tr", {}, el("td", { className: "n", textContent: nice(i.amount) }), el("td", {}, link(`https://etherscan.io/address/${i.to}`, short(i.to))), el("td", {}, link(`https://explorer.adifoundation.ai/tx/${i.tx}`, day(i.left, "short"))), el("td", {}, b));
  }));
  $("list").hidden = !items.length;
  lock();
}
const lock = () => { for (const b of document.querySelectorAll("button")) b.disabled = busy; };

function say(text, { hash, cls = "" } = {}) {
  $("out").className = cls;
  $("out").replaceChildren(el("p", { textContent: text }), ...(hash ? [el("p", {}, link(`https://etherscan.io/tx/${hash}`, "See it on Etherscan"))] : []));
}

async function send(items) {
  if (busy) return;
  busy = true; lock();
  $("out").scrollIntoView({ block: "nearest" });
  const r = await rescue(items, { wallet: window.ethereum, reload: load, tell: (t, hash) => say(t, { hash }) }).catch(() => ({ ok: false, say: "Something broke on my side. Look in your wallet before you try again.", sent: [] }));
  busy = false;
  if (r.ok) {
    for (const i of r.sent) paid.add(i.data);
    list.items = list.items.filter((i) => !paid.has(i.data)); doneHere += r.sent.length;
    const sum = r.sent.reduce((n, i) => n + Number(i.amount), 0);
    say(`Done. ${sum < 0.0001 ? "Under 0.0001" : Number(sum.toFixed(4))} ADI went to ${r.sent.length === 1 ? short(r.sent[0].to) : `the ${r.sent.length} wallets it belongs to`}.`, { hash: r.hash, cls: "good" });
  } else say(r.say, { hash: r.hash, cls: "bad" });
  draw();
}

$("all").addEventListener("click", () => send(list.items));
load().then(draw).catch(() => { $("sum").textContent = "I couldn't check."; $("about").textContent = "ADI or Ethereum didn't answer me. Reload in a minute."; });
