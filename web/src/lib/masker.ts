import { createRedactor, createVault } from "@newmean-ai/pii";
import { addManual, applyManual, restoreManual, type ManualMap } from "./manualMask";

export type Masker = {
  mask(text: string): Promise<{ masked: string; count: number }>;
  maskAlso(value: string): void;
  restore(text: string): { text: string; unrestored: string[] };
  modelSha256: string;
  verified: boolean;
  reset(): void;
};

const PLACEHOLDER = /\[[A-Z_0-9]+_\d+\]/g;

export const placeholdersIn = (text: string): string[] => text.match(PLACEHOLDER) ?? [];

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
    async mask(text) {
      const { text: redacted } = await redactor.redact(text, { vault });
      const masked = applyManual(redacted, manual);
      return { masked, count: new Set(placeholdersIn(masked)).size };
    },
    maskAlso(value) {
      manual = addManual(manual, value);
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
