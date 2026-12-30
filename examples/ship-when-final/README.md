# Ship when final

On ADI a payment shows up within seconds. It's only final once Ethereum has it, and that takes longer. This tells your shop or bot when that happened, so you don't ship too early.

No key, no ADI, nothing to deploy.

```bash
npm install
node watch.mjs 0xYourAddress
```

It watches USDC on mainnet and prints a line when a payment arrives, and another when it's final:

```
03:10:59  final          1.040859 from 0xC76c...  https://explorer...
03:11:22  in, don't ship  1.000004 from 0x4796...  https://explorer...
```

It tells you that the money is final, not that it's the right amount for an order. Your shop has to check that, and who paid. Transfers of 0 are skipped, because anybody can send you those.

## Tell my shop

```bash
WEBHOOK_SECRET=a-long-random-text-of-32-characters node watch.mjs 0xYourAddress --webhook https://your-shop.example/paid
```

Your shop gets a POST when a payment is final:

```json
{ "event": "payment.final", "id": "0xhash:3", "from": "0x...", "to": "0x...", "amount": "1000004", "token": "0x...", "tx": "0xhash", "block": 2361765 }
```

In your shop, check it's really you before you believe it:

```js
import { isGenuine } from "./watch.mjs";
if (!isGenuine(process.env.WEBHOOK_SECRET, req.headers, rawBody)) return res.writeHead(401).end();
```

`rawBody` is the text before `JSON.parse`.

You can get the same payment twice, for example if your shop answered too late. Save the `id` and ignore the second one.

## Options

| | |
|---|---|
| `--token 0x... --decimals 18` | watch another token |
| `--testnet` | testnet, needs `--token` because there's no USDC there |
| `--from 2361600` | start at an older block |
| `--every 15` | seconds between checks |

It remembers where it was in a small file, so after a restart it catches up on what it missed. It sees tokens, not plain ADI, because plain ADI transfers leave no event.

## Tests

```bash
npm test
```
