// GET /api/config: the public values the page needs to build a payment.
import { LIMITS } from "../shared/limits";
import { maxTotalCharsFor, type FreeModel } from "./_route";
import { receiptConfigFromEnv } from "./chat";
import freeModels from "./free-models.json";

type Env = Record<string, string | undefined>;
export type PublicConfig = { serviceAddress: string; priceUqor: string; chatReady: boolean; filesReady: boolean; maxChars: number; maxTotalChars: number };

export function configFromEnv(env: Env): PublicConfig {
  const c = receiptConfigFromEnv(env);
  return {
    serviceAddress: c.serviceAddress,
    priceUqor: c.priceUqor.toString(),
    chatReady: !!env.OPENROUTER_API_KEY?.trim(),
    filesReady: !!env.APINEX_API_KEY?.trim(),
    maxChars: LIMITS.maxChars,
    maxTotalChars: maxTotalCharsFor(freeModels.models as FreeModel[]),
  };
}

type VercelResponse = { status(code: number): VercelResponse; json(body: unknown): void; setHeader(name: string, value: string): void };

export default function handler(_req: unknown, res: VercelResponse) {
  res.setHeader("cache-control", "no-store");
  res.status(200).json(configFromEnv(process.env));
}
