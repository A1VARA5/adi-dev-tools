# Ship or Wait

An AI agent for ADI that answers one question: did I really get paid?

Use it here: https://ship-or-wait.vercel.app

It's agent 0, the first one on ADI's ERC-8004 registry. [Here's the transaction](https://explorer.adifoundation.ai/tx/0x83223f785f36bd3b5a31cbfbc5e7fb20898100d191a4cb1fa4c1ca325a9a8dbc).

You give it a transaction, the address that should've been paid and the amount. It answers:

| | |
|---|---|
| `ship` | final on Ethereum, and the right address got at least that much |
| `wait` | everything's right so far, but it isn't final |
| `no` | I saw it and it's bad: it failed, went to somebody else, was too little, the wrong token, or it's testnet money |
| `final_but_unchecked` | final, but you didn't say who should've been paid what |
| `unknown` | it couldn't check, or ADI's node doesn't know the transaction yet, so treat it like wait |

You also get `from` and `at`, the wallet that paid and when. Everybody can see payments on a chain, so somebody could show you a payment another customer made, or one from last week. Check both before you ship.

## Where's my ADI?

The bridge said failed, or nothing arrived? Paste the transaction or your wallet: https://ship-or-wait.vercel.app/where

It follows the money both ways and tells you which wallet it's in and what to do next. I built it after the bridge told me "failed" while [my ADI was already on ADI Chain](https://explorer.adifoundation.ai/tx/0x4272df5a6fcf208296f5aa826749113d4d8f72890bcee60486b07410ff7644cd). If the last step fails, the ADI goes to the refund wallet, which isn't always the one you wanted to send it to. It says that too.

With a wallet it also looks for ADI you took off the chain and never claimed on Ethereum. The bridge doesn't pay that out by itself.

The list of everybody's unclaimed ADI is at `GET /forgotten`, with the call that pays each one out. `GET /bridge` says if the bridge works right now and what happened to every deposit in the last 14 days. [Bridge Watch](../bridge-watch) uses both.

## Give it to your agent

It's an MCP server with two tools, `check_payment` and `where_is_my_adi`. No key, no signup, they only read.

```json
{
  "mcpServers": {
    "ship-or-wait": { "type": "http", "url": "https://ship-or-wait.vercel.app/mcp" }
  }
}
```

Or from any code:

```bash
curl "https://ship-or-wait.vercel.app/check?tx=0x26e04da7641cb7045b3c9c5311f739393fb0239f1ba3562d8bed75092ba721ab&to=0xd28b8295cd57f205e4d080ff4c6d23c06a9eee3a&amount=4.5454"
```

It checks USDC on mainnet unless you add `token=0x...` or `token=ADI`.

```bash
curl "https://ship-or-wait.vercel.app/find?q=0xc727741103fceaed79631035f587676e6c3299e70988434f357155dd52d26c84"
```

That one takes a transaction from Ethereum or ADI, or a wallet.

## What it can't do

- Final here means the proof is on Ethereum. Ethereum itself needs some minutes more to be completely sure about its own block, so for a really big payment also wait until ADI's `finalized` block has passed it.
- It can't remember. One transaction pays for one order, so save the hashes you've already used.
- It can't tell you if some other token is worth anything.
- For plain ADI it only sees money sent straight to the address, not through a contract.
- With a wallet it finds unclaimed ADI, not other tokens. For those, paste the withdrawal's transaction.
- It can't find a deposit from a wallet alone, it needs the transaction.
- It trusts public nodes for ADI and Ethereum, and nobody has audited it.

## Run your own

```bash
npm install
npm test
npx vercel deploy
```

The logic is in [`lib/check.mjs`](lib/check.mjs), [`lib/where.mjs`](lib/where.mjs), [`lib/bridge.mjs`](lib/bridge.mjs) and [`lib/forgotten.mjs`](lib/forgotten.mjs). The agent's own file is [`public/agent.json`](public/agent.json), registered with [first-agent](../../examples/first-agent).

Cat: [Sleeping Cat](https://clevelandart.org/art/1964.255), Cleveland Museum of Art, CC0. Made by MANIFESTA, not by the ADI Foundation.
