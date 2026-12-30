const API = "https://ship-or-wait.vercel.app/bridge", SHOW = 8;
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const nice = (s) => { const [a, b = ""] = s.split("."), cut = b.slice(0, 2).replace(/0+$/, ""); return a === "0" && !cut ? "under 0.01" : a + (cut ? `.${cut}` : ""); };
const ownWallet = (d) => d.list.filter((i) => i.result === "failed").every((i) => i.amount !== null); // a failed token stays on Ethereum

const SAY = {
  failing: (d) => (ownWallet(d)
    ? ["Only to your own wallet.", "It'll say failed, but your ADI gets there. Don't use it to pay somebody else right now, it ends up in your wallet and they get nothing. And if you use a smart contract wallet like Safe, wait until this says yes."]
    : ["No.", d.inARow === 1 ? "The last deposit failed." : `The last ${d.inARow} deposits failed.`]),
  stuck: () => ["No.", "Somebody sent ADI over more than 30 minutes ago and it's still not there. I'd wait."],
  mixed: () => ["Sometimes.", "The last one got there fine, but some before it failed and I can't tell yet if that's fixed."],
  working: (d) => ["Yes.", d.inARow === 1 ? "The last one got there fine." : `The last ${d.inARow} got there fine.`],
  quiet: (d, days) => ["No idea.", `Nobody has used it in the last ${days} days.`],
};
const RESULT = {
  worked: () => ["Got there", "good"], waiting: () => ["On its way", ""], stuck: () => ["Didn't show up", "bad"],
  failed: (d) => (d.amount === null ? ["Failed", "bad"] : d.otherWallet ? ["Went to the sender, not to who it was for", "bad"] : ["Said failed, got there anyway", ""]),
};

function draw({ deposits: d, withdrawals: w, days }) {
  const [answer, why] = SAY[d.state](d, days);
  $("answer").textContent = answer;
  $("why").textContent = why;
  $("back").textContent = w.state === "late"
    ? `Slow right now. ADI hasn't proven anything to Ethereum for ${Math.floor(w.minutes / 60)} hours, and you can't claim until it does.`
    : "That works. Give it about 75 minutes, then come back and claim it. It won't arrive by itself.";
  $("deposits").replaceChildren(...d.list.slice(0, SHOW).map((i) => {
    const [text, cls] = RESULT[i.result](i);
    return el("tr", {}, el("td", {}, el("a", { href: `https://etherscan.io/tx/${i.ethereum}`, rel: "noreferrer", textContent: day(i.at) })), el("td", { className: "n", textContent: i.amount === null ? "a token" : nice(i.amount) }), el("td", { className: cls, textContent: text }));
  }));
  $("more").textContent = d.list.length > SHOW ? `Plus ${d.list.length - SHOW} more in the last ${days} days.` : "";
  $("recent").hidden = !d.list.length;
}

try {
  const r = await fetch(API);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  draw(await r.json());
} catch {
  $("answer").textContent = "I couldn't check.";
  $("why").textContent = "ADI or Ethereum isn't answering me. Try again in a minute.";
  $("back").textContent = "Couldn't check that either.";
}
