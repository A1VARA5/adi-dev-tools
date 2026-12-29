# Ship or Wait

An AI agent for ADI that answers one question: did I really get paid?

Use it here: https://ship-or-wait.vercel.app

It's agent 0, the first one on ADI's ERC-8004 registry. [Here's the transaction](https://explorer.adifoundation.ai/tx/0x83223f785f36bd3b5a31cbfbc5e7fb20898100d191a4cb1fa4c1ca325a9a8dbc).

You give it a transaction, the address that should've been paid and the amount. It answers:

| | |
|---|---|
| `ship` | final on Ethereum, and the right address got at least that much |
| `wait` | everything's right so far, but it isn't final |
| `no` | it failed, went to somebody else, was too little, the wrong token, or it's testnet money |
| `final_but_unchecked` | final, but you didn't say who should've been paid what |
| `unknown` | it couldn't check, so treat it like wait |

## Give it to your agent

It's an MCP server with one tool, `check_payment`. No key, no signup, it only reads.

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

## What it can't do

- It can't remember. One transaction pays for one order, so save the hashes you've already used.
- It can't tell you if some other token is worth anything.
- For plain ADI it only sees money sent straight to the address, not through a contract.
- It trusts ADI's public node, and nobody has audited it.

## Run your own

```bash
npm install
npm test
npx vercel deploy
```

The logic is in [`lib/check.mjs`](lib/check.mjs). The agent's own file is [`public/agent.json`](public/agent.json), registered with [first-agent](../../examples/first-agent).

Cat: [Sleeping Cat](https://clevelandart.org/art/1964.255), Cleveland Museum of Art, CC0. Made by MANIFESTA, not by the ADI Foundation.
