const $ = (id) => document.getElementById(id);
const TITLES = { ship: "Ship.", wait: "Wait.", no: "No.", final_but_unchecked: "Final, but...", unknown: "Don't know." };

function show(kind, title, ...lines) {
  const strong = document.createElement("strong");
  strong.textContent = title;
  $("out").className = kind;
  $("out").replaceChildren(strong, ...lines.filter(Boolean).map((l) => { const p = document.createElement("p"); p.append(l); return p; }));
}

$("f").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = new URLSearchParams([...new FormData($("f"))].map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
  $("go").disabled = true;
  try {
    const r = await fetch(`/check?${q}`);
    if (!r.ok) throw new Error();
    const a = await r.json();
    let link = null;
    if (a.explorer) { link = document.createElement("a"); link.href = a.explorer; link.rel = "noreferrer"; link.textContent = "See it in the explorer"; }
    show({ ship: "ship", no: "no" }[a.answer] ?? "wait", TITLES[a.answer], a.why, a.from ? `Paid by ${a.from.join(", ")}${a.at ? ` on ${new Date(a.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC` : ""}.` : "", a.blocksLeft ? `${a.blocksLeft} blocks left to prove.` : "", link);
  } catch {
    show("wait", "Don't know.", "I couldn't reach my own server. Check your connection and ask again.");
  }
  $("go").disabled = false;
});

$("example").addEventListener("click", () => {
  $("tx").value = "0x26e04da7641cb7045b3c9c5311f739393fb0239f1ba3562d8bed75092ba721ab";
  $("to").value = "0xd28b8295cd57f205e4d080ff4c6d23c06a9eee3a";
  $("amount").value = "4.5454";
  $("token").value = "";
  $("f").requestSubmit();
});
