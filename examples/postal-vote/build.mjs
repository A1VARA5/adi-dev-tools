// Compiles the contracts and puts everything the page needs into public/. It downloads nothing except Semaphore's two
// proof files, and those have to match the fingerprints below.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { compile } from "./compile.mjs";
const at = (f) => fileURLToPath(new URL(f, import.meta.url));

const c = compile(), errors = [...c.Semaphore.abi, ...c.PoseidonT3.abi].filter((x) => x.type === "error");
writeFileSync(at("public/contract.js"), `// Made by build.mjs from contracts/PostalVote.sol\nexport const ABI = ${JSON.stringify([...c.PostalVote.abi, ...errors])};\n`);
writeFileSync(at("public/bytecode.js"), `// Made by build.mjs. Only deploy.html needs this\nexport default ${JSON.stringify(Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.bytecode])))};\n`);

copyFileSync(at("node_modules/ethers/dist/ethers.min.js"), at("public/lib/ethers.js"));
copyFileSync(at("node_modules/qrcode-generator/dist/qrcode.mjs"), at("public/lib/qrcode.js"));

const page = { bundle: true, format: "esm", platform: "browser", target: "es2022", minify: true, legalComments: "inline", logLevel: "error" };
// snarkjs is GPL-3.0, so it stays in a file of its own next to its licence.
await build({ ...page, entryPoints: [at("node_modules/snarkjs/build/browser.esm.js")], outfile: at("public/lib/snarkjs.js") });
copyFileSync(at("node_modules/snarkjs/COPYING"), at("public/lib/snarkjs.COPYING.txt"));
await build({
  ...page, outfile: at("public/lib/semaphore.js"),
  stdin: { resolveDir: at("."), contents: `export { Identity } from "@semaphore-protocol/identity"; export { Group } from "@semaphore-protocol/group"; export { generateProof } from "@semaphore-protocol/proof"; export { poseidon2 } from "poseidon-lite/poseidon2";` },
  plugins: [{ name: "ours", setup(b) {
    b.onResolve({ filter: /^ethers(\/|$)/ }, () => ({ path: "./ethers.js", external: true }));
    // One thread, because the page's rules don't allow the workers snarkjs makes up at runtime.
    b.onResolve({ filter: /^snarkjs$/ }, () => ({ path: "snarkjs", namespace: "ours" }));
    b.onResolve({ filter: /^\.\/snarkjs\.js$/ }, () => ({ path: "./snarkjs.js", external: true }));
    b.onLoad({ filter: /.*/, namespace: "ours" }, () => ({ contents: `export const groth16 = { fullProve: async (input, wasm, zkey) => (await import("./snarkjs.js")).groth16.fullProve(input, wasm, zkey, undefined, undefined, { singleThread: true }) };` }));
  } }],
});

const FILES = { "semaphore-8.wasm": "4edc07444a1d48d09014c963e315d3351b6e12838d83fcb1962071614b1c94b9", "semaphore-8.zkey": "d02521afe7133a97421244374d4bc005c1ebd7d7cf7c51e88b7e99fdaf183146" };
for (const [name, print] of Object.entries(FILES)) {
  const file = at(`public/lib/${name}`);
  if (!existsSync(file)) {
    const r = await fetch(`https://unpkg.com/@zk-kit/semaphore-artifacts@4.13.0/${name}`);
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  }
  if (createHash("sha256").update(readFileSync(file)).digest("hex") !== print) throw new Error(`${name} isn't the file I checked`);
}
