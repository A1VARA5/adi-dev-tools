const API = "https://ship-or-wait.vercel.app/bridge", SHOW = 8;
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const day = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const nice = (s) => { const [a, b = ""] = s.split("."), cut = b.slice(0, 2).replace(/0+$/, ""); return a === "0" && !cut ? "under 0.01" : a + (cut ? `.${cut}` : ""); };
const last = (n, does) => (n === 1 ? `The last deposit ${does}.` : `The last ${n} deposits ${does}.`);

const SAY = {
  failing: (d, days) => ["No.", `${last(d.inARow, "failed")} ${d.lastWorked ? `The last one that worked was on ${day(d.lastWorked)}.` : `Not one worked in the last ${days} days.`}`],
  stuck: () => ["No.", "A deposit left Ethereum more than 30 minutes ago and still isn't on ADI. Wait before you send anything."],
  mixed: () => ["Not always.", "The last deposit worked, but others failed right before it."],
  working: (d) => ["Yes.", last(d.inARow, "worked")],
  quiet: (d, days) => ["I can't tell.", `Nobody has moved anything to ADI in the last ${days} days.`],
};
const RESULT = {
  worked: () => ["Arrived", "good"], waiting: () => ["On its way", ""], stuck: () => ["Didn't arrive", "bad"],
  failed: (d) => [d.otherWallet ? "Failed, went back to the sender's wallet on ADI" : "Says failed, but it's in their wallet on ADI", "bad"],
};

function draw({ deposits: d, withdrawals: w, days }) {
  const [answer, why] = SAY[d.state](d, days);
  $("answer").textContent = answer;
  $("why").textContent = why;
  $("back").textContent = w.state === "late"
    ? `Moving back to Ethereum is slow. ADI hasn't proven anything there for ${Math.floor(w.minutes / 60)} hours, and you can't claim before that.`
    : "Moving back to Ethereum works. It takes about 75 minutes, then you have to come back and claim it.";
  $("deposits").replaceChildren(...d.list.slice(0, SHOW).map((i) => {
    const [text, cls] = RESULT[i.result](i);
    return el("tr", {}, el("td", {}, el("a", { href: `https://etherscan.io/tx/${i.ethereum}`, rel: "noreferrer", textContent: day(i.at) })), el("td", { className: "n", textContent: i.amount === null ? "a token" : nice(i.amount) }), el("td", { className: cls, textContent: text }));
  }));
  $("more").textContent = d.list.length > SHOW ? `And ${d.list.length - SHOW} more in the last ${days} days.` : "";
  $("recent").hidden = !d.list.length;
}

try {
  const r = await fetch(API);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  draw(await r.json());
} catch {
  $("answer").textContent = "I couldn't check.";
  $("why").textContent = "ADI or Ethereum didn't answer me. Reload in a minute, and don't send anything big before that.";
  $("back").textContent = "I couldn't check that either.";
}
