// Runs every hour on GitHub. Opens an issue when ADI's bridge breaks, closes it when it works again.
import { pathToFileURL } from "node:url";
const API = process.env.BRIDGE_API ?? "https://ship-or-wait.vercel.app/bridge", PAGE = "https://adi-bridge-watch.vercel.app", LABEL = "bridge-watch";

/** What to do, from what the bridge looks like and if there's an open report already. */
export function decide(now, reported) {
  const d = now?.deposits, w = now?.withdrawals;
  if (!["failing", "stuck", "mixed", "working", "quiet"].includes(d?.state) || !["working", "late"].includes(w?.state)) throw new Error("I don't understand the answer: " + JSON.stringify(now).slice(0, 200));
  const wrong = [];
  if (d.state === "failing" && d.inARow > 1) wrong.push(`The last ${d.inARow} deposits to ADI Chain failed. ${d.lastWorked ? `The last one that worked was on ${d.lastWorked.slice(0, 10)}.` : `None worked in the last ${now.days ?? 14} days.`}`);
  if (d.state === "stuck") wrong.push("A deposit left Ethereum and didn't arrive on ADI Chain.");
  if (w.state === "late") wrong.push(`ADI hasn't proven anything to Ethereum for ${Math.floor(w.minutes / 60)} hours, so withdrawals are waiting.`);
  if (wrong.length) return { act: reported ? "nothing" : "open", text: wrong.join("\n\n") };
  if (reported && d.state === "working") return { act: "close", text: "Working again. The last deposits arrived and withdrawals are getting proven." };
  return { act: "nothing", text: `deposits ${d.state}, withdrawals ${w.state}` };
}

async function json(url, options) {
  const r = await fetch(url, { signal: AbortSignal.timeout(30_000), ...options });
  if (!r.ok) throw new Error(`${new URL(url).host} said ${r.status}`);
  return r.json();
}
async function patient(url) {
  for (let i = 1; ; i++) try { return await json(url); } catch (e) { if (i === 3) throw e; await new Promise((ok) => setTimeout(ok, 20_000)); }
}

async function main() {
  const { GITHUB_REPOSITORY: repo, GITHUB_TOKEN: token, TELEGRAM_TOKEN: bot, TELEGRAM_CHAT: chat } = process.env;
  const now = await patient(API);
  if (!repo || !token) return console.log("Dry run:", decide(now, false));
  const github = (path, method = "GET", body) => json(`https://api.github.com/repos/${repo}${path}`, { method, headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" }, body: body && JSON.stringify(body) });
  const [open] = await github(`/issues?state=open&labels=${LABEL}`);
  const { act, text } = decide(now, Boolean(open));
  console.log(act, text);
  if (act === "nothing") return;
  if (act === "open") await github("/issues", "POST", { title: "ADI's bridge has a problem", labels: [LABEL], body: `${text}\n\nLive: ${PAGE}\n\nThis closes by itself when it works again.` });
  else { await github(`/issues/${open.number}/comments`, "POST", { body: text }); await github(`/issues/${open.number}`, "PATCH", { state: "closed" }); }
  if (!bot || !chat) return console.log("No Telegram set up, only the issue.");
  // The address has the bot's key in it, so never let an error print it.
  const sent = await fetch(`https://api.telegram.org/bot${bot}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: chat, text: `ADI's bridge: ${text}\n\n${PAGE}` }), signal: AbortSignal.timeout(30_000) }).catch(() => null);
  if (!sent?.ok) throw new Error(`Telegram didn't take the message (${sent?.status ?? "no answer"})`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
