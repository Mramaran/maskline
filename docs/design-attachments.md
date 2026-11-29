# Attachments in chat, and formatted replies: design

Date: 2026-11-28. Adds to [pay-per-question](design-pay-per-question.md) and [private AI chat](design.md). The second document lists "file upload" as out of scope; this design reverses that. Code lives in `maskline/web/`; paths below are relative to it. Tagged state before this work: `v0.2.0`.

## Intent

A user can attach a document, such as a bank statement, to a question and ask the AI about it. The promise stays the same as for typed text: the file is read and masked in the browser, and only masked text leaves it. The feature must cost nothing to run: no paid model, no paid parsing service, no new server.

## Goals

1. Attach one file to a question: `.pdf` (with a text layer), `.docx`, `.xlsx`, `.csv`, `.txt`, `.md`.
2. The file never leaves the browser. Its text is extracted, masked with the same masker and vault as the typed question, shown to the user, and sent as part of the user's message.
3. Every free model keeps working, because the model receives plain text only.
4. Receipts and the verify page keep working unchanged: the file's masked text is inside the message that the receipt's hash covers.
5. A file that cannot be read is refused with a message that says why and what to do, and that names no value from the file.

## Non-goals

- Scanned PDFs, photos and images (no OCR). Can be added later with tesseract.js without changing this design.
- Old binary formats (`.doc`, `.xls`, `.ppt`), `.pptx`, archives.
- More than one file per question (a second question can carry a second file).
- Downloading a redacted copy of the file. Storing files anywhere. Search over a file (embeddings, RAG).
- Changing the price. A question with a file costs the same as one without.

## Anti-goals

- The raw file, or any unmasked text from it, reaching the server, Jev, OpenRouter or the chain. This rules out OpenRouter's own PDF parsing (its free parser and its $2 per 1,000 pages OCR both need the raw file).
- The user paying for a question the server will then refuse (too long, leak found). Every refusal happens before QoreX is asked.
- Silent truncation: a file that is too long is refused, never cut.
- Loading parser code from a CDN at run time. Everything is bundled and served from our own site.

## Constraints

- Free to run: parsing is in the browser; Vercel functions only receive text. Vercel's request body limit is 4.5 MB, and the whole conversation is re-sent on each question.
- The masker (`@newmean-ai/pii` 1.7.2, `size: "medium"`) runs in the browser and is slow on long text. Its speed on a long statement is **not measured yet** (see "To measure first").
- The server leak check (`shared/leakCheck.ts`) refuses private values with a known format (listed under "Private formats" below). A statement is full of account and reference numbers.
- Maskline is Apache-2.0. The reference projects below cannot be copied: DocCloak is AGPL-3.0 and ChainAim-Private-Outcome-AI is PolyForm Strict (source-available). Their approach is reused, their code is not. The earlier product name still appears nowhere.
- Submission deadline is 2 Dec 2026; this is built before the deploy and README steps.

## Approaches

1. **Text only, three readers, in the browser (picked by the user).** unpdf (PDF), mammoth (DOCX) and exceljs (XLSX) are loaded only when a file is attached. Scans are refused. Free, small, keeps the privacy claim strict.
2. **Approach 1 plus OCR** for scans and photos (tesseract.js). Free, but slow, about 0.25 GB of memory per page, and misread characters can slip past the masker. Left for later.
3. **One library for everything (officeParser).** Less code, but 38 MB unpacked and less control over how table cells become text.

Dropped: OpenRouter file parsing (the raw file leaves the browser); embedding DocCloak (licence).

Reference for the reading step: ChainAim-Private-Outcome-AI's `services/paywall/scripts/extract.ts` uses the same three libraries in Node and has already met the problems below (scans, password-protected PDFs, formulas, table rows losing their headers). The spreadsheet library follows it: **exceljs 4.4.0 (MIT) instead of SheetJS**, because SheetJS's npm package is stuck at 0.18.5 and newer builds are only on its own site.

## Design

### Reading a file (`src/lib/extract.ts`, new)

`extractFile(file: File, opts?): Promise<Extracted>` where `Extracted = { type, text, detail, warnings }`. `detail` is for the screen ("3 pages", "2 sheets, 140 rows") and `warnings` are notes such as "1 of 3 pages has no text and was left out"; neither ever contains text from the file. Failures throw `FileRefused` with a user-ready message ending in "Nothing was sent."

- Type is decided by extension, then checked against the first bytes (`%PDF-` for PDF, `PK` for DOCX and XLSX). A mismatch is refused.
- **PDF:** unpdf `getDocumentProxy` + `extractText(pdf, { mergePages: false })`. Pages are joined with `--- page N ---` markers. A PDF where every page is empty is refused as a scan. Pages with no text among others are left out and reported in `warnings`.
- **Password-protected PDF** (my call; banks often send these): the page asks for the password in a field next to the file chip and passes it to pdf.js. The password is used in the browser only and is not kept after the file is read. A wrong password asks again.
- **DOCX:** mammoth `extractRawText`. An empty document is refused.
- **XLSX:** exceljs. Every sheet, with a `--- sheet N: name ---` marker. A formula cell gives its last saved result, never the formula; dates are written `YYYY-MM-DD`; a hyperlink gives its shown text; an error cell gives nothing.
- **CSV:** parsed in our own code (RFC 4180 quoting: quoted fields, separators and line breaks inside quotes; an unclosed quote is refused). The separator is detected (my call): of comma, semicolon and tab, the one that occurs most often outside quotes in the first non-empty line; comma on a tie.
- **Text encoding** for `.csv`, `.txt`, `.md` (my call): a UTF-16 byte-order mark means UTF-16; otherwise UTF-8 (a UTF-8 mark is dropped); if the bytes are not valid UTF-8, Windows-1252. Nothing else is guessed.
- **Tables are written "labelled"** (XLSX and CSV): a `Columns: a | b | c` line, then one block per row with one `Header: value` line per non-empty cell. The reason is detection: a row flattened to `Ravi Kumar 1975-06-02 123456789012` gives the masker no context, while `Name: Ravi Kumar` and `Account: 123456789012` do. The header row is always written out too, so a key/value sheet loses nothing.
- **Which row is the header** (my call; bank exports open with a few lines of bank name, holder and period): the first row whose number of non-empty cells is at least half that of the widest row in the sheet, and at least 2. Rows above it are written as plain lines, cells joined with ` | `, so they still reach the masker. If no row qualifies, columns are named `Column A`, `Column B` and every row is data.
- Images and old Office formats get their own refusal text that says what to do instead ("save it as .xlsx").
- Blank-line runs and trailing spaces are collapsed.
- Each parser is loaded with a dynamic `import()` so the first page load does not grow. The pdf.js worker comes from our bundle.

### Limits (my calls)

| Limit | Value | Where |
|---|---|---|
| File size | 10 MB | browser, before reading |
| Extracted text per file | 50,000 characters, before masking | browser, after reading; refused beyond it |
| Typed question | 4,000 characters, as today | browser |
| One user message (file + question), after masking | 60,000 characters | server `LIMITS.maxChars`, raised from 4,000; browser checks it before payment |
| Whole conversation, after masking | 250,000 characters, or lower if probe 2 says so | server, new `LIMITS.maxTotalChars`; browser checks it before payment |
| Turns | 40, as today | both |

250,000 characters is well under Vercel's 4.5 MB body limit and under the smallest free model context in the table (256,000 tokens). `maxAssistantChars` is 60,000 (16,000 until replies could be 4,000 tokens long).

Masking can make text longer (a 9-digit number becomes `[CUSTOM_123]`), so the two masked limits are checked in the browser on the composed, masked message, with their own refusal text, before QoreX is asked. The existing 4,000 check is already on masked text (`ChatPage.tsx:193`). The browser reads `maxChars` and `maxTotalChars` from `GET /api/config`, so the two sides cannot drift.

### How the file sits in the message

The message the AI sees, and that the receipt covers, is:

```
--- attached: <masked file name> ---
<masked file text>
--- end of attached file ---

<masked question>
```

The file comes first on purpose: Jev classifies the last 6,000 characters of the conversation, so the question must be at the end. `Turn` stays `{ role, masked }`; nothing in `transcript.ts`, the memo, `_receipt.ts` or the verify page changes. The file name is masked like any other text (names often hold a person's name).

A pure function `composeMessage(question, attachment | null): string` builds this string; the browser preview and the sent turn both come from it.

### Masking the file (`src/lib/maskFile.ts`, new)

1. The extracted text is split into chunks of about 2,000 characters at line breaks (a line is never cut). Chunks are masked one after another with the existing `masker.mask`, so one vault serves the whole conversation: a name in the question and in the file gets the same placeholder.
2. Progress is reported after each chunk as a percentage, and **Cancel** stops before the next chunk and removes the attachment.
3. **A second pass without the model.** A name first caught in chunk 30 is in the vault only from then on, so chunks 1 to 29 could still show it. After the last chunk, every chunk, the file name and the question are passed once more through a new `masker.remask(text)`, which applies only what the vault and the manual map already know (the `redactSpans` loop with no detected spans, then `applyManual`). It does not run the model, so it is fast. Inside one text the masker already guarantees this (`masker.ts:13-22`); `remask` restores the guarantee across chunks.
4. **Leftover leaks are masked automatically in the file text and the file name** (my call). After step 3, `findLeaks` runs on the result. Every hit (e-mail, card, 9+ digits) is passed to `masker.maskAlso`, then `remask` runs again, until `findLeaks` finds nothing. They become `[CUSTOM_n]` placeholders and are restored in the reply like any other. A statement can hold hundreds of such numbers, so asking the user about each is not workable.
   - The manual map is conversation-wide (`masker.ts:42-51`), so a number auto-masked from the file is also masked if the user later types it in a question. That is intended. A leak that appears only in a typed question is still shown to the user, as today.
   - Known cost: the leak check can take two dates side by side in flat text (`2026-11-01 2026-11-02`) for a card number when the digits pass the Luhn check, and they are then hidden from the AI. The server would refuse the message otherwise, and the leak check is not loosened for this.
5. Model masking runs once, when the file is attached, not on every keystroke. Editing the question masks only the question. "Mask this too" calls `maskAlso` and then `remask` on the file text; it does not run the model again.
6. Vault work grows with text length times the number of known values. If the per-keystroke question preview becomes slow after a large file, that is for probe 1 to show.

### The chat page

- Composer: a paperclip button and drag-and-drop onto the composer. `accept=".pdf,.docx,.xlsx,.csv,.txt,.md"`.
- After a file is chosen: a chip with the file name, `detail`, the number of masked values, and a remove button. While reading or masking: the percentage and Cancel. Warnings are listed under the chip.
- "AI will see" shows the masked question as today, plus a collapsed "Attached file as the AI will see it" block that opens to the masked file text. Selecting text there offers "Mask this too", as in the question preview.
- Send is disabled until the file's masking has finished. A question is still required; a file alone cannot be sent.
- In the thread, a sent message shows the question and a file chip; the file text is collapsed behind the chip. Switching the thread between "real" and "masked" view applies to the file text too.
- The thread already renders the real view from the masked text plus each placeholder's value (`Thread.tsx:55-76`), so the original file text is needed only while composing, and is dropped once the message is sent.

### Server (`api/chat.ts`)

- Limits: `maxChars` 60,000 for user turns and the new total-size check, both answered with the existing 400 by `parseTurns`, which already runs before the receipt check (`api/chat.ts:49-67`).
- `GET /api/config` also returns `maxChars` and `maxTotalChars`.
- `pickModels` takes the conversation's total characters and leaves out models whose `maxInputChars` (new, optional field in `free-models.json`, set from probe 2) is smaller. `maxTotalChars` is set so that at least two models in the table always accept a conversation of that size; so the list is never empty because of size, and nobody pays for a conversation no model can take.
- The receipt gate is untouched.
- **Private formats** (added on 2026-11-29, after PANs were found reaching the AI; the user's rule is that hiding private data matters more than showing amounts). `shared/leakCheck.ts` knows: e-mail addresses and UPI IDs; cards (in groups of four or 4-6-5/4-6-4, or with a valid check digit); PANs and TANs (compact in any case, or inside a GSTIN; PANs also with spaces, dashes, slashes or underscores); Indian mobile numbers, landlines with an area code, 8-digit landlines after a word such as "Phone", and numbers that start with `+` and a country code; IFSC codes; voter IDs, passports and vehicle numbers; full dates from 1900 to 2015 (possible dates of birth); three or more groups of four digits (such as Aadhaar); numbers of nine or more digits in pieces (such as `50100 123456`) or with commas; any 9 or more digits in a row; and 7 or 8 digits without commas or decimals (short account numbers; a lone `.0` does not count as decimals).
  - The checks read a plain copy of the text (`shared/plainCopy.ts`): invisible characters removed, every kind of space and dash made the same, and full-width forms and Arabic, Persian and main Indian-script digits turned into ordinary ones. Matches are then found in the original text. Look-alike letters from other alphabets, such as Cyrillic, are not converted.
  - The masker hides each of these whole, in files, file names and typed questions, whatever the model found and after the amount rule, so a private value always wins over an amount (`src/lib/privateSpans.ts`). The page checks again before payment, and the server before the AI call.
  - Ordinary values with the same shape are hidden too, such as a 7-digit order number, a reference such as `LN-2026-88431`, an old date, or whole numbers side by side that together have nine or more digits. An amount directly after an Aadhaar or other number in groups of four can be hidden with it. They are restored in the answer.
  - Not covered by a format: names, addresses, account numbers of 6 digits or fewer, or of 8 digits or fewer in pieces; private values split across lines; 8-digit landlines without a word for a phone; lower-case PANs with separators whose fourth letter is not a real PAN type, or that end in a separate "a" or "i" before another word; birth dates after 2015 or with a two-digit year, PINs, OTPs and passwords. They depend on the model and the user's own check.
  - `web/scripts/check-privacy.ts` (real model, made-up data, 2026-11-29): for each kind, 20 values in each of 5 files and 20 typed questions. All 15 kinds with a format were hidden (1,800 checks). So were all 120 addresses. **6 of 120 names stayed visible.** This is a test result, not a guarantee.
  - A separate review tried to get past the first version (ddb1cc9). It found other separators, invisible and full-width characters, unusual groupings and `.0` endings that did; a card followed by decimals that was no longer hidden whole; a slow search for `@`; and a joined date of birth that could uncover text. All are fixed with tests, except for what "Not covered" lists. The fixes have not had a second separate review. On 150,000 random texts, joining values left nothing uncovered.
  - Addresses are now read outwards from the `@`. Before, long text without spaces kept the leak check busy for 28 seconds in a test.
- Added on 2026-11-29, after a paid file question got an empty reply, then a 429:
  - A conversation counts as a file conversation once any user message has a file, so follow-ups are included. It goes only to the models marked `attachments` in `free-models.json` (nemotron-3-ultra, nemotron-3.5-super-vl, ernie-5.5-flash) and skips Jev, whose answer would not be used.
  - `max_tokens` is 4,000 (it was 1,500). An empty reply tries the remaining models within the same paid request. All attempts share 45 seconds.
  - One AI reply can be up to 60,000 characters. The page refuses a follow-up to a longer reply before payment.
  - Errors for the server log hold no reply text.
  - APInex was built as the provider for file questions, then dropped: its free models need a top-up of at least $5. OpenRouter is still the only provider.
  - OpenRouter's daily free limit (429) still applies. These changes have automated tests; live paid file questions are not done yet.

### Transcript and verify

Unchanged. A transcript with a file is larger; nothing else differs. An edit inside the file's text breaks the hash exactly like an edit to the question.

## Also in this build: formatted replies

Asked for by the user on 2026-11-28: the models answer in Markdown, and today the page shows the raw `**`, `#` and `|` characters. Replies are to read as in ChatGPT: headings, bold, lists, tables, code blocks.

- **Where:** the AI's answer in the thread (`Thread.tsx`, the `.answer` block), in both views ("yours" and "AI's"). The user's question and the attached file text stay plain text: what the user typed is shown as typed.
- **How (my call):** `react-markdown` 10.1.0 with `remark-gfm` 4.0.1 (both MIT) for tables, strikethrough and task lists. Loaded with the chat page; no CDN.
- **Display only.** The stored and hashed text is still the raw masked reply. Transcripts, receipts and the verify page are untouched.
- **Placeholders keep working inside formatting.** A small remark plugin splits every text node at placeholders, so `**[PERSON_1]**` is bold and still restores (your view) or can be pressed and held (AI's view), exactly as `Segments` does now. Inline code and code blocks get the same treatment through their component. The plugin runs on the parsed tree, so a placeholder is never read as a Markdown link label. The pure splitting logic is shared with `Segments`.
- **Nothing in a reply may make the browser fetch anything.** This is a privacy rule, not styling: in your view the reply holds restored real values, and a Markdown image whose URL contains one would send it to another server the moment it is drawn.
  - Images are not drawn. The alt text is shown with the URL beside it as text.
  - Raw HTML in a reply is shown as text, never as elements (`react-markdown`'s default; `rehype-raw` is not added).
  - Links are drawn, open in a new tab with `rel="noreferrer noopener"`, and only `http`, `https` and `mailto` targets are kept. A placeholder inside a link target is left as the placeholder, never restored into the address.
- **Look:** headings, lists, tables (scrolling sideways when wide), block quotes and code blocks styled inside `.answer` with the page's existing type and colours. Headings are sized down so an answer's `#` is not larger than the page's own headings.
- **Tests:** a heading, bold, a list and a GFM table render as elements; a placeholder inside bold, inside a table cell and inside a code block restores in your view and peeks in the AI's view; `<img src=x onerror=...>` and `<script>` appear as text; `![a](http://x/[PERSON_1])` draws no `img`; a `javascript:` link has no `href`.

## Later: scans

Not built now. When scans and photos are wanted, the planned OCR is LlamaIndex's OCRia-nano-1 through LiteParse's WebAssembly build (LiteParse is Apache-2.0), preferred over tesseract.js: it runs in the browser, its Latin-only models are about 1.5 MB, and it rebuilds tables. Before adding it:

- Its model licence is a modified OpenRAIL, not open source: no use by an entity with more than $2M in revenue or funding except for personal or research use, no use in a service that competes with LlamaIndex's parsing products, attribution required, restrictions passed on. The weights cannot go under this repository's Apache-2.0 licence.
- OCR misreads can slip past the masker; try it on a real scanned statement first and count the misread names and numbers.
- The model's hash should be added to `MaskPolicy`, like the masker's.

`extractFile` is the only place that would change.

## To measure first

Before the UI is built, two short probes decide whether the limits above hold:

1. **Masker speed:** time `masker.mask` on a 50,000-character labelled statement in Chrome. If it takes more than about 2 minutes, lower the per-file limit until it does not, and say so in the README.
2. **Free models with long input:** send a masked conversation of 60,000, 120,000 and 250,000 characters to each model in `api/free-models.json`. A model that refuses, takes longer than 60 s (the Vercel function limit) or hits a token-per-minute limit at a size gets the largest size it passed as its `maxInputChars`. `maxTotalChars` becomes the largest probed size that at least two models passed. If that is below 60,000, the per-file limit is lowered to fit and the README says so.

### Measured (2026-11-28)

- **Probe 2, free models** (`web/scripts/probe-long-input.ts`, two runs). With a one-line question, nemotron-3-ultra, nemotron-3.5-super-vl and ernie-5.5-flash answered correctly at 60,000, 120,000 and 250,000 characters (up to about 153,000 prompt tokens, 1 to 6 s). nemotron-3.5-lightning failed at 120,000 (`maxInputChars` 60,000); lfm-3-1.7b answered only the 2,000-character control (`maxInputChars` 2,000); both gemma models were rate-limited at every size, so their limit is unknown. `maxTotalChars` stays 250,000. A first run with "How many rows are there?" got empty replies from most models: they spent all 1,500 tokens reasoning (`finish_reason: length`). A heavy question over a long file can still end that way.
- **Probe 1, masker speed.** A 49,870-character labelled statement (502 rows, made-up names) took 34.5 s from choosing the file to the chip, in the app's own browser pane while it was hidden (timers throttled, so this is an upper bound). The masked text was 54,300 characters with 713 values masked. The 50,000 limit stays. All 502 dates were masked as `[FINANCIAL_n]` by the model, and one surname stayed visible where the model caught only the first name. A 50,000-character CSV is refused, because writing its rows labelled makes it longer than 50,000.

## Honest limits (for the README)

- Only text is read. A scanned statement or a photo is refused.
- The masker can miss a value. The leak check catches only the private formats listed above; it cannot catch a missed name or address. The user can read the masked file before paying and mask anything by hand.
- Amounts that match exact rules are kept visible to the AI, so it can do sums, unless the same value was already masked elsewhere in the chat: see [visible amounts](design-visible-amounts.md). Those rules are not part of the on-chain policy, which names only the masking model. Anything else is up to the model: it often masks dates, usually leaves merchant names, and can still hide an amount in another layout, so a total can be wrong. A pattern of transactions can still say something about a person.
- A formula with no saved result is empty; text inside pictures in a document is not read.

## Testing

- `extract.ts`: fixtures built in the test (a small PDF with text, an empty-text PDF, a DOCX with a table, an XLSX with two sheets, a formula and a date, a CSV with quoted commas and line breaks). Each refusal has a test, and each refusal message is checked to hold no value from the file.
- `maskFile.ts` with a fake masker: chunks never cut a line; one vault across chunks; progress and cancel; the auto-mask loop ends with `findLeaks` empty.
- `composeMessage`: file first, question last; the same string is previewed and sent.
- `api/chat`: 60,000 accepted, 60,001 refused; total over 250,000 refused; both before the receipt check.
- `ChatPage`: send disabled while masking; a refused file shows its message and QoreX is never asked; the hash in the memo covers the file text.
- Manual: a bank-statement-style PDF and an XLSX in Chrome with QoreX on testnet; Network tab shows no request carrying the file; the transcript verifies; one letter changed inside the file text shows a mismatch.

## Left to the builder

- Exact wording of messages, the chip and progress styling, the paperclip icon, within the current look.
- Whether chunk masking runs in a Web Worker, if probe 1 shows the page freezing.
- Pinning exact library versions (unpdf 2.2.3, mammoth 1.13.0, exceljs 4.4.0 were current on 2026-11-28) and the Vite settings each needs in the browser.
