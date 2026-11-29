# Maskline: amounts in attached files stay visible to the AI

Status: approved by the user on 2026-11-29 ("Tables and PDFs") and built on `feat/attachments`. Adds to [attachments](design-attachments.md). Paid checks with the XLSX and PDF are not done yet.

## Why

The attachments design says amounts stay visible to the AI, so it can do sums. In the made-up test files they often do not: 41 of 41 are hidden in the XLSX, 4 of 40 in the PDF, and 118 of 1,004 Amount and Balance values in the long TXT. The user pays, and the total can then be missing, or wrong without any warning.

The cause is the masking model, which labels amounts FINANCIAL. In the four PDF rows it joins the reference number and the amount into one value. Repeats of known values were not a cause in these files.

## Goals

- Amounts stay visible in clearly labelled cells and at the end of dated rows.
- Account, card, phone and reference numbers stay masked. Anything unclear stays masked.

## Non-goals

- Typed questions. They are masked as before.
- Names the model misses, such as "Raman" in the long TXT.
- Adding up totals in the browser.
- Other date formats, amounts in running text, and PDF rows that end in anything other than the amounts.

## Rules

They apply only to the text of attached files, not to the file name.

1. **Labelled value.** A line `Heading: value`, where the whole value is money. Ignoring case, the heading is exactly Amount, Debit, Credit, Balance, Total, Withdrawal or Deposit. A simple plural is also allowed, and so is a currency in brackets (INR, Rs, USD, EUR or GBP), such as `Amount (INR)`. "Account balance" does not count. This covers XLSX, CSV and labelled text.
2. **Money.** At most 8 digits before the decimal point, and at most 2 after it. An optional sign, commas between groups of digits, and an optional ₹, $, €, £, INR or Rs at the front are allowed.
3. **Dated row.** A line that starts with a date (`2026-10-07`, `07/10/2026`, `07-10-2026` or `07 Oct 2026`) and ends with one or two amounts. Each has exactly two decimals and a space before it, and follows rule 2. Two cover an amount and a balance.
4. **What is lifted.** Only the model's own FINANCIAL label (`source: "model"`), and only from the amount itself. The rest of a joined value stays masked. Names, e-mail addresses, pattern matches (such as cards) and values masked by hand stay masked. So does a value already masked elsewhere in the chat if it is the same as the amount.
5. **After that.** The existing steps still run: the second pass over known values, then the leak check, and the server's own leak check.

Builder's calls, for the user to check:

- The rule runs on the model's spans after `tightenSpans`, before anything is numbered or remembered, so an amount it lifts is never stored as a hidden value.
- A joined value is cut at the amount. The leftover parts lose spaces at their ends, and a part with no letters or digits is dropped.
- Private formats always win (2026-11-29; the user: "PII masking is more imporatnt than the amount reveal"). They are hidden after this rule runs, so it cannot uncover them. A plain number of 7 or 8 digits is no longer money without commas or decimals, because it may be an account number. This narrows rule 2.
- Two stricter limits, added after the privacy review. A value of two or more whole digits that starts with 0, such as `0042`, is not money. In a dated row, the end of a number written with spaces, such as `1 234.56`, is not an amount, because `234.56` alone would be wrong.
- Chunks are cut only at line breaks, so a row is never split between chunks.
- Rules 1 and 3 read any attached file's extracted text, not just tables and PDFs. Only lines in these exact shapes are affected.

## Approaches

- **Labelled values and dated rows (chosen).** Fixes all the test files in the prototype. PDFs have no reliable headings, so a short private number such as `1234.56` at the end of a dated row would be visible.
- **Labelled values only.** Safer, but PDF totals could still be wrong, and the page would need a warning before payment.
- **Show every money-like number.** Rejected: it could show PINs and other short private numbers.
- **Add up totals in the browser.** Rejected: more work, and it answers only some questions.

## Measured (2026-11-29)

`web/scripts/check-amounts.ts` runs the page's own extraction and `maskFile`, including the second pass and the leak check, and sends nothing. Results on the made-up files:

| File | Amounts visible before | Amounts visible now | Numbers of 9+ digits visible now | Leaks found |
|---|---|---|---|---|
| `statement.xlsx` | 0 of 41 | 41 of 41 | 0 of 29 | 0 |
| `statement.pdf` | 36 of 40 | 40 of 40 | 0 of 29 | 0 |
| `statement-50k.txt` | 886 of 1,004 | 1,004 of 1,004 | 0 of 502 | 0 |
| `made-up-statement.csv` | 14 of 14 | 14 of 14 | none in the file | 0 |

The "before" counts come from the throwaway script below. In the page, a CSV with whole-number amounts showed its amounts while the names, account and references stayed masked, and an amount masked by hand was hidden. These results cover made-up files only; real statements vary.

## Earlier prototype

A throwaway script tried the rules with the real model, for PDF dates like `2026-10-07` only. Hidden amounts went to 0 in all four test files, and every number of 9 or more digits stayed masked. It skipped the second pass and the leak check, so the real version was measured through `maskFile` (above).

## Known limits

- A short private number, such as a PIN, under "Amount" would be visible to the AI. Before paying, the user can check "Attached file as the AI will see it" and mask it by hand.
- Some layouts still hide amounts. When a short number or a phone number comes just before the amount, such as `chq 004521 3271.00`, the model and a pattern can label them together as one value, or the model can label it PHONE. Rule 4 keeps all of it masked. In the privacy review, only 24 of 40 amounts were visible in one such file, so totals can be incomplete. Changing this needs the user's decision.
- If a value was already masked elsewhere in the chat, an amount equal to it stays masked.
- The on-chain policy names the masking model, which does not change. It does not say that this rule is used.

## Testing

- **Unit tests:** each heading and date format; the money limits; near misses that must stay masked (other headings, 9 or more digits, three decimals, a percentage, an undated row, one decimal at the end of a row); joined values; and other labels and sources.
- **With the real model, through `maskFile`:** small made-up files check that amounts show, and that account, card, phone and reference numbers do not, including a reference joined to an amount.
- **Before any paid test:** count visible amounts in the four files in `manual-check/` locally. The target is all of them, with every number of 9 or more digits masked and no leaks found. Do not use the long TXT in a paid test until the "Raman" problem is fixed.
