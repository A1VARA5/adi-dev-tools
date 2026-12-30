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
  p.setDefaultTimeout(8000);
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
const vote = async (p, i) => { await p.locator(".opt").nth(i).click(); await p.click("text=Post my vote"); };

test("make a vote, vote with a link, and find both again later", async () => {
  const host = await open(); await make(host, "Lunch <img src=x onerror=alert(1)>?");
  const [one] = await links(host), voter = await open(one);
  await voter.waitForSelector(".opt");
  assert.equal(await voter.locator("img").count(), 1, "only the stamp, the question stays text");
  await vote(voter, 1); await voter.waitForSelector(".mark");
  assert.match(await voter.locator(".head").innerText(), /voted for Pizza/);
  const again = await open("/", { context: host.context() });
  await again.click("a:has-text('Lunch')");
  assert.equal((await links(again))[0], one);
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
test("counted, and then ADI stops answering: it still says counted", async () => {
  const host = await open(); await make(host); const [one] = await links(host), p = await open(one);
  let dead = false;
  await p.route("**/rpc", async (route) => {
    if (dead) return route.abort();
    const r = await route.fetch(), text = await r.text();
    if (route.request().postData().includes("eth_call") && /0{63}2/.test(text) && sent) dead = true;
    await route.fulfill({ response: r, body: text });
  });
  let sent = false; p.on("request", (q) => { if (q.postData()?.includes("eth_sendRawTransaction")) sent = true; });
  await vote(p, 1); await p.waitForSelector(".mark");
  assert.match(await p.locator(".head").innerText(), /voted for Pizza/);
});
test("somebody else with your link was faster: you hear what the ballot voted", async () => {
  const host = await open(); await make(host); const [one] = await links(host), slow = await open(one), quick = await open(one);
  await slow.route("**/rpc", async (route) => {
    if (route.request().postData().includes("eth_sendRawTransaction") && !(await quick.locator(".mark").count())) { await vote(quick, 0); await quick.waitForSelector(".mark"); }
    await route.continue();
  });
  await vote(slow, 1); await slow.waitForSelector(".mark");
  assert.match(await slow.locator(".head").innerText(), /voted for Soup[^]*Wasn't that you/);
});
test("a stranger who takes your ballot first can't pass their vote off as yours", async () => {
  const { play } = site, stranger = play.people[3];
  const wallet = `async(r,q)=>{if(q.method==="eth_sendTransaction"){await steal(q.params[0].data)}return r(q)}`;
  const c = await chrome.newContext(); await c.exposeFunction("steal", async () => {
    const [d] = await saved(p);
    await (await stranger.sendTransaction({ to: play.contract, data: createData({ ...d, question: "Stolen", keys: d.keys.slice(0, 1) }), value: 1n })).wait();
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
  assert.match(await p.locator(".head").innerText(), /ballot 2 of 2/);
});
test("a computer with the wrong time can still vote", async () => {
  const host = await open(); await make(host); const [one] = await links(host);
  const p = await open(one, { clock: Date.now() + 10 * 86_400_000 });
  await p.waitForSelector("text=Post my vote");
});
test("made up vote numbers and addresses", async () => {
  for (const v of ["1.5", "1e30", "-1", "x"]) { const p = await open(`/#v=${v}`); await p.waitForSelector("text=no vote with that number"); await p.close(); }
  const { hostname, port } = new URL(site.url), { request } = await import("node:http");
  assert.equal(await new Promise((ok, no) => request({ hostname, port, path: "//" }, (r) => ok(r.statusCode)).on("error", no).end()), 404);
});
