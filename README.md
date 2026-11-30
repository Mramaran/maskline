# Maskline

**Hide the client. Ask the AI. Prove what you asked.**

Maskline is an AI chat that replaces personal details with placeholders **in your browser** before anything is sent. The AI sees `[PERSON_1]` instead of the name, and your browser puts the real values back into the answer. Each question is paid for with one hybrid post-quantum signed transaction on the QoreChain testnet. That transaction is also your receipt for the exact masked text you sent.

- **Demo video (2:26):** https://youtu.be/XVgrn2j9aOM
- **Live app:** https://maskline-seven.vercel.app/
- **Check a receipt, no wallet needed:** https://maskline-seven.vercel.app/verify

Built for the QoreChain *Build Before Q-Day* hackathon, in the Quantum Pass track. It's a demo, not a commercial product, and it uses test QOR, which has no value. **Masking can miss things, so use made-up data only and check the preview before you pay.**

[![Watch the Maskline demo video on YouTube (2:26)](docs/demo-video.jpg)](https://youtu.be/XVgrn2j9aOM)

## Example

An accountant wants to ask AI about a client's bank statement without giving it the client's name.

1. **Hide:** they attach the statement, and Maskline masks it in the browser. They check the preview and can hide anything else by hand. The preview shows the masked text that will be sent.
2. **Ask:** they approve one payment in QoreX. Our server checks it before it asks the AI. The browser then puts the real values back into the answer.
3. **Prove:** they download the transcript. Later, anyone with that file can check whether the record of what was sent still matches the receipt. If one digit changes, it no longer matches.

## How it works

![Maskline architecture. The browser masks the question and file, you check the preview, and QoreX sends a hybrid-signed payment to QoreChain. The server receives the masked text, checks it for private data, checks the payment on QoreChain and asks the AI. The browser puts the real values back.](docs/architecture.svg)

<details>
<summary>Text version</summary>

```
Browser                                Server (Vercel)              QoreChain testnet
mask the question and any file
you check the masked preview
pay with QoreX ------------------------------------------------->  hybrid-signed MsgSend,
                                                                   memo = SHA-256 of the
                                                                   masked conversation
send masked text + transaction ------> check for private data
                                       read the transaction <----  pqc_hybrid_verify
                                       check the payment
                                       choose a model, ask the AI
put the real values back <------------ masked answer
```

</details>

The table of real values stays in the page's memory. It isn't sent or saved, and it's gone when you reload the page.

**Files:** Maskline can read PDF, DOCX, XLSX, CSV, TXT and MD files, up to 10 MB and 50,000 characters. It reads and masks them in the browser and never uploads the original. Scans and photos aren't supported. Amounts stay visible in some table and statement layouts, so the AI can do sums ([rules and limits](docs/design-visible-amounts.md)).

### Checks before the AI is asked

The server asks the AI only if all of these checks pass ([`web/api/chat.ts`](web/api/chat.ts) and [`web/api/_receipt.ts`](web/api/_receipt.ts)):

1. No known private data formats are found in the messages you sent. This can't catch missed names or addresses.
2. The transaction succeeded on chain, and its `pqc_hybrid_verify` status is `verified`.
3. It is a single `MsgSend` that pays the service address at least 0.1 test QOR.
4. Its memo matches the number of messages and the SHA-256 hash of this exact masked conversation.
5. It's no more than 15 minutes old.

If the AI fails after you pay, you can try the same question again with the same transaction during those 15 minutes. You don't pay again.

### Choosing a model

Every chat request goes through OpenRouter to free models.

- **Chats without a file:** TypeSafe's Jev reads up to the last three masked messages. It returns the type of task and how difficult it is. Maskline uses this to choose up to three models to try in order ([`web/api/_route.ts`](web/api/_route.ts)). If Jev isn't available, Maskline uses a default order.
- **Chats with a file:** these skip Jev. They normally use only models that answered a simple question about a long file correctly in our test.

The quality ratings in [`free-models.json`](web/api/free-models.json) are our own choices, not benchmark results. The page shows which model answered and how it was chosen.

## What is post-quantum, and what isn't

| Part | Signature | Post-quantum? |
|---|---|---|
| Each payment receipt (native `MsgSend` from QoreX) | secp256k1 (64 bytes) **and** ML-DSA-87 (4,627 bytes) | **Yes.** The server accepts it only if QoreChain reports the hybrid signature as `verified`. |
| Deploying `MaskPolicy` and adding a policy | secp256k1 EVM transactions | **No.** QoreChain classifies these as `classical`. |
| Encryption of chat messages | Ordinary HTTPS | Maskline doesn't add post-quantum encryption. |

QoreX makes both signatures. Maskline never sees your keys. QoreChain's event uses the name `dilithium5`, and its documentation calls the signature ML-DSA-87. NIST standardised ML-DSA from Dilithium in FIPS 204.

**A receipt shows** which masked messages a wallet paid to send, and when. If that part of the transcript is changed, it no longer matches. **It doesn't show** that the AI was right, that all private details were masked, or that nothing else was sent. Receipts are made before each answer, so **the final answer isn't covered**.

## On the testnet

| Item | Value |
|---|---|
| Network | `qorechain-diana` (EVM chain ID `9800`) |
| `MaskPolicy` contract | `0xf784673193d21e62ddb3278f711cc7bac282a6c7` |
| Contract owner | `0x290453101b9263876e66338f83c5ef26d7c4b87d` |
| Service address, which receives the payments | `qor19yz9xyqmjf3cwmnxxw8c8300ymtufwra8pz90d` |
| Example hybrid-signed receipt | `B1EED29DEA956B183A2F669450866E6B4466DB33943316D18922B93D3EFA938B` |

The service address is an ordinary account controlled by this project. The contract doesn't hold any funds.

[`MaskPolicy.sol`](contracts/contracts/MaskPolicy.sol) stores the masking library, model size, labels and the model file's SHA-256 hash for each policy. The page compares its model with the current policy. **If it finds a mismatch, it won't send your question.** If the policy can't be read or no contract address is set, sending isn't blocked, and the receipt uses policy `0`.

To check the example receipt yourself:

```bash
curl -s https://api-testnet.qore.host/cosmos/tx/v1beta1/txs/B1EED29DEA956B183A2F669450866E6B4466DB33943316D18922B93D3EFA938B | jq '.tx_response.code, (.tx_response.events[] | select(.type=="pqc_hybrid_verify"))'
```

You should see `0`, then an event with `"key": "status"` and `"value": "verified"`.

## Hackathon requirements

| Requirement | Where to find it |
|---|---|
| Created with `create-qorechain-dapp` | `web/` uses the `fullstack-web` template, and `contracts/` uses the `hardhat` template. The starter `Counter` files and READMEs are still there. |
| QoreX connected | [`web/src/lib/qorex.ts`](web/src/lib/qorex.ts) |
| Deployed on testnet | The `MaskPolicy` contract above |
| Hybrid-signed transaction | Every paid question, including the example above |

## Run it yourself

You need Node.js 22.13 or later and [pnpm](https://pnpm.io). We tested it with Node.js 22.23 and pnpm 12.

### Web app

```bash
cd web
pnpm install
cp .env.example .env
pnpm dev
```

Then open http://localhost:5173. You can try masking without a wallet or an API key. To get AI answers, add these to `web/.env` and restart the app:

| Variable | What it's for |
|---|---|
| `OPENROUTER_API_KEY` | Needed for AI answers. **Keep it on the server, and never start its name with `VITE_`.** Jev is a paid model, so add credit to your OpenRouter account to use it. Without Jev, Maskline uses its default model order. |
| `VITE_MASK_POLICY_ADDRESS` | The `MaskPolicy` address above. Add it so the page can check the model against the policy. |
| `MASKLINE_SERVICE_ADDRESS` | Optional. The address that receives payments. The default is our service address, so **set your own if you run your own copy**. |
| `PRICE_UQOR` | Optional. The price of a question. The default is `100000` (0.1 test QOR). |
| `JEV_MODEL` | Optional. The default is `typesafe/jev-1.14`. |
| `QORE_REST_URL` | Optional. The server uses this address to read transactions. The default is QoreChain's testnet. |
| `APP_URL` | Optional. The address of your site, sent to OpenRouter. |

Keep the QoreChain network settings from `.env.example`. `SESSION_SECRET` isn't used.

To pay for a question, you also need QoreX set to **testnet (diana)**, a registered post-quantum key and test QOR from the [faucet](https://dashboard.qorechain.io/faucet). Each question costs 0.1 test QOR plus a small network fee.

**To deploy it on Vercel:** set the root directory to `web` and the framework to Vite. Add the variables above, plus `VITE_QORE_REST_URL=/lcd` and `VITE_QORE_EVM_RPC_URL=https://evm-testnet.qore.host`. [`vercel.json`](web/vercel.json) sets up the page routes and sends `/lcd` requests to QoreChain's testnet.

### Contract

```bash
cd contracts
pnpm install
pnpm build
pnpm test
```

To deploy your own copy, first set up `contracts/.env` and register your post-quantum key by following [`contracts/README.md`](contracts/README.md). **Never commit your `.env` file.** Then open an EVM window:

```bash
pnpm window open
```

Wait about 10 seconds, then deploy the contract:

```bash
pnpm deploy:policy --network qorechainTestnet
```

### Tests

Run each of these from the main folder:

```bash
(cd web && pnpm test && pnpm typecheck)
```

```bash
(cd contracts && pnpm test)
```

On 30 November 2026, all 456 web tests, the web type check and all 6 contract tests passed. Some web tests use the real masking model. The test data is made up.

## Limits

- **Masking can miss things.** Private data with a known format, such as emails, phone numbers, cards, PANs and Aadhaar numbers, also has separate checks. The [full list](docs/design-attachments.md) explains what they cover and miss. Names, addresses and other details without a fixed format depend on the model and your own check. In our test on 29 November 2026, **6 of 120 made-up names stayed visible**. All 1,800 values with a known format were hidden, but this doesn't guarantee that others will be.
- **The AI can still see some details.** These can include amounts and the names of banks and shops. Together, they could still reveal something about a person.
- **AI answers can be wrong.** Some amounts in files may also be masked, which can make totals wrong.
- **Other companies receive the masked text.** It goes through OpenRouter to AI providers, and some may store it or use it for training. Anything the masker misses goes to them too. The [privacy policy](https://maskline-seven.vercel.app/privacy) explains this.
- **Transactions are public.** Anyone can see the wallet addresses, payment, time and memo. The memo contains a hash of the masked conversation, the policy number, the number of messages and how many different placeholders they contain. It doesn't contain the conversation itself.
- **Receipts don't identify a person.** One person can have several wallets.
- **Paid questions aren't refunded.** If the AI fails, you can only retry during the 15-minute limit. After that, the payment can't be used.
- **There can be a wait.** Each question waits for QoreChain before the AI starts. OpenRouter also limits how often free models can be used.

## More about the design

- [Main design](docs/design.md). This was written first, so some parts have changed, including wallet sign-in, guest mode and separate receipts. The documents below describe the newer version.
- [Paying for each question](docs/design-pay-per-question.md)
- [Files and private data formats](docs/design-attachments.md)
- [Keeping amounts visible](docs/design-visible-amounts.md)

## Credits

**Starter templates:** `fullstack-web` and `hardhat` from [`create-qorechain-dapp`](https://www.npmjs.com/package/create-qorechain-dapp), by QoreChain.

**Masking:** powered by [newmean.ai](https://newmean.ai). Maskline uses [`@newmean-ai/pii`](https://github.com/newmean-ai/pii) 1.7.2 and includes its `medium` model in `web/public/models/`. Both use the Apache-2.0 licence. The model is based on Microsoft's [Multilingual MiniLMv2](https://github.com/microsoft/unilm/tree/master/minilm), and its tokenizer is based on Facebook AI's [XLM-R tokenizer](https://github.com/facebookresearch/fairseq/tree/main/examples/xlmr). The package's `NOTICE` file has their full notices.

**AI services:** [OpenRouter](https://openrouter.ai) sends requests to the models. TypeSafe's Jev helps choose a model for chats without a file. The free models come from NVIDIA, Google, Baidu and Liquid AI. They're listed in [`free-models.json`](web/api/free-models.json).

**File approach:** based on DocCloak's approach. DocCloak uses the AGPL-3.0 licence, and Maskline doesn't include any of its code.

**Main libraries**

| Library | Used for | Licence |
|---|---|---|
| [`@qorechain/sdk`](https://github.com/qorechain/qorechain-sdk), `@qorechain/evm`, `@qorechain/qorex-types` | QoreChain and QoreX | Apache-2.0 |
| `cosmjs-types`, `@cosmjs/stargate` | Native transactions | Apache-2.0 |
| `viem` | Reading the contract | MIT |
| `react`, `react-dom`, `react-markdown`, `remark-gfm` | The page and answers | MIT |
| `unpdf`, `exceljs` | Reading PDF and XLSX files | MIT |
| `mammoth` | Reading DOCX files | BSD-2-Clause |
| Geist Sans, Geist Mono and Doto, from Fontsource | Fonts | OFL-1.1 |
| Vite, Vitest, Testing Library, tsx, Hardhat, Hardhat's viem toolbox | Building and testing | MIT |
| TypeScript | Building and type checking | Apache-2.0 |

Each folder's `package.json` and `pnpm-lock.yaml` list all its dependencies and versions.

## Licence

Maskline uses the [Apache License 2.0](LICENSE). Third-party software, models and fonts keep their own licences.
