import config from "./config.js";
import { addressOf, cast, connect, createData, finalPapers, isOver, keyToText, newKeys, postage, readBallot, readVote, reason, textToKey } from "./vote.js";
import { formatEther, getAddress, toBeHex } from "./lib/ethers.js";
import qrcode from "./lib/qrcode.js";

const { contract, chainId, explorer } = config, ask = connect(config.rpc), page = document.getElementById("page");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const adi = (wei) => Number(formatEther(wei)).toLocaleString("en-GB", { maximumFractionDigits: 3 });
const when = (sec) => new Date(sec * 1000).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Builds an element. Text always goes in as text, because anybody can write a question. */
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k in e && k !== "list") e[k] = v; else if (v != null) e.setAttribute(k, v);
  e.append(...kids.flat(Infinity).filter((k) => k != null && k !== false));
  return e;
}
function svg(html) { const t = document.createElement("template"); t.innerHTML = html; return t.content.firstChild; } // only ever our own drawings
const cross = () => svg('<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M7 8c8 7 17 16 26 25M33 6C25 15 15 24 7 34" fill="none" stroke="#c4202e" stroke-width="5" stroke-linecap="round"/></svg>');
const postmark = (top, bottom) => {
  const m = svg('<svg class="mark" viewBox="0 0 200 100" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="3"><circle cx="50" cy="50" r="44"/><circle cx="50" cy="50" r="37" stroke-width="1.5"/><path d="M98 26c12-8 22 8 34 0s22 8 34 0 22 8 30 2M98 42c12-8 22 8 34 0s22 8 34 0 22 8 30 2M98 58c12-8 22 8 34 0s22 8 34 0 22 8 30 2M98 74c12-8 22 8 34 0s22 8 34 0 22 8 30 2"/></g><text x="50" y="47"></text><text x="50" y="64"></text></svg>');
  const [a, b] = m.querySelectorAll("text"); a.textContent = top; b.textContent = bottom;
  return m;
};
const stamp = (text, mark) => h("figure", { className: "stamp" }, h("div", {}, h("span", {}, text, h("img", { src: "dog.webp", alt: "", width: 300, height: 300 }))), mark);
/** The stamp comes first in the page so the text can flow around it on a phone. */
const head = (cls, words, mark) => h("div", { className: `head ${cls}` }, mark, words);
const show = (...kids) => { page.replaceChildren(h("section", { className: "sheet" }, ...kids)); };
const link = (hash) => h("a", { href: `${explorer}/tx/${hash}`, target: "_blank", rel: "noreferrer" }, "Look it up");
const say = () => { const p = h("p", { className: "say", role: "status" }); return Object.assign(p, { to: (kind, ...k) => { p.className = `say ${kind}`; p.replaceChildren(...k); } }); };

// ---- one ballot -----------------------------------------------------------------------------
const WHY = {
  AlreadyCast: "This ballot was already used.", Closed: "This vote is over, so your ballot came too late.", NotABallot: "This link isn't a ballot in this vote.",
  Postage: "The fee on ADI went up and the postage isn't enough any more. Nothing was sent. Ask whoever sent you this to put a little more ADI on your ballot.",
  Failed: "Your vote is in a block, but it failed, so it doesn't count. Reload and try again.",
};
/** `known` is what we just heard from the contract, so a node that stops answering can't hide a counted vote. */
async function ballotPage(key, here, { known, fresh } = {}) {
  const me = addressOf(key), b = known ?? (await readBallot(ask, contract, me));
  if (!here()) return;
  if (!b) return show(h("h1", {}, "This ballot isn't in any vote"), h("p", {}, "Check that you have the whole link. If somebody only just made this vote, wait a minute and reload."));
  const { vote } = b, over = !b.choice && vote.closes * 1000 <= Date.now() && (await isOver(ask, contract, me));
  if (!here()) return;
  document.title = vote.question;
  if (b.choice || over) {
    const final = b.choice ? await finalPapers(ask, contract, b.id) : null;
    if (!here()) return;
    const done = final?.[b.number - 1] === b.choice;
    show(head(fresh ? "fresh" : "",
      h("div", {}, h("h1", {}, vote.question), b.choice
        ? [h("p", {}, "Ballot ", String(b.number), " voted for ", h("b", {}, vote.options[b.choice - 1]), ". It's counted and nobody can change it, not even the person who sent it to you."),
           h("p", { className: "soft" }, done ? "It's final on Ethereum too." : final ? "It's on ADI now and on its way to Ethereum. Come back later to see it become final." : "I can't see right now if it's final on Ethereum."),
           !fresh && h("p", { className: "soft" }, "Wasn't that you? Then somebody else had your link. Tell the person who sent it.")]
        : h("p", {}, "This vote is over and this ballot was never used.")),
      stamp("Postage paid", b.choice ? postmark(done ? "FINAL" : "COUNTED", `No. ${b.number}`) : null)), count(vote));
    return page.firstChild.append(h("p", {}, h("a", { href: `#v=${b.id}` }, "See every ballot")));
  }
  const out = say(), go = h("button", { type: "submit" }, "Post my vote");
  const form = h("form", {}, h("fieldset", {}, h("legend", {}, "Put your cross in one box"),
    vote.options.map((o, i) => h("label", { className: "opt" }, h("input", { type: "radio", name: "choice", value: String(i + 1), required: true }), h("span", {}, o), h("i", {}, cross())))),
    go, out);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const choice = Number(new FormData(form).get("choice"));
    go.disabled = true; form.querySelector("fieldset").disabled = true; out.to("", "Posting it...");
    try {
      const r = await cast(ask, { contract, chainId, key, choice });
      if (r.phase === "counted") return void (await ballotPage(key, here, { known: r.ballot, fresh: true }));
      if (r.phase === "unknown") out.to("bad", "I don't know if your vote arrived. Reload in a minute, this page shows it if it did. ", link(r.hash));
      else out.to("bad", WHY[r.why] ?? "ADI refused your vote.");
      if (r.why === "AlreadyCast") return void setTimeout(() => ballotPage(key, here, { known: r.ballot }).catch(broken), 1500);
      if (r.phase === "unknown") return;
    } catch { out.to("bad", "ADI didn't answer, so I sent nothing. Try again in a minute."); }
    go.disabled = false; form.querySelector("fieldset").disabled = false;
  };
  show(head("", h("div", {}, h("h1", {}, vote.question),
    h("p", {}, `This is ballot ${b.number} of ${vote.papers.length}. You get one vote, and you can't change it later. You need no wallet and no coins, the postage is paid.`),
    h("p", { className: "soft" }, `Open until ${when(vote.closes)}. It isn't secret: anybody can see what ballot ${b.number} voted, and the person who sent it knows which one you got.`)), stamp("Postage paid")), form);
}

// ---- the result -----------------------------------------------------------------------------
function count(vote) {
  const best = Math.max(...vote.counts);
  return h("ul", { className: "count" }, vote.options.map((o, i) => {
    const bar = h("b"); bar.style.width = `${vote.back ? (vote.counts[i] / vote.back) * 100 : 0}%`;
    return h("li", { className: best && vote.counts[i] === best ? "top" : "" }, h("div", {}, h("span", {}, o), h("span", {}, String(vote.counts[i]))), h("span", { className: "bar" }, bar));
  }));
}
async function votePage(id, here) {
  let mine;
  let final = null, n = 0, first = true;
  const live = h("div"), note = say();
  for (; here(); await wait(10_000)) {
    if (document.hidden && !first) continue;
    try {
      const vote = await readVote(ask, contract, id);
      if (first) mine = await linksFor(id);
      if (n++ % 3 === 0) final = await finalPapers(ask, contract, id);
      if (!here()) return;
      const over = vote.closes * 1000 <= Date.now(), done = vote.papers.filter((p, i) => p && final?.[i] === p).length;
      live.replaceChildren(head("", h("div", {}, h("h1", {}, vote.question),
        h("p", {}, `${vote.back} of ${vote.papers.length} ballots are back${final ? `, and ${done} of them are final on Ethereum` : ""}. ${over ? "The vote is over." : `Open until ${when(vote.closes)}.`}`)),
        stamp(over ? "Vote closed" : "Vote open")), count(vote),
        h("h2", {}, "Every ballot"), h("ul", { className: "papers" }, vote.papers.map((p, i) => h("li", { className: p ? "in" : "" }, `No. ${i + 1}`, h("b", {}, p ? vote.options[p - 1] : "Not back yet"), p ? (final?.[i] === p ? "Final" : "Counted") : ""))),
        h("p", { className: "soft" }, "The person who made this vote made the ballots too, so they could have kept some for themselves. Know how many people should have one, and compare."));
      note.to("");
      if (first) { document.title = vote.question; show(live, note, mine && linksPart(mine, vote)); first = false; }
    } catch (e) {
      if (reason(e) === "NoSuchVote") return show(h("h1", {}, "There's no vote with that number"), h("p", {}, h("a", { href: "#" }, "Start one")));
      if (first) throw e;
      note.to("bad", "ADI isn't answering, so this may be out of date.");
    }
  }
}

// ---- the links of the person who made it ------------------------------------------------------
/** The saved links of this vote. The chain decides, because a play chain or a reset testnet uses the same numbers again. */
async function linksFor(id) {
  for (const d of drafts().filter((x) => x.id === id && x.contract === contract).reverse()) if ((await readBallot(ask, contract, addressOf(d.keys[0])))?.id === id) return d;
}
const urlOf = (key) => `${location.origin}${location.pathname}#b=${keyToText(key)}`;
async function copy(button, text) {
  const was = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; } catch { button.textContent = "Couldn't copy"; }
  setTimeout(() => (button.textContent = was), 1500);
}
function linksPart(d, vote) {
  const all = d.keys.map((k, i) => `${i + 1}. ${urlOf(k)}`).join("\n");
  const btn = (text, f) => { const b = h("button", { type: "button", className: "plain" }, text); b.onclick = () => f(b); return b; };
  return h("div", { className: "part" }, h("h2", {}, "Your ballots, one for each person"),
    h("p", {}, "Send every person their own link, or print them and hand them out. A link is the vote itself, so don't post them in a group. They're only saved in this browser."),
    h("div", { className: "btns" }, btn("Print with QR codes", () => { printSheet(d, vote); print(); }), btn("Copy all", (b) => copy(b, all)),
      btn("Save as a file", () => { const a = h("a", { href: URL.createObjectURL(new Blob([`${vote.question}\n\n${all}\n`], { type: "text/plain" })), download: `ballots-${d.id}.txt` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); })),
    h("ul", { className: "links" }, d.keys.map((k, i) => h("li", {}, h("b", {}, `No. ${i + 1}`), h("code", {}, urlOf(k)), btn("Copy", (b) => copy(b, urlOf(k)))))));
}
function printSheet(d, vote) {
  document.getElementById("print").replaceChildren(...d.keys.map((k, i) => {
    const q = qrcode(0, "M"); q.addData(urlOf(k)); q.make();
    return h("div", { className: "cut" }, h("div", {}, h("h2", {}, vote.question), h("p", {}, `Ballot ${i + 1}. Scan it, put your cross, done. You need no wallet and no coins.`), h("p", {}, `Open until ${when(vote.closes)}.`)), svg(q.createSvgTag({ scalable: true, margin: 0 })));
  }));
}

// ---- making a vote ----------------------------------------------------------------------------
const drafts = () => { try { return JSON.parse(localStorage.getItem("postal-vote")) ?? []; } catch { return []; } };
const save = (d) => localStorage.setItem("postal-vote", JSON.stringify([...drafts().filter((x) => x.keys[0] !== d.keys[0]), d]));
const forget = (d) => localStorage.setItem("postal-vote", JSON.stringify(drafts().filter((x) => x.keys[0] !== d.keys[0])));

async function wallet() {
  const w = window.ethereum, id = toBeHex(chainId).replace(/^0x0+/, "0x");
  if (!w) throw new Error("You need a wallet like MetaMask to make a vote. The people who vote don't.");
  const [from] = await w.request({ method: "eth_requestAccounts" });
  if (Number(await w.request({ method: "eth_chainId" })) !== chainId) {
    try { await w.request({ method: "wallet_switchEthereumChain", params: [{ chainId: id }] }); } catch (e) {
      if (e.code !== 4902 && e.data?.originalError?.code !== 4902) throw e;
      await w.request({ method: "wallet_addEthereumChain", params: [{ chainId: id, chainName: config.name, rpcUrls: [config.rpc], nativeCurrency: { name: "ADI", symbol: "ADI", decimals: 18 }, blockExplorerUrls: [explorer] }] });
    }
    if (Number(await w.request({ method: "eth_chainId" })) !== chainId) throw new Error(`Your wallet isn't on ${config.name}, so I sent nothing.`);
  }
  return { w, from: getAddress(from), id };
}
const hex = (n) => `0x${BigInt(n).toString(16)}`;

const isMine = (v, d) => v.host === d.from && v.question === d.question && v.closes === d.closes && v.papers.length === d.keys.length && v.options.join("\n") === d.options.join("\n");
/** Looks if the vote exists. The first ballot knows, so this works even when the wallet never gave us a hash. */
async function look(d, tries) {
  for (let i = 0; i < tries; i++) {
    if (i) await wait(2_000);
    try {
      const b = await readBallot(ask, contract, addressOf(d.keys[0]));
      if (b && isMine(b.vote, d)) { save({ ...d, id: b.id }); return "made"; }
      if (b) return "failed"; // somebody else took this ballot, so ours can't get in any more
      if (d.hash && (await ask("eth_getTransactionReceipt", [d.hash]))?.status === "0x0") return "failed";
    } catch { /* ask again */ }
  }
  return "unknown";
}
async function send(d, out) {
  const { w, from, id } = await wallet();
  const tx = { from, to: contract, data: createData(d), value: hex(BigInt(d.stamp) * BigInt(d.keys.length)) };
  let gas;
  try { gas = await ask("eth_estimateGas", [tx]); } catch (e) {
    const why = reason(e);
    if (why === "BallotTaken") return look({ ...d, from }, 5); // it's there already
    throw new Error(why === "BadDate" ? "Pick a closing time in the future, at most a year from now." : why ? `The contract said no: ${why}` : /fund|balance/i.test(e.message) ? "There isn't enough ADI in your wallet for the postage and the fee." : "ADI didn't answer, so I sent nothing. Try again in a minute.");
  }
  // Saved before anything gets sent, or a crash could cost you the links you paid for.
  const before = d.tries ?? 0;
  Object.assign(d, { from, tries: before + 1, hash: undefined });
  save(d);
  out.to("", "Say yes in your wallet...");
  try {
    d.hash = await w.request({ method: "eth_sendTransaction", params: [{ ...tx, chainId: id, gas: hex((BigInt(gas) * 12n) / 10n) }] });
    save(d);
  } catch (e) {
    if (e.code === 4001) {
      if (!before) forget(d); // an earlier try can still arrive, then these links are paid for
      throw new Error(before ? "You said no in your wallet, so I didn't send it again. The first one can still arrive." : "You said no in your wallet, so nothing was sent.");
    }
  }
  out.to("", "Sent. Waiting for ADI...");
  return look(d, 45);
}
const lost = (d) => ["I don't know if your vote got made. Don't pay again yet. ", d.hash ? link(d.hash) : "Look in your wallet", " and then press Check again."];

async function hostPage(here) {
  document.title = "Postal Vote";
  const options = h("div"), out = say(), cost = h("p", { className: "soft" }), go = h("button", { type: "submit" }, "Pay the postage");
  const add = () => {
    const i = options.children.length + 1; if (i > 8) return;
    const x = h("button", { type: "button", className: "plain", "aria-label": `Remove answer ${i}` }, "Remove"), row = h("div", { className: "row" }, h("input", { type: "text", name: "option", maxLength: 80, "aria-label": `Answer ${i}`, autocomplete: "off" }), x);
    x.onclick = () => { if (options.children.length > 2) row.remove(); }; options.append(row);
  };
  add(); add(); add();
  const more = h("button", { type: "button", className: "plain" }, "Add an answer"); more.onclick = add;
  const local = (d) => new Date(d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16), n = h("input", { type: "number", name: "n", min: "1", max: "200", value: "10", required: true });
  const form = h("form", {},
    h("label", { className: "f" }, "What are you asking?", h("input", { type: "text", name: "question", maxLength: 200, required: true, autocomplete: "off", placeholder: "Where do we eat on Friday?" })),
    h("fieldset", {}, h("legend", {}, "The answers"), options), h("div", { className: "btns" }, more),
    h("div", { className: "two" }, h("label", { className: "f" }, "How many people?", n), h("label", { className: "f" }, "Open until", h("input", { type: "datetime-local", name: "closes", required: true, value: local(new Date(Date.now() + 3 * 86_400_000)) }))),
    cost, go, out);
  const each = await postage(ask).catch(() => null);
  if (!here()) return;
  const price = () => { const k = Number(n.value); cost.textContent = each && k > 0 ? `Postage: about ${adi(each * BigInt(k))} testnet ADI for ${k} ballots, plus the fee your wallet shows.` : each ? "" : "ADI isn't answering right now, so I can't tell you the price."; };
  n.oninput = price; price();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(form), size = (s) => new TextEncoder().encode(s).length;
    const d = { contract, question: f.get("question").trim(), options: f.getAll("option").map((o) => o.trim()).filter(Boolean), closes: Math.floor(new Date(f.get("closes")) / 1000), keys: newKeys(Number(f.get("n"))) };
    if (!d.question || size(d.question) > 200) return out.to("bad", "Write a question, at most 200 letters. Emoji and accents count for more.");
    if (d.options.length < 2) return out.to("bad", "Give people at least two answers.");
    if (d.options.some((o) => size(o) > 80)) return out.to("bad", "One of the answers is too long.");
    if (d.closes * 1000 < Date.now() + 60_000) return out.to("bad", "Pick a closing time in the future.");
    go.disabled = true; out.to("", "One moment...");
    try {
      d.stamp = (await postage(ask).catch(() => { throw new Error("ADI didn't answer, so I sent nothing. Try again in a minute."); })).toString();
      const r = await send(d, out);
      if (r === "made") return void (location.hash = `v=${drafts().find((x) => x.keys[0] === d.keys[0]).id}`);
      if (r === "unknown") return void unfinished(d);
      forget(d); out.to("bad", "It's in a block, but it failed. There's no vote and your postage came back. ", d.hash ? link(d.hash) : "");
    } catch (e) { out.to("bad", e.code === 4001 ? "You said no in your wallet, so nothing was sent." : e.message); }
    go.disabled = false;
  };
  const past = drafts().filter((d) => d.contract === contract);
  show(head("", h("div", {}, h("h1", {}, "Ask people something, and pay their postage"), h("p", {}, "Everybody gets their own ballot as a link or a QR code. They tap an answer and it's counted on ADI. They need no wallet and no coins, because you already paid their fee.")), stamp("Postage paid", postmark("ADI", "TESTNET"))),
    h("div", { className: "cols" }, form, h("div", { className: "how" }, h("h2", {}, "How it works"),
      h("p", {}, "Your browser makes a new key for every person, and that key is their ballot. Making the vote puts a little ADI on each one, enough for a single vote."),
      h("p", {}, "The key sits in the link behind the #, and browsers never send that part to a website. There's no server here that could lose or change a vote."),
      h("p", {}, "You make the ballots, so people have to trust you to hand them out fairly. After that nobody can change a vote, and that includes you."),
      past.length > 0 && [h("h2", { className: "part" }, "Your votes in this browser"), past.map((d) => h("p", {}, d.id ? h("a", { href: `#v=${d.id}` }, d.question) : [d.question, " ", Object.assign(h("button", { type: "button", className: "plain" }, "Check again"), { onclick: () => unfinished(d) })]))])));
}
function unfinished(d) {
  const out = say(), b = h("button", { type: "button" }, "Check again");
  b.onclick = async () => {
    b.disabled = true; out.to("", "Looking...");
    const r = await look(d, 3);
    if (r === "made") return void (location.hash = `v=${drafts().find((x) => x.keys[0] === d.keys[0]).id}`);
    if (r === "failed") { if (d.tries > 1) return void (out.to("bad", "The last one failed and its postage came back, but an earlier one can still arrive."), (b.disabled = false)); forget(d); return out.to("bad", "It failed. There's no vote and your postage came back."); }
    out.to("bad", ...lost(d)); b.disabled = false;
  };
  // The same ballots can never be paid twice, so sending this one again is safe.
  const again = h("button", { type: "button", className: "plain" }, "Send the same one again");
  again.onclick = async () => { again.disabled = true; try { const r = await send(d, out); if (r === "made") return void (location.hash = `v=${drafts().find((x) => x.keys[0] === d.keys[0]).id}`); out.to("bad", ...lost(d)); } catch (e) { out.to("bad", e.message); } again.disabled = false; };
  show(h("h1", {}, d.question), h("p", {}, ...lost(d)), h("div", { className: "btns" }, b, again), h("p", { className: "soft" }, "Your links are saved in this browser. If the first one still arrives, the second one fails and its postage comes back to you."), out);
}

// ---- which page -------------------------------------------------------------------------------
let turn = 0;
const broken = () => show(h("h1", {}, "ADI isn't answering"), h("p", {}, "I couldn't read this from the chain, so I don't know how it looks right now. Reload in a minute."));
async function route() {
  const t = ++turn, here = () => t === turn, at = new URLSearchParams(location.hash.slice(1));
  try {
    if (!contract) return show(h("h1", {}, "Almost there"), h("p", {}, "Open deploy.html, put the contract on ADI and write its address into config.js."));
    if (at.has("b")) { const key = textToKey(at.get("b")); return key ? await ballotPage(key, here) : show(h("h1", {}, "This link isn't complete"), h("p", {}, "A piece of it is missing. Copy the whole link, or scan the code again.")); }
    if (at.has("v")) return await votePage(/^\d{1,15}$/.test(at.get("v")) ? Number(at.get("v")) : 0, here);
    await hostPage(here);
  } catch (e) { console.error(e); if (here()) broken(); }
}
addEventListener("hashchange", () => { route(); page.focus(); scrollTo(0, 0); });
route();
