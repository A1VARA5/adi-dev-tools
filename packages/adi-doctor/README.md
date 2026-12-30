# adi-doctor

Reads your project and finds the mistakes that hurt on ADI Chain.

```bash
npx adi-doctor
```

Run it in your project folder. It only reads, it sends nothing anywhere, and if it finds a key it tells you the file and the line but never prints the key.

## What it looks for

Fix these:

- a private key or a seed phrase in your code, also in a README. The keys everybody gets from Hardhat and Anvil are fine, those are public
- a `.env` with a secret in it that git already tracks, or doesn't ignore
- addresses and links ADI has replaced. It tells you the new one, and links the change in ADI's docs when there is one
- a chain ID that doesn't belong to the RPC next to it
- zkSync paymaster code, ADI doesn't run paymasters
- `block.prevrandao` in a contract. It's always 1 on ADI, so a raffle that uses it always has the same winner
- a bridge deposit with too little gas. Since 3 December 2026 the old 300,000 fails

Have a look at these, they can be fine:

- waiting for a transaction without ever checking if it's final
- asking for logs from the first block, ADI's node stops at 10,000 blocks
- a gas limit written by hand. On ADI the gas also pays for the data, so the number that worked on Ethereum can be too low

## Where the old addresses come from

ADI's docs change without telling you what changed. So I went through every public version of them, looked at each address that disappeared and checked it on the live network. [19 of them](retired.json) are really out of use, like the first testnet RPC, and one address that used to be listed as the bridge but is only the code behind it.

The first version also warned about one address that ADI's main node still uses. That was my mistake, so update if you have 0.1.0.

The ones I couldn't prove are in the same file under `leftAlone`, and the doctor doesn't warn about those. `pnpm retired` in this repo proves the whole list again and shows what's new.

## In your CI

It exits with 1 when there's something to fix, 0 when there isn't, and 2 when it couldn't read the folder.

```yaml
- run: npx adi-doctor
```

`--json` gives you the same as JSON. Put `adi-doctor-ignore` in a comment on a line and it skips that line.

## What it can't do

It reads text, it doesn't understand your code. It doesn't look at Solidity bugs, it doesn't look at old commits, and "nothing found" isn't an audit.

MIT. Made by MANIFESTA, [@MAN1FE5TA](https://x.com/MAN1FE5TA) on X and [@sh1nz0u](https://t.me/sh1nz0u) on Telegram. Not made by the ADI Foundation.
