# Maskline: pay per question, one hybrid-signed transaction per answer (design change)

Written 2026-11-28, after the first end-to-end run. Changes the receipt part of [design.md](design.md); everything not named here stays as that design says. Testnet only.

## Why

The user's reason, in their words: if answers can be had without the chain, "the meaning of the project is lost". Today a receipt is optional and recorded after the chat, so the chain is decoration. After this change, no question is answered without a hybrid-signed transaction on QoreChain, and that same transaction is the payment for the question. The business story becomes "pay per private question; every payment is also your receipt".

## What changes, in one paragraph

Sending a question now costs one QoreX transaction: a bank send of a fixed price from the user to the Maskline service address, whose memo holds the hash of the masked conversation including the new question. The page waits until the transaction is readable on chain, then sends the masked conversation and the transaction hash to the server. The server reads the transaction from the chain and answers only if it is hybrid-verified, paid to the service address with at least the price, and its memo hash equals the hash of exactly the masked messages it received. The downloaded transcript lists every receipt, and the verify page checks all of them in one go.

## Goals

1. No AI answer without a matching, paid, hybrid-signed transaction (checked by the server, not only the page).
2. One transaction per question: payment and receipt are the same transaction, so one QoreX approval per question.
3. One transcript file verifies every receipt of a conversation, receipt by receipt, and shows where an edit was made.
4. Masking keeps working without a wallet: the live masked preview needs no wallet; only sending needs QoreX.

## Non-goals

- A session pass or prepaid balance (option 3 below).
- Real money: prices are in test QOR; the README says so.
- A database. The server keeps no record of used transactions (see "Reuse" below).
- Refunds.

## Anti-goals

- Paying and getting nothing because of something the page could have caught first (a pattern leak, an empty draft, a model that does not match the policy).
- Any unmasked text reaching the server, Jev or the model (unchanged).
- Calling the transaction post-quantum when the chain does not say `verified` (unchanged).

## Approaches considered

1. **Proof only.** Each question sends 1 uqor to the user themself, gated the same way. Clean, no business model. Not chosen: the user wants the transaction to carry a business story.
2. **Proof and payment in one transaction. (Chosen by the user, 2026-11-28.)** The per-question transaction pays the service address. One approval per question, and the payment is the receipt. Trade-off: other entries (Overwinter, PQ-402) also charge per message; Maskline stays different because it masks before any AI sees the text, which they do not.
3. **Pay once at the start (session pass).** One payment buys N questions. Not chosen: questions after the first would not touch the chain, which is the problem this change exists to fix.

## The flow

```
Browser                                          Server (/api/chat)                 QoreChain testnet
-------                                          ------------------                 -----------------
type, see masked preview (no wallet needed)
press Send:
  leak check in the browser (shared/leakCheck)
  new turns = conversation + masked question
  memo = maskline:v2:<hash of new turns>:p<policy>:n<count>:m<masked items>
  QoreX signAndBroadcast: MsgSend price uqor ──────────────────────────────────────▶ hybrid-signed tx
    user → service address, memo
  wait until tx is readable via /lcd (fetchTx) ◀───────────────────────────────────  tx, pqc_hybrid_verify
  POST { turns, txHash } ──────────────────────▶ validate, leak check
                                                 read tx from REST ──────────────────▶
                                                 checks (below) pass?
                                                 Jev, pick model, ask model
  restore reply on device ◀───────────────────── { reply, model, route, receipt }
  store receipt { txHash, turns: count } with the conversation
```

## Server checks (all must pass; otherwise no Jev or model call)

1. Request: `{ turns, txHash }`; turns as today (1 to 40, last is `user`, each 1 to 4,000 characters); `txHash` is 64 hex characters, `0x` optional.
2. Leak check as today (422).
3. Transaction read from `https://api-testnet.qore.host` (server side, so no CORS issue), with a few short retries for a transaction not yet indexed.
4. `tx_response.code` is 0.
5. `pqc_hybrid_verify` status is `verified`.
6. The body has exactly one message, `/cosmos.bank.v1beta1.MsgSend`, to the service address, with a `uqor` amount at least the price.
7. The memo parses as `maskline:v2:...`, its hash equals `transcriptHash(turns)`, and its `n` equals `turns.length`.
8. The transaction is no older than 15 minutes (block timestamp from `tx_response.timestamp`).

Each failure has its own error code and message (for example `receipt_not_found`, `not_paid`, `not_hybrid`, `memo_mismatch`, `receipt_expired`), and the page shows it in plain words.

## Reuse and retries (no database)

The server does not remember which transactions it has seen. Because check 7 ties a transaction to one exact masked conversation, a transaction can only be reused to ask the same conversation again. This is turned into the retry path: if the model fails or OpenRouter is rate-limited after the user paid, the page offers "Try again" with the same transaction, at no extra cost, until it expires (check 8). The README states this plainly.

## What the user sees

```
┌ You typed ──────────────┬ The AI saw ─────────────┬ On chain ────────────────────┐
│ ...                     │ ...                     │ Policy #1 · model matches    │
│                         │                         │ Wallet qor1xgfz…3273a9       │
│                         │                         │ Price 0.1 QOR per question   │
│                         │                         │ Receipts: 2 · all verified   │
├─────────────────────────┴─────────────────────────┤  #1 tx 46CB… msgs 1-1  ✓     │
│ [ type a message … ]          [ Pay & send ]      │  #2 tx 54B1… msgs 1-3  ✓     │
│ step: Approve in QoreX → On chain ✓ → Asking AI   │ [ Download transcript ]      │
└───────────────────────────────────────────────────┴──────────────────────────────┘
```

- Without QoreX connected, the Send button reads "Connect QoreX to send"; the masked preview still updates as you type.
- The button reads "Pay & send" and the composer shows the step the question is at.
- Declining in QoreX keeps the draft and sends nothing.

## Transcript file and verify page

- File: `{ "version": 2, "turns": Turn[], "receipts": [{ "txHash": string, "turns": number }] }`, saved as `maskline-transcript.json`.
- The verify page takes only the file. For each receipt it fetches the transaction, recomputes the hash of the first `turns` messages, and shows one line: match or mismatch, hybrid status, amount paid and recipient, block.
- The last answer is covered by no receipt (receipts are taken before each answer). The page says so for the final reply.
- Version 1 files (one receipt, hash typed by hand) keep working as today.

## Settings (server environment, with the page reading public ones)

- `MASKLINE_SERVICE_ADDRESS`: the service `qor1...` address that receives payments. My call: the account that deployed MaskPolicy (`qor19yz9xyqmjf3cwmnxxw8c8300ymtufwra8pz90d`), because it already exists on chain and its key stays in `contracts/.env`; the user can change it.
- `PRICE_UQOR`: my call, `100000` (0.1 test QOR), so a question costs 0.1 plus the network fee of about 0.06.
- The page needs both to build the transaction; they are public values (`VITE_` copies).

## Honest limits (added to the README)

- Payments are testnet QOR and have no value.
- The same paid transaction can ask the same exact conversation again until it expires (by design: it is the retry path).
- The final answer of a conversation is not covered by a receipt.
- Each question waits for the chain, about 10 to 20 seconds, before the AI starts.
- The service address is a plain account controlled by the project; there is no contract holding funds.

## Settled by the builder check (my calls)

- **No guest mode.** Wallet sign-in was dropped because QoreX refuses `signArbitrary`, so guest mode was the only way to chat. This change removes it on purpose: answers need QoreX, a funded testnet account and its registered post-quantum key. The README tells jurors exactly that, with the faucet and Developer-mode testnet steps.
- **One source for price and address.** The page reads the price and service address from the server (`GET /api/config`), so the two can never drift apart. No `VITE_` copies.
- **Checks before payment.** The page refuses before asking QoreX when the conversation would exceed 40 messages or a message exceeds 4,000 characters, when the model does not match the policy, and when `/api/config` says the server has no OpenRouter key. A daily free-model limit hit after payment is covered by "Try again" with the same transaction.
- **Policy and masked count in the memo** (`p`, `m`) are recorded but not checked by the server; policy gating stays on the page.
- **Tests.** Server-gate tests use edited copies of the saved real transaction, plus one real paid v2 transaction saved as a fixture once the flow works.

## Left to the builder

- Exact retry counts and waits for the page's and the server's transaction reads (within a Vercel function's time limit).
- Error wording beyond the codes above.
- How the step indicator looks.
- Whether the old "Record receipt" button stays as "Record final receipt" for the last answer (my suggestion: yes, as a self-send without payment, if time allows; not required).

## Effort and place in the schedule

About half a day to a day: memo v2, server gate (pure function with tests against the saved real transaction), page flow, transcript v2 and verify v2. Fits 29 to 30 Nov. If it slips, the cut is back to today's working version (one optional receipt), which is committed and verified.
