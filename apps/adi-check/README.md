# ADI Check

Use it here: https://a1vara5.github.io/adi-dev-tools/

Paste an ADI transaction or wallet and find out what really happened.

- **Is it final?** "Success" only means it's in a block. It's final when the proof is verified on Ethereum, and on mainnet that can take an hour or more.
- **Did the wallet upgrade work?** An EIP-7702 transaction can say success while the delegation was skipped. This looks at the wallet afterwards and tells you why it was skipped, if it can.
- **Whose code runs in this wallet?** If a wallet is delegated to a contract, you see which one, on both networks.

It only reads. No wallet connection, no signature, no key, no server of mine in the middle.

## Run it

Serve this folder with anything, for example `npx serve apps/adi-check`. Changed `main.ts`? Run `pnpm build:check`.

## What it can't tell you

If a contract is safe. If a wallet was delegated in the past and cleared since. And when two transactions change the same wallet in one block, it only sees how the block ended.

Made by MANIFESTA: [X](https://x.com/MAN1FE5TA), [Telegram](https://t.me/sh1nz0u). Not made by the ADI Foundation.
