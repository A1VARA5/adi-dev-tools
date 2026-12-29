const $ = (id) => document.getElementById(id);
const GOOD = ["arrived", "back_on_ethereum"], BAD = ["needs_help"];
const p = (text, cls) => { const e = document.createElement("p"); e.textContent = text; if (cls) e.className = cls; return e; };

function show(a) {
  const h = document.createElement("h2");
  h.textContent = a.title;
  const parts = [h, p(a.why)];
  if (a.next?.length) {
    const ul = document.createElement("ul");
    for (const n of a.next) { const li = document.createElement("li"); li.textContent = n; ul.append(li); }
    parts.push(ul);
  }
  if (a.answer === "claim_it") { const w = document.createElement("p"), l = document.createElement("a"); l.href = "https://adi-bridge-watch.vercel.app"; l.rel = "noreferrer"; l.textContent = "Or claim it on Bridge Watch"; w.append(l); parts.push(w); }
  if (a.explorer) { const w = document.createElement("p"), l = document.createElement("a"); l.href = a.explorer; l.rel = "noreferrer"; l.textContent = "See it in the explorer"; w.append(l); parts.push(w); }
  $("out").className = GOOD.includes(a.answer) ? "ship" : BAD.includes(a.answer) ? "no" : "wait";
  $("out").replaceChildren(...parts);
}

let run = 0;
async function find() {
  const mine = ++run;
  $("go").disabled = true;
  $("out").className = "";
  $("out").replaceChildren(p("Looking on both sides...", "soft"));
  let a;
  try {
    const r = await fetch(`/find?q=${encodeURIComponent($("q").value.trim())}`);
    if (!r.ok) throw new Error();
    a = await r.json();
  } catch { a = { answer: "unknown", title: "I couldn't check.", why: "I can't reach my own server. That says nothing about your money, try again in a minute." }; }
  if (mine !== run) return;
  show(a);
  $("go").disabled = false;
}
$("f").addEventListener("submit", (e) => { e.preventDefault(); find(); });
$("example").addEventListener("click", () => { $("q").value = "0xc727741103fceaed79631035f587676e6c3299e70988434f357155dd52d26c84"; find(); });
