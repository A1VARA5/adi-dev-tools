#!/usr/bin/env node
import { examine } from "../index.mjs";

const args = process.argv.slice(2), json = args.includes("--json"), dir = args.find((a) => !a.startsWith("-")) ?? ".";
if (args.includes("--help") || args.includes("-h")) {
  console.log("adi-doctor [folder] [--json]\n\nReads your project and tells you what will hurt on ADI. It changes nothing and sends nothing anywhere.\nA line with adi-doctor-ignore in it gets skipped.");
  process.exit(0);
}
let r;
try { r = examine(dir); } catch (e) { console.error(`I couldn't read ${dir}: ${e.message}`); process.exit(2); }
const fixes = r.found.filter((f) => f.level === "fix").length;
if (json) console.log(JSON.stringify(r, null, 2));
else {
  for (const f of r.found) console.log(`${f.level === "fix" ? "FIX " : "LOOK"}  ${f.file}${f.line ? `:${f.line}` : ""}\n      ${f.problem}\n      ${f.fix}\n`);
  if (!r.files) console.log("I found nothing I can read in there. Is it the right folder?");
  else {
    if (!r.usesAdi) console.log("I don't see ADI in this project, so I only looked for leaking keys.");
    console.log(r.found.length ? `${fixes} to fix, ${r.found.length - fixes} to look at, in ${r.files} files.` : `Nothing found in ${r.files} files. That's no promise, I only know the mistakes I know.`);
  }
}
process.exitCode = fixes ? 1 : 0;
