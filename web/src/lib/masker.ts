import { applyRedaction, createRedactor, createVault, withVaultSpans, type Span, type Vault } from "@newmean-ai/pii";
import { keepAmounts } from "./amounts";
import { addManual, applyManual, restoreManual, type ManualMap } from "./manualMask";
import { placeholdersIn } from "./placeholders";
import { addPrivateSpans } from "./privateSpans";
import { tightenSpans } from "./tightenSpans";

const sameSpans = (x: Span[], y: Span[]) => x.length === y.length && x.every((s, i) => s.start === y[i].start && s.end === y[i].end);

/**
 * What `redactor.redact(text, { vault })` does in @newmean-ai/pii 1.7.2, but on spans we tightened first: the library's own
 * path cannot take corrected spans. Known values join the spans, the found values are numbered in the vault, and the
 * vault is asked again until no new occurrence turns up (a repeated name the model missed the second time).
 */
function redactSpans(text: string, found: Span[], vault: Vault, keep?: ReadonlySet<string>): string {
  let spans = withVaultSpans(text, found, vault);
  let out = applyRedaction(text, spans, { vault, keep });
  for (;;) {
    const next = withVaultSpans(text, spans, vault);
    if (sameSpans(next, spans)) return out;
    spans = next;
    out = applyRedaction(text, spans, { vault, keep });
  }
}

export type Masker = {
  /** `keepAmounts`: for a file's text only. Amounts the model alone called FINANCIAL stay visible (see amounts.ts). */
  mask(text: string, opts?: { keepAmounts?: boolean }): Promise<{ masked: string; count: number }>;
  maskAlso(value: string): void;
  /** Applies only what the vault and the hand-masked values already know; no model call. Safe on masked text. */
  remask(text: string): string;
  restore(text: string): { text: string; unrestored: string[] };
  modelSha256: string;
  verified: boolean;
  reset(): void;
};

export async function createMasker(opts: { modelUrl?: string; fetch?: typeof fetch }): Promise<Masker> {
  const redactor = await createRedactor({
    size: "medium",
    regex: true,
    verify: true,
    modelUrl: opts.modelUrl,
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
  });
  const vault = createVault();
  let manual: ManualMap = new Map();

  return {
    async mask(text, opts) {
      const found = tightenSpans(text, await redactor.detect(text));
      // Last, so that nothing uncovers a private value.
      const spans = addPrivateSpans(text, opts?.keepAmounts ? keepAmounts(text, found) : found);
      const redacted = redactSpans(text, spans, vault);
      const masked = applyManual(redacted, manual);
      return { masked, count: new Set(placeholdersIn(masked)).size };
    },
    maskAlso(value) {
      manual = addManual(manual, value);
    },
    // Placeholders already in the text are kept as they are; without `keep` the library would escape them.
    remask(text) {
      return applyManual(redactSpans(text, [], vault, new Set(placeholdersIn(text))), manual);
    },
    restore(text) {
      const restored = vault.restore(restoreManual(text, manual));
      return { text: restored, unrestored: placeholdersIn(restored) };
    },
    modelSha256: redactor.info.files.model.sha256,
    verified: redactor.info.verified,
    reset() {
      vault.clear();
      manual = new Map();
    },
  };
}
