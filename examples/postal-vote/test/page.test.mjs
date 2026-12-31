// Opens the real page in Chrome, on the demo's own chain. Needs Chrome on this computer.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createData } from "../public/vote.js";
import { serve } from "../serve.mjs";

let chrome, site;
before(async () => { chrome = await chromium.launch({ channel: "chrome" }); site = await serve({ demo: true, port: 0, finalAfter: 1 }); });
after(async () => { await chrome.close(); site.close(); });

/** `wallet(request, method, params)` can change what the play wallet does. */
async function open(at = "/", { wallet, context, clock } = {}) {
  const c = context ?? (await chrome.newContext()), p = await c.newPage();
  p.setDefaultTimeout(15_000);
  if (wallet) await p.addInitScript(`let real;Object.defineProperty(window,"ethereum",{get:()=>real&&{request:(q)=>(${wallet})(real.request,q)},set:(v)=>{real=v}});`);
  if (clock) await p.clock.setFixedTime(clock);
  await p.goto(site.url + at);
  return p;
}
async function make(p, question = "Lunch?", n = 2) {
  await p.fill("[name=question]", question);
  await p.locator("[name=option]").nth(0).fill("Soup"); await p.locator("[name=option]").nth(1).fill("Pizza");
  await p.fill("[name=n]", String(n)); await p.click("text=Pay the postage");
}
const links = async (p) => { await p.waitForSelector(".links"); return (await p.locator(".links code").allInnerTexts()).map((l) => l.slice(site.url.length)); };
const saved = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("postal-vote") ?? "[]"));
const enter = async (p) => { await p.click("text=Join the vote"); await p.waitForSelector("text=/You're in|Put your cross/"); };
const vote = async (p, i) => { await p.locator(".opt").nth(i).click(); await p.click("text=Post my vote"); };
/** A vote where two people joined, each in their own browser. */
async function ready(question) {
  const host = await open(); await make(host, question);
  const all = await links(host), people = [];
  for (const l of all) { const p = await open(l); await enter(p); people.push(p); }
  for (const p of people) { await p.reload(); await p.waitForSelector(".opt"); }
  return { host, all, people };
}

test("make a vote, join, vote, and find everything again later", async () => {
  const host = await open(); await make(host, "Lunch <img src=x onerror=alert(1)>?");
  const [one, two] = await links(host), a = await open(one), b = await open(two);
  await a.waitForSelector("text=Join the vote");
  assert.equal(await a.locator("img").count(), 0, "the question stays text");
  await enter(a);
  assert.match(await a.locator(".head").innerText(), /1 of 2 people joined/);
  assert.match(a.url(), /#s=[\w-]{86}\.\d+$/, "the address is the private link now");
  await enter(b); await a.reload(); await a.waitForSelector(".opt");
  await vote(a, 1); await a.waitForSelector(".mark");
  assert.match(await a.locator(".head").innerText(), /voted for Pizza/);
  await a.waitForSelector("text=Final on Ethereum", { state: "attached", timeout: 25_000 });
  const again = await open("/", { context: host.context() });
  await again.click("a:has-text('Lunch')");
  assert.equal((await links(again))[0], one);
  assert.match(await again.locator(".head").innerText(), /1 of the 2 people who joined have voted/);
  // The first link still works in the browser where you joined, and nowhere else.
  const back = await open(one, { context: a.context() }); await back.waitForSelector("text=/voted for Pizza/");
  const other = await open(one); await other.waitForSelector("text=/already joined, but not in this browser/");
});
test("the result stays hidden until everybody voted, and then it says who won", async () => {
  const { host, people: [a, b] } = await ready("Secret?");
  await vote(a, 1); await a.waitForSelector(".mark");
  await host.reload(); await links(host);
  for (const p of [a, host]) { assert.match(await p.locator("main").innerText(), /result stays hidden/); assert.equal(await p.locator(".count").count(), 0); }
  assert.match(await host.locator(".head").innerText(), /1 of the 2 people who joined have voted/);
  await vote(b, 1); await b.waitForSelector(".count");
  assert.match(await b.locator("main").innerText(), /Pizza won with 2 of 2 votes/);
  await a.waitForSelector(".count", { timeout: 25_000 });
  await host.reload(); await host.waitForSelector(".count");
  assert.match(await host.locator(".head").innerText(), /Everybody voted/); assert.doesNotMatch(await host.locator(".head").innerText(), /open/i);
});
test("the private link votes in another browser, and the same person can't vote again there", async () => {
  const { people: [a] } = await ready("Move?"), phone = await open(a.url().slice(site.url.length));
  await vote(phone, 0); await phone.waitForSelector(".mark");
  await vote(a, 1); await a.waitForSelector(".mark");
  assert.match(await a.locator(".head").innerText(), /voted for Soup/);
});
test("the voting page never asks ADI about your ballot", async () => {
  const { all, people: [a] } = await ready("Quiet?"), { addressOf, unpack } = await import("../public/vote.js"), me = addressOf(unpack(all[0].slice(4), 2)[0]).slice(2).toLowerCase();
  const said = []; a.on("request", (q) => said.push(q.url() + (q.postData() ?? "")));
  await a.reload(); await vote(a, 1); await a.waitForSelector(".mark");
  assert.ok(said.length > 3);
  assert.ok(!said.join("\n").toLowerCase().includes(me));
});
test("lost wallet answer, then no to the second try: the links stay", async () => {
  const wallet = `async(r,q)=>{if(q.method!=="eth_sendTransaction")return r(q);window.n=(window.n??0)+1;if(n>1)throw Object.assign(new Error("no"),{code:4001});window.late=()=>r(q);throw Object.assign(new Error("Failed to fetch"),{code:-32603})}`;
  const p = await open("/", { wallet }); await p.clock.install(); await make(p, "Lost?");
  for (let i = 0; i < 60 && !(await p.locator("text=Send the same one again").count()); i++) { await p.clock.runFor(2000); await new Promise((r) => setTimeout(r, 20)); }
  await p.click("text=Send the same one again"); await p.waitForSelector("text=/said no in your wallet/i");
  assert.equal((await saved(p)).length, 1);
  await p.evaluate(() => late());
  const later = await open("/", { context: p.context() });
  await later.click("text=Check again"); await later.locator("section > .btns button").first().click();
  assert.equal((await links(later)).length, 2);
});
test("the same link in two tabs keeps the secret that joined", async () => {
  const host = await open(); await make(host, "Tabs?"); const [one] = await links(host), a = await open(one), b = await open(one, { context: a.context() });
  await a.waitForSelector("text=Join the vote"); await b.waitForSelector("text=Join the vote");
  await enter(a); const { url } = { url: a.url() }; await a.close();
  await b.click("text=Join the vote"); await b.waitForSelector("text=You're in");
  assert.equal(b.url(), url);
});
test("another account in the wallet for the second try: the first vote is still yours", async () => {
  const other = await site.play.people[2].getAddress();
  const wallet = `async(r,q)=>{if(q.method==="eth_requestAccounts"&&window.n)return[${JSON.stringify(other)}];if(q.method!=="eth_sendTransaction")return r(q);window.n=(window.n??0)+1;if(n>1)throw Object.assign(new Error("no"),{code:4001});window.late=()=>r(q);throw Object.assign(new Error("Failed to fetch"),{code:-32603})}`;
  const p = await open("/", { wallet }); await p.clock.install(); await make(p, "Whose?");
  for (let i = 0; i < 60 && !(await p.locator("text=Send the same one again").count()); i++) { await p.clock.runFor(2000); await new Promise((r) => setTimeout(r, 20)); }
  await p.click("text=Send the same one again"); await p.waitForSelector("text=/said no in your wallet/i");
  await p.evaluate(() => late());
  const later = await open("/", { context: p.context() });
  await later.click("text=Check again"); await later.locator("section > .btns button").first().click();
  assert.equal((await links(later)).length, 2);
});
test("deploying: a lost answer is found again, and it never pays a second time without asking", async () => {
  // The third one gets sent, but its answer is lost. The fourth never leaves the wallet.
  const wallet = `async(r,q)=>{if(q.method!=="eth_sendTransaction")return r(q);window.n=(window.n??0)+1;if(n===3){await r(q);throw new Error("lost")}if(n===4)throw new Error("lost");return r(q)}`;
  const p = await open("/deploy.html", { wallet }), out = p.locator("#out");
  await p.click("#go"); await p.waitForSelector("text=/don't know if Semaphore was sent/");
  await p.click("#go"); await p.waitForSelector("text=/don't know if PostalVote was sent/");
  assert.equal(await p.evaluate(() => n), 4, "Semaphore wasn't sent twice");
  await p.click("#go"); await p.waitForSelector("text=/pay a second time/"); assert.equal(await p.evaluate(() => n), 4);
  await p.click("#go"); await p.waitForSelector("text=/^Done/");
  const at = (await out.innerText()).match(/0x[0-9a-fA-F]{40}/)[0];
  assert.notEqual(await site.play.eth.getCode(at), "0x");
  await p.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.includes("deploy")), s = JSON.parse(localStorage[k]); s.PostalVote.of = "older"; localStorage[k] = JSON.stringify(s); });
  await p.reload(); await p.click("#go"); await p.waitForFunction((a) => /^Done/.test(document.getElementById("out").textContent) && !document.getElementById("out").textContent.includes(a), at);
});
test("a plain no in the wallet leaves nothing behind", async () => {
  const p = await open("/", { wallet: `async(r,q)=>{if(q.method==="eth_sendTransaction")throw Object.assign(new Error("no"),{code:4001});return r(q)}` });
  await make(p); await p.waitForSelector("text=/said no in your wallet/i");
  assert.equal((await saved(p)).length, 0);
});
test("a wallet that stays on another chain sends nothing", async () => {
  const p = await open("/", { wallet: `async(r,q)=>{(window.asked??=[]).push(q.method);if(q.method==="eth_chainId")return"0x1";if(q.method.startsWith("wallet_"))return null;return r(q)}` });
  await make(p); await p.waitForSelector("text=/sent nothing/");
  assert.ok(!(await p.evaluate(() => asked)).includes("eth_sendTransaction"));
});
test("counted, and then ADI stops answering: it never says nothing was sent", async () => {
  const { people: [p] } = await ready("Down?");
  let sent = false; p.on("request", (q) => { if (q.postData()?.includes("eth_sendRawTransaction")) sent = true; });
  await p.route("**/rpc", (route) => (sent && !route.request().postData().includes("eth_sendRawTransaction") ? route.abort() : route.continue()));
  await p.clock.install(); await vote(p, 1);
  for (let i = 0; i < 90 && !(await p.locator(".say.bad").count()); i++) { await p.clock.runFor(2000); await new Promise((r) => setTimeout(r, 50)); }
  assert.match(await p.locator(".say.bad").innerText(), /don't know if your vote arrived/);
  await p.unroute("**/rpc"); await p.reload(); await p.waitForSelector("text=/voted for Pizza/");
});
test("somebody else joined with your link: you hear it", async () => {
  const host = await open(); await make(host, "Mine too?"); const [one] = await links(host), slow = await open(one), quick = await open(one);
  await slow.waitForSelector("text=Join the vote"); await enter(quick);
  await slow.click("text=Join the vote"); await slow.waitForSelector("text=/Somebody already joined/");
});
test("a stranger who takes your ballot first can't pass their vote off as yours", async () => {
  const { play } = site, stranger = play.people[3];
  const wallet = `async(r,q)=>{if(q.method==="eth_sendTransaction"){await steal(q.params[0].data)}return r(q)}`;
  const c = await chrome.newContext(); await c.exposeFunction("steal", async () => {
    const [d] = await saved(p);
    await (await stranger.sendTransaction({ to: play.contract, data: createData({ ...d, question: "Stolen", stamp: 1n, postage: 1n }), value: BigInt(d.keys.length * 2 + 4) })).wait();
  });
  const p = await open("/", { wallet, context: c }); await make(p, "Mine?");
  await p.waitForSelector("text=/postage came back|contract said no|execution reverted/i");
  assert.equal(await p.locator(".links").count(), 0);
});
test("old links from another chain never show up under a new vote", async () => {
  const host = await open(); await make(host, "Fresh?"); const real = await links(host), id = Number(new URL(host.url()).hash.slice(3));
  await host.evaluate((i) => { const all = JSON.parse(localStorage.getItem("postal-vote")); const old = { ...all[0], id: i, question: "Old", keys: ["0x" + "11".repeat(32)] }; localStorage.setItem("postal-vote", JSON.stringify([old, ...all, { ...old, keys: ["0x" + "12".repeat(32)] }])); }, id);
  await host.reload();
  assert.deepEqual(await links(host), real);
});
test("a slow answer never shows another ballot under this link", async () => {
  const host = await open(); await make(host); const [one, two] = await links(host), p = await open("/#v=9999");
  await p.waitForSelector("text=no vote with that number");
  let first = true;
  await p.route("**/rpc", async (route) => { if (first) { first = false; await new Promise((r) => setTimeout(r, 900)); } await route.continue(); });
  await p.evaluate((h) => (location.hash = h), one.slice(1)); await p.waitForTimeout(100); await p.evaluate((h) => (location.hash = h), two.slice(1));
  await p.waitForTimeout(1500);
  await p.click("text=Join the vote"); await p.waitForSelector("text=You're in");
  await host.reload(); await links(host);
  assert.deepEqual(await host.locator(".papers b").allInnerTexts(), ["Not yet", "Joined"]);
});
test("a computer with the wrong time can still join", async () => {
  const host = await open(); await make(host); const [one] = await links(host);
  const p = await open(one, { clock: Date.now() + 10 * 86_400_000 });
  await enter(p);
});
test("printing shows the ballots and nothing else", async () => {
  const p = await open(); await make(p, "Paper?", 3); await links(p);
  await p.evaluate(() => { window.print = () => {}; }); await p.click("text=Print with QR codes"); await p.emulateMedia({ media: "print" });
  assert.equal(await p.locator(".cut:visible").count(), 3); assert.equal(await p.locator(".cut svg:visible").count(), 3);
  assert.equal(await p.locator("main:visible, header:visible").count(), 0);
});
test("made up vote numbers and addresses", async () => {
  for (const v of ["1.5", "1e30", "-1", "x"]) { const p = await open(`/#v=${v}`); await p.waitForSelector("text=no vote with that number"); await p.close(); }
  const { hostname, port } = new URL(site.url), { request } = await import("node:http");
  assert.equal(await new Promise((ok, no) => request({ hostname, port, path: "//" }, (r) => ok(r.statusCode)).on("error", no).end()), 404);
});
test("at the deadline the result comes out even when somebody didn't vote", async () => {
  const { host, people: [a] } = await ready("Late?");
  await vote(a, 0); await a.waitForSelector(".mark");
  await host.evaluate(() => fetch("/rpc", { method: "POST", body: JSON.stringify([{ id: 1, method: "evm_increaseTime", params: [90_000] }, { id: 2, method: "evm_mine", params: [] }]) }));
  await host.reload(); await host.waitForSelector(".count");
  assert.match(await host.locator("main").innerText(), /Soup won with 1 of 1 vote\./);
});
