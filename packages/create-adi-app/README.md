# create-adi-app

Makes a ready to go ADI Chain project, with Hardhat or Foundry, a counter and a voting contract, and a page that talks to them.

```bash
npx create-adi-app@latest my-app
```

Add `-t hardhat` or `-t foundry` to skip a question, and `--testnet-only` if you don't want mainnet in there.

Then put a **testnet** key in `.env`, get free ADI from http://faucet.ab.testnet.adifoundation.ai and deploy. The tool prints the exact commands.

Read `ADI-NOTES.md` in your new project before you build something bigger, it's one page with the things that are different on ADI. You can [read it here](https://github.com/A1VARA5/adi-dev-tools/blob/main/packages/create-adi-app/templates/ADI-NOTES.md) too.

The Hardhat one comes with tests, so `npm test` works from the start and you have something to copy when you write your own.

## Made an app with 0.1.17 or older?

It came without a `.gitignore`, so your `.env` with your private key can end up in git. Check with `git ls-files .env`. If it prints anything, run `git rm --cached .env` and add `.env` to a `.gitignore`. If you ever pushed it, that key is burned, so move the money to a new wallet.

## Who made this

MANIFESTA. Building on ADI, or from ADI, and want to talk? [@MAN1FE5TA on X](https://x.com/MAN1FE5TA) or [@sh1nz0u on Telegram](https://t.me/sh1nz0u).

Not made by the ADI Foundation. Code, examples and issues are [on GitHub](https://github.com/A1VARA5/adi-dev-tools). MIT licence.
