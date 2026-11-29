# Maskline: private AI chat with post-quantum receipts (design)

Written 2026-11-28 for the QoreChain "Build Before Q-Day" hackathon, Quantum Pass track. Submission deadline: **2 Dec 2026, 23:59 UTC**. Track rules and chain background: the hackathon site, https://build.qorechain.io.

"Maskline" is a working name (my call; change freely). It must not reuse the trademarked name of the earlier ChainAim project.

## Intent

People paste customer messages, prescriptions and bank letters into AI chats. The AI provider then holds names, phone numbers and ID numbers for good.

Maskline is a chat page where personal data is swapped for placeholders **in the browser** before anything is sent. The AI only ever sees `[PERSON_1]`, `[PHONE_1]` and so on. The real values are put back into the answer on the user's device. The user can then record a receipt on the QoreChain testnet: one hybrid-signed transaction that fixes what was sent, so it can be proven later.

Why it should win: no other entry (233 checked on 2026-11-28) masks personal data before an AI. Two entries in other tracks (Overwinter, PQ-402) encrypt the prompt in transit, but the AI still reads the real data. One Quantum Pass entry (Shor's Reach) sends an AI "an anonymised summary" of wallet data as a side feature.

## Goals

1. A working chat: type or paste text, see it masked, get an AI answer with real values restored.
2. Three panels visible at once: what you typed, what the AI saw, what the chain recorded.
3. One hybrid-signed (secp256k1 + ML-DSA-87) native transaction from the QoreX wallet per receipt, read back from the chain and shown as `verified`.
4. A verify page: anyone with a transaction hash and the exported masked transcript can check that they match.
5. Meet every track requirement: created with `create-qorechain-dapp`, QoreX connected, deployed on testnet, one hybrid-signed transaction, MIT or Apache-2.0, README with credits, video of 3 minutes or less.

## Non-goals

- Payment per message (Overwinter and PQ-402 already do this).
- Writing our own masking model.
- Mainnet.
- User accounts, chat history on a server, file upload.
- Encrypting the restore map with ML-KEM (see Approaches; stretch only).

## Anti-goals

- Any unmasked text reaching our server or the model.
- Calling something post-quantum when it is not. An ordinary contract call on QoreChain is classified `classical`; the README must say so.
- A demo that fails without a wallet: masking and chat must work before the wallet is connected. Only the receipt needs QoreX.
- The model key in the repo or in browser code.

## Constraints

- Four days. One or two people.
- Only commits dated 4 Nov 2026 or later; new repo, new code. Keep the scaffolded starter folders in the repo, because jurors check for them by hand.
- Node.js 22.13 or later.
- QoreX facts (from `docs.qorechain.io/qorex/dapp-integration`, read 2026-11-28, not yet run by us):
  - `window.qorex.native.signAndBroadcast({ chainId, messages, memo, gasLimit })`; `memo` is at most 256 bytes; returns `{ txHash, code, height?, shield }`.
  - QoreX adds the ML-DSA-87 signature itself. A page cannot build it.
  - `signArbitrary(chainId, address, message)` signs with both keys; a server checks it with `verifyMessageWithChain` from `@qorechain/qoresign/network`.
  - A site cannot ask QoreX to encrypt, decrypt, or register an encryption key.
- Chain facts: transaction by hash at `GET https://api-testnet.qore.host/cosmos/tx/v1beta1/txs/{hash}`; event `pqc_hybrid_verify` with `status` = `verified`. No documented way to search transactions by sender or memo.
- Masking library: `@newmean-ai/pii` (npm, Apache-2.0), runs in the browser, has a vault that restores values in a reply. Model files download once from Hugging Face (2.6 to 15.5 MB).
- Languages: the library covers 54 languages. The demo and video are in English; other languages work as far as the library does, with no extra work from us (my call).
- Relation to ChainAim's `chainaim-router`: that project is a paid gateway on Algorand. It masks on a server with Presidio, charges per call over x402, and routes between free models. Maskline shares only the general idea "mask before the AI sees it". It masks in the browser with a different library, has no payments, and adds QoreChain receipts. It reuses one idea from it, chosen by the user on 2026-11-28: OpenRouter free models answer, and TypeSafe's Jev classifier picks which one. That routing is written fresh for Maskline and is much smaller. No code, name or text is taken from it. **Confirmed by the user on 2026-11-28: ChainAim has agreed, and the idea is the user's own.** The README will state the relation in one line.

## Approaches

**A. Mask and restore only (no AI).** Paste text, copy the masked version into any AI, paste the answer back. Smallest, no server. Rejected by the user: without the chat the product does not make sense on screen.

**B. Private chat with hybrid-signed receipts. (Chosen.)** Browser masks; a small server forwards masked text to a model; a QoreX transaction records a receipt. The post-quantum part is the receipt and the wallet sign-in, both checked on chain. Chosen because it is the full story the user wants and every chain call it needs is documented.

**C. B plus the restore map encrypted with ML-KEM-1024 (QoreSeal).** Better "record now, decrypt later" story. Not chosen as core: QoreX cannot decrypt for a page, so the app would have to hold the user's ML-KEM key itself, and `@qorechain/qoreseal` 0.1.0 is not documented as working in a browser. Kept as a stretch goal in the form "share a conversation with a colleague": seal the restore map to the colleague's registered address with `sealToAddresses`.

## How it works

```
Browser                                   Server                    QoreChain testnet
-------                                   ------                    -----------------
type text
mask with @newmean-ai/pii  (vault stays here)
sign in once: signArbitrary  ───────────▶ verifyMessageWithChain ─▶ reads registered keys
send masked text  ──────────────────────▶ leak check, call model
restore values in reply  ◀────────────── masked reply
"Record receipt": signAndBroadcast ─────────────────────────────▶ hybrid-signed tx, memo = receipt
read tx by hash  ◀────────────────────────────────────────────── pqc_hybrid_verify = verified
read policy by eth_call  ◀──────────────────────────────────────  MaskPolicy contract
```

### Parts

1. **Web app** (`web/`, from `create-qorechain-dapp -t fullstack-web`: Vite, React, TypeScript).
   - Chat screen with the three panels.
   - Masking with `@newmean-ai/pii`, default model size `medium`, pattern layer on (emails, cards, phones).
   - The vault (placeholder to real value) lives in memory for the session only.
   - Review before sending (my call): typing updates a live masked preview. The user can select any text in the preview and choose "mask this too". Send transmits exactly the masked text shown. If the server answers 422, the app highlights what matched so the user can mask it and resend.
   - Wallet connect, sign-in, receipt, verify page.
2. **Server** (`web/api/`, serverless functions; my call: Vercel, because the user has deployed there before).
   - `POST /api/session`: checks a `signArbitrary` signature with `verifyMessageWithChain`; returns a short-lived session token. Purpose: only wallets with a registered post-quantum key can spend the model budget.
   - `POST /api/chat`: takes masked messages only. Runs a pattern leak check (email, card with Luhn, long digit runs); refuses with 422 if anything matches. Forwards to the model. Logs sizes and counts, never text.
   - Model (the user's calls, 2026-11-28 and 2026-11-29): two providers. Conversations with a file go only to APInex's free models (`APINEX_API_KEY`) and skip Jev; see [APInex file questions](design-apinex-files.md). The rest of this point and the next are about normal questions, which go through OpenRouter (`OPENROUTER_API_KEY`). OpenRouter's free models (id ends in `:free`) answer them. Jev (`typesafe/jev-*` through OpenRouter's Decisions API, `POST https://openrouter.ai/api/alpha/decisions`) reads the masked conversation and answers two questions: the task kind and the difficulty. A small table of free models, filled from the live `GET https://openrouter.ai/api/v1/models` list, turns those answers into an ordered list of up to three models, sent as OpenRouter's `models` fallback list. If Jev fails or times out, a default order is used. The reply names the model that answered and how it was chosen, and the page shows both. System prompt tells the model to keep placeholders exactly as written.
   - Jev only ever sees masked text that has passed the leak check. Jev is not free (the `jev-1.13` page lists $0.042 per million input tokens), so the OpenRouter account needs credits. OpenRouter allows 20 free-model requests a minute, and 50 a day with under 10 credits purchased or 1,000 a day with 10 or more (docs read 2026-11-28).
   - A guest mode with a small daily cap lets jurors try the chat without a wallet.
3. **Contract** (`contracts/`, from `create-qorechain-dapp -t hardhat`): `MaskPolicy.sol`.
   - Stores numbered policies: masking library version, model size, SHA-256 of the model files, label list. Only the deployer adds a policy.
   - The app reads the current policy with `eth_call` and shows it. Each receipt names a policy number.
   - Checked, not only shown (my call): the browser hashes the model files it loaded and compares them with the policy on chain. On a match the panel shows "matches policy #1". On a mismatch it shows a warning and the "Record receipt" button is disabled. Model files are served from our own site so the hash is stable.
   - This is the "deployed on testnet" part. It is written by a classical EVM transaction inside an EVM window, and the README says so.
4. **Receipt** (the hybrid-signed transaction).
   - Transcript hash: SHA-256 over a canonical JSON of the masked messages and masked replies, in order.
   - Memo, under 256 bytes: `maskline:v1:<64 hex hash>:p<policy>:n<messages>:m<items masked>`.
   - Message: a bank `MsgSend` of 1 uqor from the user to themself (the workshop-1 inspector does the same kind of send), with the memo.
   - The app keeps `txHash` in local storage and reads the transaction back. It shows: code 0, `shield`, `pqc_hybrid_verify` status, and the two signature sizes.
5. **Verify page** (`/verify`): paste a transaction hash and load an exported transcript file. The page recomputes the hash, fetches the transaction, and reports match or mismatch, plus the hybrid status. No wallet needed.

### What the user sees

```
┌ You typed ───────────────┬ The AI saw ──────────────┬ On chain ───────────────┐
│ Hi, I'm Asha Rao,        │ Hi, I'm [PERSON_1],      │ Policy #1  medium model │
│ card 4111 1111 1111 1111 │ card [FINANCIAL_1]       │ Receipt  not recorded   │
│ was charged twice.       │ was charged twice.       │ [ Record receipt ]      │
├──────────────────────────┴──────────────────────────┤                         │
│ AI: Sorry about that, Asha Rao. I'll refund ...     │ after recording:        │
│ (restored on your device)                           │ tx 9F2A…  verified ✓    │
│ [ type a message … ]                    [ Send ]    │ secp256k1 64 B          │
│                                                     │ ML-DSA-87 4,627 B       │
└─────────────────────────────────────────────────────┴─────────────────────────┘
```

## Honest limits (go in the README)

- Masking is a model: it misses some items (the library reports about 2% of PII characters on its public test with the medium model). The server leak check catches only pattern-shaped items.
- A receipt proves what transcript hash a wallet signed and when. It does not prove the server sent nothing else.
- The restore map is not encrypted at rest; it is never stored.
- Contract writes are classical. The post-quantum parts are the receipt transaction and the sign-in signature.
- One wallet is not one person.
- Free models are run by third-party providers with their own data policies. They only ever receive masked text, but names the masker missed reach them too. OpenRouter's privacy settings decide which providers are allowed for normal questions. They do not cover conversations with a file, which go to APInex: its privacy policy names no upstream providers and sets no limit on how long prompts are kept (read 2026-11-29).
- Normal questions stop for the day when OpenRouter's free-model daily limit is reached. File questions stop when APInex's daily free allowance is used up, or if the daily check-in it needs without a subscription is missed.

## Left to the builder

- Exact canonical JSON form for the transcript hash.
- Protobuf encoding of `MsgSend` (cosmjs, as in the workshop-1 inspector).
- Session token format and lifetime; guest cap.
- Visual design.
- Stretch, only if the core is finished and recorded: share via QoreSeal (Approach C).

## To confirm in the first hour of building

1. `signAndBroadcast` with a memo works from the QoreX browser extension on testnet, and `shield` comes back `shielded`.
2. The fields returned by `signArbitrary`, and that `verifyMessageWithChain` accepts them on a Vercel function.
3. `@newmean-ai/pii` loads in the Vite build and its vault restores placeholders in a model reply.
4. Whether `fullstack-web` and `hardhat` scaffolds can sit side by side in one repo without conflict. (Confirmed 2026-11-28: they can, as two independent pnpm projects.)
5. One real Jev call and one real free-model chat call through OpenRouter, saved as test fixtures; which Jev model id is current (the docs show both `typesafe/jev-1.13` and `typesafe/jev-1.14`).

Fallbacks (my calls):

- If the memo is refused: the receipt becomes a `signArbitrary` signature (both keys) over the receipt string, checked by the server with `verifyMessageWithChain` and downloadable as a file. A plain hybrid-signed `MsgSend` without memo is still sent, to meet the track's "one hybrid-signed transaction".
- If `shield` comes back `pending`: poll the transaction until the `pqc_hybrid_verify` event appears. If it is `downgraded` or `classical`: show that plainly and do not call the receipt post-quantum; this blocks submission until fixed (the account's key is probably not registered).
- If 2 fails: drop sign-in and keep the guest cap only.
- If 5 fails for Jev (no access, 402, or a different response shape): send the default model order and show "routing: default". The chat itself must not depend on Jev.

## Order of work and what to cut

Never cut: masked chat with restore, the hybrid-signed receipt read back from chain, the deployed contract, README, video.

Cut in this order if time runs short: QoreSeal sharing (stretch), wallet sign-in, model-hash check against the policy (fall back to display only), verify page.

Schedule (my call): 29 Nov, the four confirmations, then chat and masking. 30 Nov, receipt and contract. 1 Dec, verify page, sign-in, polish, deploy. 2 Dec, README, video, featured image and submission only; no new features.

## Accounts needed

An OpenRouter API key with a credit limit, and enough credits for Jev (10 credits also raises the free-model limit to 1,000 a day), an APInex account with a one-time top-up of at least $5, a daily check-in and its API key (for file questions), a Vercel project, the GitHub account registered with the hackathon (with the GitHub App installed), and a funded testnet wallet with its post-quantum key registered.

Assumed until the user says otherwise (my calls): one person builds, so the work runs in sequence; none of the accounts is set up yet, so the plan starts with setting them up.

## Submission checklist

Public repo with LICENSE (Apache-2.0, my call, matches both libraries), README with credits (`create-qorechain-dapp`, `@newmean-ai/pii`, `@qorechain/qoresign`, cosmjs, OpenRouter, APInex, TypeSafe's Jev), `AI_USAGE.md` for the Best AI-Native Build award, video of 3 minutes or less, featured image, testnet `qor1` address, GitHub App installed.
