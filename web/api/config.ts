// GET /api/config: the public values the page needs to build a payment.
import { receiptConfigFromEnv } from "./chat";

type Env = Record<string, string | undefined>;
export type PublicConfig = { serviceAddress: string; priceUqor: string; chatReady: boolean };

export function configFromEnv(env: Env): PublicConfig {
  const c = receiptConfigFromEnv(env);
  return { serviceAddress: c.serviceAddress, priceUqor: c.priceUqor.toString(), chatReady: !!env.OPENROUTER_API_KEY?.trim() };
}

type VercelResponse = { status(code: number): VercelResponse; json(body: unknown): void; setHeader(name: string, value: string): void };

export default function handler(_req: unknown, res: VercelResponse) {
  res.setHeader("cache-control", "no-store");
  res.status(200).json(configFromEnv(process.env));
}
