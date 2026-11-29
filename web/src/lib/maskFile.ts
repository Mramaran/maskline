import { findLeaks } from "../../shared/leakCheck";
import type { Masker } from "./masker";
import { FileRefused } from "./tables";

export type MaskedFile = { maskedName: string; maskedText: string; autoMasked: number };

const CHUNK_CHARS = 2000;
const LEAK_ROUNDS = 20;

/** Splits at line breaks only; the chunks joined give the input back. A line longer than `size` is one chunk. */
export function chunkText(text: string, size = CHUNK_CHARS): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const line of text.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    if (current && current.length + line.length >= size) {
      chunks.push(current);
      current = "";
    }
    current += line;
  }
  if (current) chunks.push(current);
  return chunks;
}

const aborted = () => new DOMException("Masking was cancelled.", "AbortError");
const nextTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Masks e-mail addresses, card numbers and long digit runs the model left in the name or the text, as hand-masked
 * values, until the leak check finds nothing. Returns how many values it masked.
 */
function maskLeaks(masker: Masker, m: { maskedName: string; maskedText: string }): { maskedName: string; maskedText: string; added: number } {
  let { maskedName, maskedText } = m;
  const seen = new Set<string>();
  for (let round = 0; round < LEAK_ROUNDS; round++) {
    const hits = [
      ...findLeaks(maskedName).map((l) => maskedName.slice(l.start, l.end)),
      ...findLeaks(maskedText).map((l) => maskedText.slice(l.start, l.end)),
    ];
    if (hits.length === 0) return { maskedName, maskedText, added: seen.size };
    for (const hit of hits) {
      seen.add(hit);
      masker.maskAlso(hit);
    }
    maskedName = masker.remask(maskedName);
    maskedText = masker.remask(maskedText);
  }
  throw new FileRefused("Some numbers or e-mail addresses in this file could not be masked, so it cannot be sent safely. Nothing was sent.");
}

/**
 * Masks an attached file in this browser: the name, then the text chunk by chunk with the model (one vault for the
 * whole conversation), then once more without the model so a value first caught late is masked everywhere, then
 * leftover leaks. Clear amounts in the text stay visible, so the AI can do sums. Rejects with an `AbortError` when `signal` is aborted.
 */
export async function maskFile(
  masker: Masker,
  file: { name: string; text: string },
  opts: { onProgress?: (percent: number) => void; signal?: AbortSignal } = {},
): Promise<MaskedFile> {
  const { signal, onProgress } = opts;
  if (signal?.aborted) throw aborted();
  const name = (await masker.mask(file.name)).masked;
  const chunks = chunkText(file.text);
  const masked: string[] = [];
  for (const chunk of chunks) {
    if (signal?.aborted) throw aborted();
    masked.push((await masker.mask(chunk, { keepAmounts: true })).masked);
    onProgress?.(Math.round((masked.length / chunks.length) * 100));
    await nextTick();
  }
  if (signal?.aborted) throw aborted();
  const second = { maskedName: masker.remask(name), maskedText: masked.map((c) => masker.remask(c)).join("") };
  const { maskedName, maskedText, added } = maskLeaks(masker, second);
  return { maskedName, maskedText, autoMasked: added };
}

/** After a value was masked by hand: applies it to the file's name and text, then masks leftover leaks. No model call. */
export function remaskFile(masker: Masker, m: MaskedFile): MaskedFile {
  const { maskedName, maskedText, added } = maskLeaks(masker, { maskedName: masker.remask(m.maskedName), maskedText: masker.remask(m.maskedText) });
  return { maskedName, maskedText, autoMasked: m.autoMasked + added };
}
