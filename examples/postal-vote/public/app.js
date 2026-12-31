import config from "./config.js";
import { addressOf, boxKeys, cast, castData, choiceOf, connect, createData, finalVote, holds, join, newKeys, newSecret, nullifierOf, pack, prices, prove, readBallot, readVote, reason, reclaimData, stage, unpack } from "./vote.js";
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
const cross = () => svg('<svg viewBox="0 0 40 40" aria-hidden="true"><path pathLength="1" d="M8 8l24 24"/><path pathLength="1" d="M32 8L8 32"/></svg>');
const tick = () => svg('<svg viewBox="0 0 40 40" aria-hidden="true"><path pathLength="1" d="M8 21l8 9L32 11"/></svg>');
const title = (question) => h("h1", { className: question.length > 70 ? "long" : "" }, question);
const small = () => h("i", { className: "env", "aria-hidden": "true" });

/** The ballot in its envelope. It's a picture of what the page says anyway, so screen readers skip it. */
const paper = (question, options, pick) => h("div", { className: "ballot" }, h("p", { className: question ? "" : "empty" }, question || "Your question"),
  h("ul", {}, options.slice(0, 4).map((o, i) => h("li", { className: i + 1 === pick ? "on" : "" }, h("span", {}, o), h("i", {}, i + 1 === pick && cross())))), options.length > 4 && h("small", {}, `and ${options.length - 4} more`));
const BACK = '<svg class="back" viewBox="0 0 400 480"><defs><pattern id="tint" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M0 3h12M0 7h12M0 11h12M15 0v12M19 0v12M23 0v12M3 12v12M7 12v12M11 12v12M12 15h12M12 19h12M12 23h12" fill="none" stroke="#5b9a83" stroke-width="1.300"/></pattern></defs><g class="open"><path d="M2 202L188 38q12-10 24 0L398 202z" fill="#d5e8dd"/><path d="M2 202L188 38q12-10 24 0L398 202z" fill="url(#tint)"/></g><path d="M0 200h400v268q0 12-12 12H12q-12 0-12-12z" fill="#bcd8ca"/><path d="M0 200h400v200H0z" fill="url(#tint)"/></svg>';
const FRONT = '<svg class="front" viewBox="0 0 400 480"><path d="M0 200l176 142q24 18 48 0L400 200v268q0 12-12 12H12q-12 0-12-12z" fill="#e6f2eb"/><path d="M4 476l172-134M396 476L224 342" fill="none" stroke="#a9cbbb" stroke-width="2"/><g class="shut"><path d="M0 200h400L218 352q-18 14-36 0z" fill="#f3f9f5" stroke="#a9cbbb" stroke-width="2" stroke-linejoin="round"/></g></svg>';
/** `posted` closes the envelope, and `fresh` lets you see it happen. */
function envelope(inside, caption, { posted, fresh } = {}) {
  const words = h("figcaption", { className: posted ? "mark" : "" }, caption);
  return Object.assign(h("aside", { className: "desk", "aria-hidden": "true" }, h("figure", { className: `scene${posted ? " posted" : ""}${fresh ? " fresh" : ""}` }, h("div", { className: "letter" }, svg(BACK), h("div", { className: "slot" }, inside), svg(FRONT), posted && h("b", { className: "seal" }, tick())), words)), { words });
}
/** Everybody's envelopes. They all look the same, and that's the point. */
const crowdDesk = (title, list, note) => h("aside", { className: "desk" }, h("div", { className: "crowd" }, h("h2", {}, title), list, note && h("p", {}, note)));
const head = (...words) => h("div", { className: "head" }, words);
const state = (kind, text) => h("p", { className: `state ${kind}` }, text);
/** Changes only what's new, because an envelope that gets put in again would start moving again. */
function show(desk, ...kids) {
  const sheet = h("section", { className: "sheet" }, ...kids), old = page.querySelector(":scope > .sheet");
  if (desk && desk.parentNode === page && old) { old.replaceWith(sheet); return; }
  page.replaceChildren(...[sheet, desk].filter(Boolean)); page.className = desk ? "with" : "";
}
const link = (hash) => h("a", { href: `${explorer}/tx/${hash}`, target: "_blank", rel: "noreferrer" }, "Look it up");
const say = () => { const p = h("p", { className: "say", role: "status" }); return Object.assign(p, { to: (kind, ...k) => { p.className = `say ${kind}`; p.replaceChildren(...k); } }); };

// ---- step one: joining ------------------------------------------------------------------------
const WHY = {
  Closed: "This vote is over, so it came too late.", JoiningIsOver: "Joining is over, so this ballot can't be used any more.", NotABallot: "This link isn't a ballot in this vote.",
  AlreadyJoined: "Somebody already joined with this ballot. If that wasn't you, tell the person who sent it.",
  Postage: "There isn't enough postage left, so I sent nothing. Ask the person who made this vote to put a little more ADI on it.",
  OtherBoxes: "The postage in your link isn't the one everybody else has. Using it could show who you are, so I sent nothing. Ask the person who made this vote what happened.",
  NotOpenYet: "Voting isn't open yet.", Failed: "It's in a block, but it failed, so it doesn't count. Reload and try again.",
};
// Your secret is saved here before anything gets sent. Without it you can't vote, and nobody can give it back.
const mine = () => { try { return JSON.parse(localStorage.getItem("postal-vote-mine")) ?? []; } catch { return []; } };
const keep = (r) => localStorage.setItem("postal-vote-mine", JSON.stringify([...mine().filter((x) => x.ballot !== r.ballot), r]));
const privateHash = (r) => `s=${pack(r.secret, r.seed)}.${r.id}`;

async function ballotPage([key, seed], here) {
  const me = addressOf(key), old = mine().find((x) => x.ballot === me && x.contract === contract);
  const b = await readBallot(ask, contract, me);
  if (!here()) return;
  if (!b) return show(null, h("h1", {}, "This ballot isn't in any vote"), h("p", {}, "Check that you have the whole link. If somebody only just made this vote, wait a minute and reload."));
  const { vote } = b;
  if (old && holds(vote, old.secret)) return void location.replace(`#${privateHash({ ...old, id: b.id })}`);
  const now = await stage(ask, contract, b.id);
  if (!here()) return;
  document.title = vote.question;
  const desk = (text) => envelope(paper(vote.question, vote.options), text);
  if (b.joined) return show(desk("Already joined"), head(title(vote.question), h("p", {}, "This ballot already joined, but not in this browser. Open it where you joined, or use the private link you got there."), h("p", { className: "soft" }, "Wasn't that you? Then somebody else had your link. Tell the person who sent it.")), seeAll(b.id));
  if (now !== "joining") return show(desk("Joining is over"), head(title(vote.question), h("p", {}, WHY.JoiningIsOver)), seeAll(b.id));
  const out = say(), go = h("button", { type: "button" }, "Join the vote");
  go.onclick = async () => {
    go.disabled = true; out.to("", "Joining...");
    const r = { ballot: me, contract, id: b.id, seed, secret: mine().find((x) => x.ballot === me && x.contract === contract)?.secret ?? newSecret() }; // another tab could have joined already
    try {
      keep(r);
      const done = await join(ask, { contract, chainId, key, secret: r.secret });
      if (done.phase === "joined") return void location.replace(`#${privateHash(r)}`);
      if (done.phase === "unknown") return out.to("bad", "I don't know if you're in. Reload in a minute, this page shows it. ", link(done.hash));
      out.to("bad", WHY[done.why] ?? "ADI refused it. Reload and try again.");
    } catch (e) { console.error(e); out.to("bad", "ADI didn't answer. Reload in a minute, this page shows if you're in."); }
    go.disabled = false;
  };
  show(desk("Postage paid"), head(title(vote.question),
    h("p", {}, `You got one of ${vote.joined.length} ballots. First everybody joins, and then you vote without anybody seeing which one is yours.`),
    h("p", { className: "soft" }, `Join until ${when(vote.joinBy)}. You need no wallet and no coins, the postage is paid.`)),
    h("ul", { className: "peek" }, vote.options.map((o) => h("li", {}, o))), go, out);
}
const seeAll = (id) => h("p", {}, h("a", { href: `#v=${id}` }, "See the whole vote"));

// ---- step two: voting. Nothing from here on may ask ADI about your ballot -----------------------
async function privatePage([secret, seed], id, here) {
  const own = nullifierOf(secret, id);
  let first = true;
  const myLink = () => { const b = h("button", { type: "button", className: "plain" }, "Copy my private link"); b.onclick = () => copy(b, location.href); return b; };
  for (; here(); await wait(8_000)) {
    if (document.hidden && !first) continue;
    let vote, now, choice;
    try { [vote, now, choice] = await Promise.all([readVote(ask, contract, id), stage(ask, contract, id), choiceOf(ask, contract, id, own)]); } catch (e) { if (first) throw e; continue; }
    if (!here()) return;
    if (!holds(vote, secret)) return show(null, h("h1", {}, "This private link isn't in this vote"), h("p", {}, "Copy the whole link again from the browser where you joined."));
    document.title = vote.question; first = false;
    if (choice) return counted(vote, id, own, choice, false, here);
    const all = vote.joined.length, crowd = vote.members.length;
    if (now === "joining") {
      show(crowdDesk(`${crowd} of ${all} are in`, h("ul", { className: `papers bare ${size(all)}` }, vote.joined.map((_, i) => h("li", { className: i < crowd ? "in" : "" }, small()))), "You're one of these, and nothing shows which one."), head(title(vote.question), h("p", {}, h("b", {}, `You're in. ${crowd} of ${all} people joined so far.`), ` Voting opens when everybody is in, or on ${when(vote.joinBy)}.`),
        h("p", {}, "Come back to this page in this browser. If you want to vote somewhere else, take your private link with you, and don't show it to anybody."), h("div", { className: "btns" }, myLink())));
      continue;
    }
    if (now === "closed") return show(envelope(paper(vote.question, vote.options), "Vote closed"), head(title(vote.question), h("p", {}, "This vote is over and you didn't vote.")), ...result(vote, now), seeAll(id));
    return voteForm({ vote, id, secret, seed, own, here });
  }
}
function voteForm({ vote, id, secret, seed, own, here }) {
  const out = say(), go = h("button", { type: "submit" }, "Post my vote"), crowd = vote.members.length;
  const form = h("form", {}, h("fieldset", {}, h("legend", {}, "Put your cross in one box"),
    vote.options.map((o, i) => h("label", { className: "opt" }, h("input", { type: "radio", name: "choice", value: String(i + 1), required: true }), h("span", {}, o), h("i", {}, cross())))), go, out);
  const desk = envelope(paper(vote.question, vote.options), "Postage paid");
  form.onchange = () => desk.querySelector(".ballot").replaceWith(paper(vote.question, vote.options, Number(new FormData(form).get("choice"))));
  const lock = (on) => { go.disabled = on; form.querySelector("fieldset").disabled = on; };
  // The proof is what counts, so any wallet can send it. Sending it twice can't count twice.
  const byWallet = (proof) => {
    const b = h("button", { type: "button", className: "plain" }, "send it with a wallet");
    b.onclick = async () => {
      lock(true); out.to("", "Say yes in your wallet...");
      try {
        const { w, from, id: chain } = await wallet(), tx = { from, to: contract, data: castData(id, proof) }, gas = await ask("eth_estimateGas", [tx, "pending"]);
        await w.request({ method: "eth_sendTransaction", params: [{ ...tx, chainId: chain, gas: hex((BigInt(gas) * 12n) / 10n) }] });
        out.to("", "Sent. Reload in a minute, this page shows if it's counted.");
      } catch (e) { out.to("bad", e.code === 4001 ? "You said no in your wallet, so nothing was sent." : `${WHY[reason(e)] ?? e.message} Reload to see if your vote is in.`); lock(false); }
    };
    return b;
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const choice = Number(new FormData(form).get("choice"));
    lock(true); out.to("", "Sealing it, so nobody sees who it's from. This can take a few seconds...");
    let sent = false;
    try {
      await wait(30); // let the page draw that line first, the proof keeps the browser busy
      const proof = await prove(vote, { id, secret, choice });
      out.to("", "Posting it...");
      const r = await cast(ask, { contract, chainId, id, seed, boxes: vote.boxes, proof, onHash: () => { sent = true; } });
      if (!here()) return;
      if (r.phase === "counted") return void counted(await readVote(ask, contract, id).catch(() => null) ?? vote, id, own, choice, true, here);
      if (r.why === "AlreadyCast") return void counted(vote, id, own, r.choice, false, here);
      if (r.why === "Postage" || r.why === "Failed") out.to("bad", "The shared postboxes don't work right now, so your vote isn't in. Wait until the person who made this vote fixes them, or ", byWallet(proof), ". Everybody can see which wallet sent it, so don't use one that people know is yours.");
      else out.to("bad", r.phase === "unknown" ? "I don't know if your vote arrived. Reload in a minute, this page shows it if it did." : WHY[r.why] ?? "ADI refused your vote.");
      if (r.phase === "unknown") return;
    } catch (e) {
      console.error(e);
      if (sent) return void out.to("bad", "ADI stopped answering, so I don't know if your vote arrived. Reload in a minute, this page shows it if it did.");
      out.to("bad", "That didn't work and nothing was sent. Try again in a minute.");
    }
    lock(false);
  };
  show(desk, head(title(vote.question),
    h("p", {}, `You're one of ${crowd} people who joined. ADI checks that your vote comes from one of them, and nobody can see from which one. You can't change it later.`),
    crowd < 5 && h("p", {}, h("b", {}, `With only ${crowd} ${crowd === 1 ? "person" : "people"} it's easy to guess who voted what.`)),
    h("p", { className: "soft" }, `Open until ${when(vote.closes)}.`)), form);
}
const everybody = (vote, now) => now === "open" && vote.cast > 0 && vote.cast === vote.members.length;
/** Shows how it went, but only when nobody can vote any more. Otherwise people could watch the count and guess who voted. */
function result(vote, now) {
  if (now !== "closed" && !everybody(vote, now)) return [h("ul", { className: "peek" }, vote.options.map((o) => h("li", {}, o))),
    h("p", {}, `The result stays hidden here until everybody who joined has voted, or until ${when(vote.closes)}. It isn't a secret on ADI itself, so somebody technical could look it up.`)];
  const best = Math.max(...vote.counts), top = vote.options.filter((_, i) => vote.counts[i] === best), all = `${vote.cast} ${vote.cast === 1 ? "vote" : "votes"}`;
  return [h("h2", {}, !best ? "Nobody voted." : top.length === 1 ? `${top[0]} won with ${best} of ${all}.` : `It's a tie between ${top.slice(0, -1).join(", ")} and ${top.at(-1)}, with ${best} each.`), count(vote)];
}
async function counted(vote, id, own, choice, fresh, here) {
  const status = h("p", { className: "soft" }, "Looking if it's final on Ethereum..."), desk = envelope(paper(vote.question, vote.options, choice), "Counted on ADI", { posted: true, fresh }), sheet = () => head(title(vote.question),
    h("p", {}, "You voted for ", h("b", {}, vote.options[choice - 1]), ". It's counted and nobody can change it. Only you can see this, everybody else just sees that one more person voted."), status);
  let now = null, done = false;
  const draw = () => show(desk, sheet(), ...(now ? result(vote, now) : []), seeAll(id));
  draw(); if (fresh) scrollTo(0, 0);
  for (; here(); await wait(10_000)) {
    if (document.hidden && now) continue;
    const [v, stageNow, old] = await Promise.all([readVote(ask, contract, id).catch(() => null), stage(ask, contract, id).catch(() => null), done ? null : finalVote(ask, contract, id, own)]);
    if (!here()) return;
    if (v && stageNow) [vote, now] = [v, stageNow];
    if (!done) {
      done = Boolean(old?.choice);
      if (done) desk.words.textContent = "Final on Ethereum";
      status.textContent = done ? "Ethereum has checked the proof for your vote's block, so it's final there too." : old ? "It's on ADI now and on its way to Ethereum. This page shows when it's final there." : "I can't see right now if it's final on Ethereum.";
    }
    draw();
    if (done && (now === "closed" || vote.cast === vote.members.length)) return;
  }
}

// ---- the result -----------------------------------------------------------------------------
/** Every vote is one envelope, so many of them have to be smaller. */
const size = (n) => (n <= 12 ? "big" : n <= 60 ? "mid" : "tiny");
function count(vote) {
  const best = Math.max(...vote.counts);
  return h("ul", { className: "count" }, vote.options.map((o, i) => {
    return h("li", { className: best && vote.counts[i] === best ? "top" : "" }, h("span", {}, o), h("b", {}, String(vote.counts[i])), h("div", { className: size(vote.cast) }, Array.from({ length: vote.counts[i] }, small)));
  }));
}
async function votePage(id, here) {
  let mineToo, final = null, n = 0, first = true;
  const live = h("div"), note = say(), desk = crowdDesk("", null);
  for (; here(); await wait(10_000)) {
    if (document.hidden && !first) continue;
    try {
      const [vote, now] = await Promise.all([readVote(ask, contract, id), stage(ask, contract, id).catch((e) => { if (reason(e) === "NoSuchVote") return "closed"; throw e; })]);
      if (first) mineToo = await linksFor(id);
      if (n++ % 3 === 0) final = await finalVote(ask, contract, id);
      if (!here()) return;
      const crowd = vote.members.length, all = vote.joined.length;
      const line = now === "joining" ? `${crowd} of ${all} people joined. Voting opens when everybody is in, or on ${when(vote.joinBy)}.`
        : `${vote.cast} of the ${crowd} people who joined have voted${final ? `, and ${final.cast} of those votes ${final.cast === 1 ? "is" : "are"} final on Ethereum` : ""}. ${now === "closed" || everybody(vote, now) ? "The vote is over." : `Open until ${when(vote.closes)}.`}`;
      live.replaceChildren(head(title(vote.question), everybody(vote, now) ? state("over", "Everybody voted") : state(now === "closed" ? "over" : "", { joining: "Joining now", open: "Vote open", closed: "Vote closed" }[now]), h("p", {}, line)), ...result(vote, now),
        h("p", { className: "soft" }, "You can see who joined, but not who voted or what they picked. The person who made this vote made the ballots too, so they could have kept some for themselves. Know how many people should have one, and compare."));
      desk.replaceChildren(...crowdDesk("Who joined", h("ul", { className: `papers ${size(all)}` }, vote.joined.map((j, i) => h("li", { className: j ? "in" : "" }, small(), `No. ${i + 1}`, h("b", {}, j ? "Joined" : "Not yet"))))).childNodes);
      note.to("");
      if (first) { document.title = vote.question; show(desk, live, note, mineToo && linksPart(mineToo, vote, now)); first = false; }
    } catch (e) {
      if (reason(e) === "NoSuchVote") return show(null, h("h1", {}, "There's no vote with that number"), h("p", {}, h("a", { href: "#" }, "Start one")));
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
const urlOf = (d, key) => `${location.origin}${location.pathname}#b=${pack(key, d.seed)}`;
async function copy(button, text) {
  const was = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; } catch { button.textContent = "Couldn't copy"; }
  setTimeout(() => (button.textContent = was), 1500);
}
function linksPart(d, vote, now) {
  const all = d.keys.map((k, i) => `${i + 1}. ${urlOf(d, k)}`).join("\n");
  const btn = (text, f) => { const b = h("button", { type: "button", className: "plain" }, text); b.onclick = () => f(b); return b; };
  const out = say(), back = btn("Take back the unused postage", async (b) => {
    b.disabled = true; out.to("", "Say yes in your wallet...");
    try {
      const { w, from, id } = await wallet(), tx = { from, to: contract, data: reclaimData(d.id) };
      const gas = await ask("eth_estimateGas", [tx, "pending"]).catch((e) => { throw new Error(reason(e) === "NotClosed" ? "You can take it back when the vote is over." : "ADI didn't answer, so I sent nothing. Try again in a minute."); });
      await w.request({ method: "eth_sendTransaction", params: [{ ...tx, chainId: id, gas: hex((BigInt(gas) * 12n) / 10n) }] });
      out.to("", "Sent. Your wallet shows when it's back.");
    } catch (e) { out.to("bad", e.code === 4001 ? "You said no in your wallet, so nothing was sent." : e.message); }
    b.disabled = false;
  });
  return h("div", { className: "part" }, h("h2", {}, "Your ballots, one for each person"),
    h("p", {}, "Send every person their own link, or print them and hand them out. Whoever opens a link first can join with it, so don't post them in a group. They're only saved in this browser."),
    h("div", { className: "btns" }, btn("Print with QR codes", () => { printSheet(d, vote); print(); }), btn("Copy all", (b) => copy(b, all)),
      btn("Save as a file", () => { const a = h("a", { href: URL.createObjectURL(new Blob([`${vote.question}\n\n${all}\n`], { type: "text/plain" })), download: `ballots-${d.id}.txt` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); })),
    h("ul", { className: "links" }, d.keys.map((k, i) => h("li", {}, h("b", {}, `No. ${i + 1}`), h("code", {}, urlOf(d, k)), btn("Copy", (b) => copy(b, urlOf(d, k)))))),
    vote.pool > 0n && h("p", {}, now === "closed" ? `${adi(vote.pool)} ADI of postage was never used for a vote.` : `${adi(vote.pool)} ADI of postage is waiting for votes. When the vote is over you can take back what's left of that.`), now === "closed" && vote.pool > 0n && back, out);
}
function printSheet(d, vote) {
  document.getElementById("print").replaceChildren(...d.keys.map((k, i) => {
    const q = qrcode(0, "M"); q.addData(urlOf(d, k)); q.make();
    return h("div", { className: "cut" }, h("div", {}, h("h2", {}, vote.question), h("p", {}, `Ballot ${i + 1}. Scan it to join, then come back to vote. Nobody sees what you picked, and you need no wallet and no coins.`), h("p", {}, `Join until ${when(vote.joinBy)}, vote until ${when(vote.closes)}.`)), svg(q.createSvgTag({ scalable: true, margin: 0 })));
  }));
}

// ---- making a vote ----------------------------------------------------------------------------
const drafts = () => { try { return JSON.parse(localStorage.getItem("postal-vote")) ?? []; } catch { return []; } };
const save = (d) => localStorage.setItem("postal-vote", JSON.stringify([...drafts().filter((x) => x.keys[0] !== d.keys[0]), d]));
const forget = (d) => localStorage.setItem("postal-vote", JSON.stringify(drafts().filter((x) => x.keys[0] !== d.keys[0])));

async function wallet() {
  const w = window.ethereum, id = toBeHex(chainId).replace(/^0x0+/, "0x");
  if (!w) throw new Error("You need a wallet like MetaMask for this.");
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

const isMine = (v, d) => (d.froms ?? []).includes(v.host) && v.question === d.question && v.joinBy === d.joinBy && v.closes === d.closes && v.joined.length === d.keys.length && v.boxes[0] === addressOf(boxKeys(d.seed, 1)[0]) && v.options.join("\n") === d.options.join("\n");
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
  const tx = { from, to: contract, data: createData(d), value: hex(d.total) };
  let gas;
  try { gas = await ask("eth_estimateGas", [tx, "pending"]); } catch (e) {
    const why = reason(e);
    if (why === "BallotTaken") return look({ ...d, froms: [...(d.froms ?? []), from] }, 5); // it's there already
    throw new Error(why === "BadDate" ? "Joining has to end in the future, and voting has to close after that, at most a year from now." : why ? `The contract said no: ${why}` : /fund|balance/i.test(e.message) ? "There isn't enough ADI in your wallet for the postage and the fee." : "ADI didn't answer, so I sent nothing. Try again in a minute.");
  }
  // Saved before anything gets sent, or a crash could cost you the links you paid for.
  const before = d.tries ?? 0;
  Object.assign(d, { froms: [...new Set([...(d.froms ?? []), from])], tries: before + 1, hash: undefined }); // the host can switch accounts between tries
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
  const options = h("div", { className: "rows" }), out = say(), cost = h("p", { className: "soft" }), go = h("button", { type: "submit" }, "Pay the postage");
  const add = () => {
    const i = options.children.length + 1; if (i > 8) return;
    const x = h("button", { type: "button", className: "off", "aria-label": `Remove answer ${i}` }, cross()), row = h("div", { className: "row" }, h("input", { type: "text", name: "option", maxLength: 80, "aria-label": `Answer ${i}`, placeholder: ["Pizza at home", "Ramen on the corner", "That new curry place"][i - 1] ?? "Another answer", autocomplete: "off" }), x);
    x.onclick = () => { if (options.children.length > 2) row.remove(); draw(); }; options.append(row); draw();
  };
  const more = h("button", { type: "button", className: "plain" }, "Add an answer"); more.onclick = () => { add(); options.lastChild.querySelector("input").focus(); };
  const local = (d) => new Date(d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16), n = h("input", { type: "number", name: "n", min: "2", max: "200", value: "10", required: true });
  const form = h("form", {},
    h("label", { className: "f ask" }, "What are you asking?", h("input", { type: "text", name: "question", maxLength: 200, required: true, autocomplete: "off", placeholder: "Where do we eat on Friday?" })),
    h("fieldset", {}, h("legend", {}, "The answers"), options, more),
    h("div", { className: "three" }, h("label", { className: "f" }, "How many people?", n), [["joinBy", "Everybody joins until", 0.5], ["closes", "Voting closes", 1]].map(([name, text, days]) => h("label", { className: "f" }, text, h("input", { type: "datetime-local", name, required: true, value: local(new Date(Date.now() + days * 86_400_000)) })))),
    h("div", { className: "pay" }, go, cost), out);
  const desk = envelope(paper("", []), "");
  function draw() {
    desk.querySelector(".ballot").replaceWith(paper(form.elements.question.value.trim(), [...options.querySelectorAll("input")].map((x) => x.value.trim())));
    desk.words.textContent = n.value >= 2 && n.value <= 200 ? `${Number(n.value)} of these, one for each person` : "One for each person";
  }
  add(); add(); add(); form.addEventListener("input", draw);
  const gas = await prices(ask, 1).then(() => true, () => false), cache = new Map();
  if (!here()) return;
  const price = async () => {
    const k = Number(n.value);
    if (!gas) return void (cost.textContent = "ADI isn't answering right now, so I can't tell you the price.");
    if (!(k >= 2 && k <= 200)) return void (cost.textContent = "Between 2 and 200 people.");
    if (!cache.has(k)) cache.set(k, await prices(ask, k).then((p) => p.total, () => null));
    if (Number(n.value) === k) cost.textContent = cache.get(k) ? `Postage: about ${adi(cache.get(k))} testnet ADI for ${k} people, plus the fee your wallet shows. Afterwards you get back the part for votes nobody cast, and the rest stays on the ballots and postboxes.` : "ADI isn't answering right now, so I can't tell you the price.";
  };
  n.oninput = price; price();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(form), size = (s) => new TextEncoder().encode(s).length;
    const d = { contract, question: f.get("question").trim(), options: f.getAll("option").map((o) => o.trim()).filter(Boolean), joinBy: Math.floor(new Date(f.get("joinBy")) / 1000), closes: Math.floor(new Date(f.get("closes")) / 1000), keys: newKeys(Number(f.get("n"))), seed: newSecret() };
    if (!d.question || size(d.question) > 200) return out.to("bad", "Write a question, at most 200 letters. Emoji and accents count for more.");
    if (d.options.length < 2) return out.to("bad", "Give people at least two answers.");
    if (d.options.some((o) => size(o) > 80)) return out.to("bad", "One of the answers is too long.");
    if (d.joinBy * 1000 < Date.now() + 60_000) return out.to("bad", "Joining has to end in the future.");
    if (d.closes <= d.joinBy) return out.to("bad", "Voting has to close after joining ends.");
    go.disabled = true; out.to("", "One moment...");
    try {
      const p = await prices(ask, d.keys.length).catch(() => { throw new Error("ADI didn't answer, so I sent nothing. Try again in a minute."); });
      for (const k in p) d[k] = p[k].toString();
      const r = await send(d, out);
      if (r === "made") return void (location.hash = `v=${drafts().find((x) => x.keys[0] === d.keys[0]).id}`);
      if (r === "unknown") return void unfinished(d);
      forget(d); out.to("bad", "It's in a block, but it failed. There's no vote and your postage came back. ", d.hash ? link(d.hash) : "");
    } catch (e) { out.to("bad", e.code === 4001 ? "You said no in your wallet, so nothing was sent." : e.message); }
    go.disabled = false;
  };
  const past = drafts().filter((d) => d.contract === contract);
  show(desk, head(h("h1", {}, "Ask people something. ", h("span", {}, "Nobody sees who picked what.")), h("p", {}, "Everybody gets a ballot as a link or a QR code. They need no wallet and no coins, because you already paid the postage.")), form,
    past.length > 0 && h("div", { className: "part" }, h("h2", {}, "Your votes in this browser"), h("ul", { className: "past" }, past.map((d) => h("li", {}, d.id ? h("a", { href: `#v=${d.id}` }, d.question) : [d.question, " ", Object.assign(h("button", { type: "button", className: "plain" }, "Check again"), { onclick: () => unfinished(d) })])))));
  page.append(how());
}
function how() {
  const seen = [["Who got which ballot", "Yes", "No", "No"], ["Which ballots joined", "Yes", "Yes", "Yes"], ["The votes, without names", "When it's over", "When it's over", "Right away"], ["Who picked what", "No", "No", "No"]];
  return h("section", { className: "how" }, h("div", {}, h("h2", {}, "How it works"), h("ol", {},
    h("li", {}, h("b", {}, "Everybody joins."), " They open their link, and their browser makes a secret that you never see. Only a fingerprint of it goes on the list."),
    h("li", {}, h("b", {}, "Then they vote."), " Their browser proves that the vote comes from somebody on the list, without saying who. ADI checks that proof. The proof system is Semaphore, which is open source."),
    h("li", {}, h("b", {}, "The votes get posted."), " They go out through a few shared postboxes that you paid for, so the fee doesn't show who voted either. ADI counts them, and anybody can check the count."))),
  h("div", {}, h("h2", {}, "Who can see what"), h("table", {}, h("thead", {}, h("tr", {}, h("td"), ["You", "The voters", "Anybody on ADI"].map((x) => h("th", { scope: "col" }, x)))),
    h("tbody", {}, seen.map(([what, ...who]) => h("tr", {}, h("th", { scope: "row" }, what), who.map((x) => h("td", { className: x === "No" ? "no" : "" }, x)))))),
    h("p", { className: "soft" }, "People still have to trust you to hand the ballots out fairly, and if only three people join it's easy to guess.")));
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
  show(null, title(d.question), h("p", {}, ...lost(d)), h("div", { className: "btns" }, b, again), h("p", { className: "soft" }, "Your links are saved in this browser. If the first one still arrives, the second one fails and its postage comes back to you."), out);
}

// ---- which page -------------------------------------------------------------------------------
let turn = 0;
const broken = () => show(null, h("h1", {}, "ADI isn't answering"), h("p", {}, "I couldn't read this from the chain, so I don't know how it looks right now. Reload in a minute."));
async function route() {
  const t = ++turn, here = () => t === turn, at = new URLSearchParams(location.hash.slice(1)), home = document.getElementById("home");
  if (at.has("s") || at.has("b")) home.removeAttribute("href"); else home.href = "#"; // one wrong tap shouldn't take voters off their ballot
  try {
    if (!contract) return show(null, h("h1", {}, "Almost there"), h("p", {}, "Open deploy.html, put the contract on ADI and write its address into config.js."));
    if (at.has("s")) { const [text, id] = at.get("s").split("."), k = unpack(text, 2); if (k && /^\d{1,15}$/.test(id)) return await privatePage(k, Number(id), here); }
    if (at.has("b") || at.has("s")) { const k = unpack(at.get("b") ?? "", 2); return k ? await ballotPage(k, here) : show(null, h("h1", {}, "This link isn't complete"), h("p", {}, "A piece of it is missing. Copy the whole link, or scan the code again.")); }
    if (at.has("v")) return await votePage(/^\d{1,15}$/.test(at.get("v")) ? Number(at.get("v")) : 0, here);
    await hostPage(here);
  } catch (e) { console.error(e); if (here()) broken(); }
}
addEventListener("hashchange", () => { route(); page.focus(); scrollTo(0, 0); });
route();
