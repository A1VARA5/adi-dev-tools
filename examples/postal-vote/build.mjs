// Compiles the contract into public/contract.js and refreshes the two libraries the page uses.
import { copyFileSync, writeFileSync } from "node:fs";
import { compile } from "./compile.mjs";
const at = (f) => new URL(f, import.meta.url);
const { abi, bytecode } = compile("PostalVote");
writeFileSync(at("public/contract.js"), `// Made by build.mjs from contracts/PostalVote.sol\nexport const ABI = ${JSON.stringify(abi)};\nexport const BYTECODE = "${bytecode}";\n`);
copyFileSync(at("node_modules/ethers/dist/ethers.min.js"), at("public/lib/ethers.js"));
copyFileSync(at("node_modules/qrcode-generator/dist/qrcode.mjs"), at("public/lib/qrcode.js"));
