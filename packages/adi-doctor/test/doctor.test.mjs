import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { examine } from "../index.mjs";

const KEY = "0x" + "4c".repeat(31) + "9f";
const BIN = new URL("../bin/adi-doctor.mjs", import.meta.url);
function project(files, git = false) {
  const dir = mkdtempSync(join(tmpdir(), "doctor-"));
  for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text); }
  if (git) { execFileSync("git", ["init", "-q"], { cwd: dir }); if (git === "add") execFileSync("git", ["-c", "core.autocrlf=false", "add", "-A", "-f"], { cwd: dir, stdio: "ignore" }); }
  return dir;
}
const rules = (files, git) => { const d = project(files, git); try { return examine(d).found.map((f) => `${f.rule}:${f.file}:${f.line ?? ""}`); } finally { rmSync(d, { recursive: true, force: true }); } };

test("a healthy project gets nothing", () => {
  assert.deepEqual(rules({
    ".gitignore": "node_modules\n.env\n", ".env": `PRIVATE_KEY=${KEY}\n`, ".env.example": "PRIVATE_KEY=\n",
    "hardhat.config.ts": 'export default { networks: { adi: { url: "https://rpc.adifoundation.ai", chainId: 36900, accounts: [process.env.PRIVATE_KEY] }, test: { url: "https://rpc.ab.testnet.adifoundation.ai", chainId: 99999 } } }',
    "pay.js": 'const r = await tx.wait();\nif (!(await isFinal(rpc, tx.hash))) return;\n',
    "hash.js": `const EXAMPLE_TX = "${KEY}";\n`, "node_modules/x/index.js": `const privateKey = "${KEY}"`,
  }, true), []);
});

test("keys", () => {
  assert.deepEqual(rules({ "a.js": `\nconst privateKey = "${KEY}";` }), ["key-in-code:a.js:2"]);
  assert.deepEqual(rules({ "run.sh": `cast send --private-key ${KEY}` }), ["key-in-code:run.sh:1"]);
  assert.deepEqual(rules({ ".env": `PRIVATE_KEY=${KEY}` }), ["env-not-ignored:.env:"]);
  assert.deepEqual(rules({ ".env": `PRIVATE_KEY=${KEY}` }, true), ["env-not-ignored:.env:"]);
  assert.deepEqual(rules({ ".gitignore": ".env", ".env": `PRIVATE_KEY=${KEY}` }, "add"), ["env-in-git:.env:"], "ignored too late, it's already in git");
  assert.deepEqual(rules({ ".env": "RPC=https://rpc.adifoundation.ai\nPRIVATE_KEY=\n" }), [], "no secret in it");
  assert.deepEqual(rules({ "t.js": 'const privateKey = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"' }), [], "Hardhat's public key isn't a secret");
});

test("it never prints the key", () => {
  const d = project({ "a.js": `const privateKey = "${KEY}";`, ".env": `PRIVATE_KEY=${KEY}` });
  for (const args of [[], ["--json"]]) { const r = spawnSync(process.execPath, [BIN.pathname.replace(/^\/([A-Z]:)/i, "$1").replace(/%20/g, " "), d, ...args], { encoding: "utf8" }); assert.equal(r.status, 1, r.stderr); assert.ok(!(r.stdout + r.stderr).includes(KEY.slice(4, 30))); }
  rmSync(d, { recursive: true, force: true });
});

test("networks", () => {
  assert.deepEqual(rules({ "c.js": 'url: "https://rpc.ab.mainnet.adifoundation.ai"' }), ["retired:c.js:1"]);
  assert.deepEqual(rules({ "c.js": '{\n url: "https://rpc.adifoundation.ai",\n chainId: 99999 }' }), ["wrong-chain-id:c.js:3"]);
  assert.deepEqual(rules({ "c.js": '{ chainId: "0x1869F",\n rpcUrls: ["https://rpc.ab.testnet.adifoundation.ai"] }' }), []);
  assert.deepEqual(rules({ "c.js": '{ chainId: "0x9024",\n rpcUrls: ["https://rpc.ab.testnet.adifoundation.ai"] }' }), ["wrong-chain-id:c.js:1"]);
});

test("old values ADI has replaced, wherever they hide", () => {
  const old = "0xFa8B5EA9b8D36A72EB0Ba66cc7aBc83d9dEEC3B8", dead = "https://rpc.testnet.adifoundation.ai";
  assert.deepEqual(rules({ "Pay.sol": `address constant BRIDGE = ${old};` }), ["retired:Pay.sol:1"]);
  assert.deepEqual(rules({ ".env.example": `PRIVATE_KEY=\nRPC=${dead}\n` }), ["retired:.env.example:2"]);
  assert.deepEqual(rules({ ".gitignore": ".env", ".env": `RPC=${dead}\n` }, true), ["retired:.env:1"]);
  assert.deepEqual(rules({ "a.js": `const x = "${old}0000000000000000";` }), [], "part of something longer");
  assert.deepEqual(rules({ "a.js": 'const u = "https://rpc.ab.testnet.adifoundation.ai";' }), []);
  const d = project({ "a.js": `const u = "${dead}";` }), f = examine(d).found[0]; rmSync(d, { recursive: true, force: true });
  assert.match(f.fix, /rpc\.ab\.testnet\.adifoundation\.ai/);
});

test("things that work on Ethereum and bite on ADI", () => {
  const adi = 'const rpc = "https://rpc.adifoundation.ai";\n';
  assert.deepEqual(rules({ "s.js": adi + 'await p.getLogs({ fromBlock: 0, toBlock: "latest" })' }), ["too-many-blocks:s.js:2"]);
  assert.deepEqual(rules({ "s.js": adi + "await c.transfer(a, b, { gasLimit: 100_000 })" }), ["fixed-gas:s.js:2"]);
  assert.deepEqual(rules({ "s.js": adi + "const tx = { customData: { paymasterParams } }" }), ["no-paymaster:s.js:2"]);
  assert.deepEqual(rules({ "s.js": adi + "const r = await tx.wait();\nship(order);" }), ["not-final:s.js:2"]);
  assert.deepEqual(rules({ "s.js": "await c.transfer(a, b, { gasLimit: 100_000 }); await tx.wait()" }), [], "not an ADI project, so none of my business");
  assert.deepEqual(rules({ "s.js": adi + "await c.transfer(a, b, { gasLimit: 100_000 }) // adi-doctor-ignore" }), []);
  assert.deepEqual(rules({ "s.js": adi + "// don't use { gasLimit: 100_000 } here" }), [], "a comment isn't code");
});

test("lib is your code, unless Foundry put it there", () => {
  const bad = `const privateKey = "${KEY}";`;
  assert.deepEqual(rules({ "lib/pay.js": bad }), ["key-in-code:lib/pay.js:1"]);
  assert.deepEqual(rules({ "foundry.toml": "[profile.default]", "lib/forge-std/x.js": bad }), []);
});

test("PK has to be a word of its own", () => {
  assert.deepEqual(rules({ "a.js": `PK = "${KEY}"` }), ["key-in-code:a.js:1"]);
  assert.deepEqual(rules({ "a.js": `const xpk = "${KEY}"` }), []);
});

test("a folder that isn't there is an error, not a clean bill of health", () => {
  const r = spawnSync(process.execPath, [BIN.pathname.replace(/^\/([A-Z]:)/i, "$1").replace(/%20/g, " "), "no-such-folder"], { encoding: "utf8" });
  assert.equal(r.status, 2);
});

test("a key pasted straight into the place that uses it", () => {
  const one = (file, text) => assert.deepEqual(rules({ [file]: text }), [`key-in-code:${file}:1`], text);
  one("hardhat.config.ts", `networks: { adi: { accounts: ["${KEY}"] } }`);
  one("a.js", `const w = new Wallet("${KEY}", provider);`);
  one("b.js", `const w = new ethers.Wallet('${KEY.slice(2)}');`);
  one("c.ts", `const account = privateKeyToAccount("${KEY}");`);
  one("d.ts", `const privateKey: string = "${KEY}";`);
  one("e.ts", `const privateKey = process.env.KEY ?? "${KEY}";`);
  one("Deploy.s.sol", `vm.startBroadcast(${KEY});`);
  assert.deepEqual(rules({ "hardhat.config.ts": `accounts: [\n  process.env.A,\n  "${KEY}",\n]` }), ["key-in-code:hardhat.config.ts:3"], "on its own line");
});

test("a key in a README is just as public", () => {
  assert.deepEqual(rules({ "README.md": `# Deploy\ncast send --private-key ${KEY}` }), ["key-in-code:README.md:2"]);
  assert.deepEqual(rules({ "README.md": "Use https://rpc.testnet.adifoundation.ai and gasLimit: 100000 on 36900" }), [], "only keys, a README can talk about old things");
});

test("seed phrases", () => {
  const words = "ozone drill grab fiber curtain grace pudding thank cruise elder eight picnic";
  assert.deepEqual(rules({ ".env": `MNEMONIC="${words}"` }), ["env-not-ignored:.env:"]);
  assert.deepEqual(rules({ ".env": `SEED_PHRASE=${words}` }), ["env-not-ignored:.env:"]);
  assert.deepEqual(rules({ "a.ts": `accounts: { mnemonic: "${words}" }` }), ["key-in-code:a.ts:1"]);
  assert.deepEqual(rules({ "a.ts": `const w = Wallet.fromPhrase("${words}")` }), ["key-in-code:a.ts:1"]);
  assert.deepEqual(rules({ "a.ts": 'mnemonic: "test test test test test test test test test test test junk"' }), [], "Hardhat's own phrase is public");
  assert.deepEqual(rules({ ".env": 'MNEMONIC="your twelve words go here"' }), [], "not a phrase");
});

test("things that look like keys and aren't", () => {
  for (const ok of [`const accounts = await rpc.send("eth_accounts");\nconst tx = "${KEY}";`, `accounts: [process.env.KEY],\n topics: ["${KEY}"]`, `new Wallet(process.env.KEY); check("${KEY}")`, `getAccount({ hash: "${KEY}" })`, `new Wallet("${KEY}${"ab".repeat(8)}")`])
    assert.deepEqual(rules({ "a.js": ok }), [], ok);
  assert.deepEqual(rules({ "hardhat.config.ts": 'accounts: ["0x2a871d0798f97d79848a013d4936a73bf4cc922c825d33c1cf7073dff6d409c6"]' }), [], "the tenth public Hardhat key");
});

test("an old value hiding behind a default in a compose file", () => {
  assert.deepEqual(rules({ "docker-compose.yml": "  - RPC=${RPC:-rpc.testnet.adifoundation.ai}" }), ["retired:docker-compose.yml:1"]);
  assert.deepEqual(rules({ "a.js": 'const u = "my-rpc.testnet.adifoundation.ai";' }), [], "another name");
});

test("the supplier ADI's main node still uses isn't old", () => {
  assert.deepEqual(rules({ ".env.example": "BYTECODE_SUPPLIER=0x6e369e616dd5a5cb0cd410f541c784033de89042" }), []);
});

test("a raffle on ADI with block.prevrandao always has the same winner", () => {
  const sol = "uint winner = uint(keccak256(abi.encode(block.prevrandao))) % players.length;";
  assert.deepEqual(rules({ "Raffle.sol": sol, "a.js": "const id = 36900;" }), ["not-random:Raffle.sol:1"]);
  assert.deepEqual(rules({ "Raffle.sol": "uint x = block.difficulty;", "a.js": "const id = 36900;" }), ["not-random:Raffle.sol:1"]);
  assert.deepEqual(rules({ "Raffle.sol": sol }), [], "not an ADI project");
});

test("a bridge deposit with the gas limit that stopped working", () => {
  const adi = "const id = 36900;\n";
  assert.deepEqual(rules({ "a.js": adi + "bridge({ l2GasLimit: 300_000n })" }), ["bridge-gas:a.js:2"]);
  assert.deepEqual(rules({ "a.js": adi + "const l2GasLimit = 300000;" }), ["bridge-gas:a.js:2"]);
  assert.deepEqual(rules({ "a.js": adi + "bridge({ l2GasLimit: 1_000_000n })" }), []);
});

const PHRASE12 = "ozone drill grab fiber curtain grace pudding thank cruise elder eight picnic"; // from the public BIP-39 test list
test("the names people really give their keys", () => {
  for (const [name, line] of Object.entries({
    "a.js": `const PRIVATE_KEY_TESTNET = "${KEY}"`, "b.js": `let privateKey1 = '${KEY}'`, "c.js": `const privateKeys = ["${KEY}"]`,
    "d.js": `const privateKey = process.env.X ? process.env.X : "${KEY}"`, "e.js": `PRIVATE_KEY ||= "${KEY}"`, "f.js": `const DEPLOYER_PK = "${KEY}"`,
    "g.py": `Account.from_key("${KEY}")`, "h.sol": `uint256 privateKey = uint256(${KEY});`, "i.sol": `address a = vm.addr(${KEY});`,
    "j.sol": `vm.envOr("PRIVATE_KEY", uint256(${KEY}))`, "k.sol": `vm.startBroadcast(uint256(${KEY}));`,
    "l.md": `| Private key | \`${KEY}\` |`, "m.md": `**Private key:** ${KEY}`, "n.md": `Seed phrase: ${PHRASE12}`,
  })) assert.deepEqual(rules({ [name]: line }), [`key-in-code:${name}:1`], line.replace(KEY, "KEY"));
});
test("PK in .env, and a real key in .env.example", () => {
  for (const n of ["PK", "DEPLOYER_PK", "PK_TESTNET"]) assert.deepEqual(rules({ ".env": `${n}=${KEY}` }), ["env-not-ignored:.env:"], n);
  assert.deepEqual(rules({ ".gitignore": ".env", ".env.example": `RPC=x\nPRIVATE_KEY=${KEY}` }), ["key-in-code:.env.example:2"]);
  assert.deepEqual(rules({ ".env.example": `MNEMONIC="${PHRASE12}"` }), ["key-in-code:.env.example:1"]);
  assert.deepEqual(rules({ ".env.example": `PRIVATE_KEY=0x${"0".repeat(64)}\nPK=0x${"0123456789abcdef".repeat(4)}\nAPI_KEY=your_api_key_goes_here` }), [], "made up ones");
});
test("no 'move your money' for things that aren't a key", () => {
  const list = JSON.stringify({ accounts: [{ txHash: KEY }] });
  for (const [f, text] of Object.entries({ "a.json": list, "b.js": `const privateKeyHash = "${KEY}"`, "c.js": `mnemonic: "${Array(12).fill("word").join(" ")}"`, "d.md": "Seed phrase: write yours down and never show them your twelve words again please", "e.js": `if (privateKey) log(hash, "${KEY}")` }))
    assert.deepEqual(rules({ [f]: text }), [], f);
});
test("bridge gas in every way people write numbers", () => {
  const adi = 'const rpc = "https://rpc.adifoundation.ai"; ';
  for (const bad of ["l2GasLimit: 300_000n", "l2GasLimit: BigInt(300000)", "const l2GasLimit: bigint = 300000n;", "const L2_GAS_LIMIT = 300000n;", "l2GasLimit: 3e5,", "l2GasLimit: 0x493e0,"]) assert.deepEqual(rules({ "a.js": adi + bad }), ["bridge-gas:a.js:1"], bad);
  for (const fine of ["l2GasLimit: 1e6", "l2GasLimit: 0xf4240", "l2GasLimit: 2n * 500_000n", "l2GasLimit: 1_000_000n", "l2GasLimit: limit"]) assert.deepEqual(rules({ "a.js": adi + fine }), [], fine);
});
