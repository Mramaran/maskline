# Maskline: APInex answers file questions

Status: approved by the user on 2026-11-29 ("Approve, free models"). Built on `feat/attachments`. **The live checks under Testing are not done yet, so file questions are not ready to release.** Adds to [attachments](design-attachments.md) and [private AI chat](design.md).

## Why

A paid file question failed twice: an empty reply, then OpenRouter's daily free limit (429). The user wants GLM, DeepSeek and Qwen to answer file questions, with fewer failed answers after payment.

## Goals

- Conversations with a file are answered by APInex. Jev and normal questions stay on OpenRouter.
- An empty reply, a timeout or a 5xx from one file model moves on to the next, within the same paid request.
- The user knows before paying where the file conversation goes, and cannot pay for a file question when no APInex key is set.

## Non-goals

- Refunds (a separate task).
- Proving who runs APInex, how long it keeps prompts, or which model really answers. Its public pages do not settle these.

## Must not happen

- The server sends a file conversation to OpenRouter, Jev included, even when APInex fails. Messages sent before the first file was attached will already have gone to OpenRouter.
- Working around APInex's Cloudflare block.
- Real statements in tests, or a key in the repo, the page, the logs or the chat.

## Design

1. **Routing.** A conversation is a file conversation when any user turn contains `--- attached: ` (the marker from `src/lib/message.ts`). That covers follow-ups. The whole masked conversation goes to APInex and Jev is skipped. The leak check and the receipt check still run first.
2. **Models.** A separate list, in this starting order: `free/glm-5.3`, `free/deepseek-v4-pro-0813`, `free/qwen-3.8-max`. The ids come from APInex's pricing page (2026-11-29); none has been called. The order may change after live tests.
3. **Client.** `POST https://api.apinex.bond/v1/chat/completions` with a Bearer key, one `model` per call (the docs list no `models` fallback) and `max_tokens` 4,000. The reply is read from `choices[0].message.content`, never from `reasoning_content`.
4. **Failures.** Empty reply, timeout or 5xx: try the next model. 401, 402, 403 or 429: stop; 429 is reported as rate limited. All attempts share about 45 seconds, inside Vercel's 60-second limit. Logs hold codes and model ids, never text.
5. **Key.** `APINEX_API_KEY`, server only. `/api/config` says whether file questions are ready. Without the key, file questions are refused before payment and normal questions still work. The server also refuses them before any model call. A key being set does not prove that it works or has allowance left.
6. **Notice.** Before payment, the page says the masked conversation will go to APInex. Error messages no longer assume one provider.
7. **From the stash.** Keep file detection, the 4,000-token limit and the empty-reply retry (for OpenRouter's normal questions too). Remove the OpenRouter `attachments` flags and the routing that uses them.

Builder's calls, for the user to check:

- A network error or an unreadable 200 reply also tries the next model. So do 400, 404, 408, 413 and 422, which can be about one model (renamed, or the conversation is too long for it). Any other status stops. The plan stopped on 400 and 404; this changed after the final review.
- One AI reply can be up to 60,000 characters (it was 16,000), because a 4,000-token reply can pass the old limit. The page refuses a follow-up to a longer reply before payment.
- Each attempt gets at most half the time left, and the last gets all of it: up to 22.5, 11.25 and 11.25 seconds if each one times out. A long reasoning reply may need more, so check this in the live tests.
- OpenRouter's attempts share 45 seconds too, because the stash adds retries there.
- The page names the model the server asked for. That does not prove which model answered. File replies show "routing: file (APInex)".
- The client does not follow redirects, so a redirect cannot send the conversation to another site.
- The notice is inside the composer, which stays on screen in a long conversation.
- The two keys are independent: each kind of question only needs its own provider's key.

## Approaches

- **APInex for files, with no OpenRouter backup (chosen).** Only one provider receives the file conversation, but if APInex is down, file questions fail.
- **APInex with OpenRouter as a backup.** Might answer more often, but sends file conversations to a second company.
- **OpenRouter for everything.** Simpler, and it was Claude's recommendation. The user chose APInex.
- **Paid APInex models.** No daily check-in and, for this pair, better listed uptime, but no Qwen. The user chose the free models.

## Known limits

- The free allowance (25M tokens a day, used faster by models with a higher weight) needs a one-time top-up of at least $5 and, without a subscription, a daily check-in. A missed check-in can stop file questions.
- The free tier allows 15 requests a minute per account, and retries may count.
- GLM's reasoning is always on, so a 4,000-token limit may still end in an empty reply.
- On 2026-11-29 a request to `GET /v1/models` with no key, sent with curl from the developer's computer, got a Cloudflare 403. The cause is unknown.

## Testing

Automated tests use fake API replies: routing (including follow-ups and skipping Jev), fallback, stop codes, the time limit, missing keys, the notice, and no file conversation reaching OpenRouter.

Before release, with the user's key and made-up files only:

1. One small question works from the developer's computer and from Vercel. If either is blocked, APInex has to allow it.
2. Long-file tests on all three models. Set the file conversation size limit and the model order from the results. Until then, the limit for APInex is unmeasured.
3. One paid question per file type in Chrome.

The user creates the account, adds funds, does the check-ins and sets the key.
