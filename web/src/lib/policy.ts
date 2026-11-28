import { createPublicClient, defineChain, http, isAddress, type Address } from "viem";

export type MaskPolicyInfo = { id: number; library: string; modelSize: string; modelSha256: string; labels: string };

const EVM_CHAIN_ID = 9800;
const EVM_RPC_URL = import.meta.env.VITE_QORE_EVM_RPC_URL ?? "https://evm-testnet.qore.host";
const POLICY_ADDRESS = import.meta.env.VITE_MASK_POLICY_ADDRESS as string | undefined;

const maskPolicyAbi = [
  { type: "function", name: "policyCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  {
    type: "function",
    name: "getPolicy",
    stateMutability: "view",
    inputs: [{ name: "id", type: "uint256" }],
    outputs: [
      {
        type: "tuple",
        components: [
          { name: "maskLibrary", type: "string" },
          { name: "modelSize", type: "string" },
          { name: "modelSha256", type: "bytes32" },
          { name: "labels", type: "string" },
          { name: "addedAt", type: "uint64" },
        ],
      },
    ],
  },
] as const;

const qorechainTestnetEvm = defineChain({
  id: EVM_CHAIN_ID,
  name: "QoreChain testnet EVM",
  nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: [EVM_RPC_URL] } },
});

export class PolicyNotConfigured extends Error {}

/** Reads the newest policy (id = policyCount()) from MaskPolicy on the testnet EVM. */
export async function readCurrentPolicy(address: string | undefined = POLICY_ADDRESS): Promise<MaskPolicyInfo> {
  if (!address || !isAddress(address)) throw new PolicyNotConfigured("VITE_MASK_POLICY_ADDRESS is not set to a contract address");
  const client = createPublicClient({ chain: qorechainTestnetEvm, transport: http(EVM_RPC_URL) });
  const contract = { address: address as Address, abi: maskPolicyAbi } as const;
  const count = await client.readContract({ ...contract, functionName: "policyCount" });
  if (count === 0n) throw new Error("MaskPolicy holds no policy yet");
  const p = await client.readContract({ ...contract, functionName: "getPolicy", args: [count] });
  return { id: Number(count), library: p.maskLibrary, modelSize: p.modelSize, modelSha256: p.modelSha256, labels: p.labels };
}

const normalise = (hex: string) => hex.trim().toLowerCase().replace(/^0x/, "");

export function modelMatches(policySha: string, loadedSha: string): boolean {
  const a = normalise(policySha);
  const b = normalise(loadedSha);
  return a.length > 0 && a === b;
}
