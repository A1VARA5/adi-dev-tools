# First agent

ADI has a registry for AI agents (ERC-8004). On 29 December 2026 it had zero agents in it, so I used this to register mine, [Ship or Wait](https://ship-or-wait.vercel.app). It's [agent 0](https://explorer.adifoundation.ai/tx/0x83223f785f36bd3b5a31cbfbc5e7fb20898100d191a4cb1fa4c1ca325a9a8dbc). Yours is next.

This checks your agent's file, tries the registration on the real chain without sending it, and tells you the price.

```bash
npm install
# put your agent in agent.json, then:
node agent.mjs check agent.json
node agent.mjs register agent.json
```

```
The file is good.
It works. Right now it would be agent 1 and cost about 0.0786 ADI.
Nothing was sent.
```

That needs no wallet and no ADI.

## For real

The registry is only on mainnet, so this costs real ADI. Use a new wallet with a little in it.

```bash
node agent.mjs page agent.json
```

It opens a page on your own computer. You press Register and confirm in MetaMask, so your key never leaves the wallet.

On a server with no browser, use a key instead:

```bash
cp .env.example .env     # put in AGENT_KEY
node --env-file=.env agent.mjs register agent.json --send
```

Whoever owns that wallet owns the agent. Everything in the file is public forever, so no emails or keys you don't want out there. The check looks for keys, but look yourself too.

If your file is big, host it and add `--url https://your-site.example/agent.json`. Then only the link goes on chain.

## Look around

```bash
node agent.mjs count
node agent.mjs who 0
```

`who` shows what an agent says about itself. The registry proves who owns it, not that any of it is true.

## Tests

```bash
npm test
```

They copy ADI's real registry contract onto a local chain and register agents there, so they need internet but no ADI.
