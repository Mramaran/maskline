// Deploys MaskPolicy and records policy #1 from scripts/mask-policy.json.
// Testnet: open an EVM window first (pnpm window open, wait ~10 s), then
//   pnpm deploy:policy --network qorechainTestnet
// Without --network it runs on Hardhat's simulated chain (a dry run).
import { readFileSync } from "node:fs";

import { network } from "hardhat";

type PolicyFile = { maskLibrary: string; modelSize: string; modelSha256: `0x${string}`; labels: string };

const policy = JSON.parse(readFileSync(new URL("./mask-policy.json", import.meta.url), "utf8")) as PolicyFile;
if (!/^0x[0-9a-f]{64}$/.test(policy.modelSha256)) throw new Error("mask-policy.json: modelSha256 must be 0x + 64 lowercase hex");

const { viem, networkName } = await network.getOrCreate();
const publicClient = await viem.getPublicClient();
const chainId = await publicClient.getChainId();
console.log(`network ${networkName}, chain id ${chainId}`);

const contract = await viem.deployContract("MaskPolicy");
console.log(`MaskPolicy deployed at ${contract.address}`);

const hash = await contract.write.addPolicy([policy.maskLibrary, policy.modelSize, policy.modelSha256, policy.labels]);
const receipt = await publicClient.waitForTransactionReceipt({ hash });
if (receipt.status !== "success") throw new Error(`addPolicy failed in tx ${hash}`);
console.log(`addPolicy tx ${hash}, block ${receipt.blockNumber}`);

const count = await contract.read.policyCount();
const stored = await contract.read.getPolicy([count]);
if (stored.modelSha256 !== policy.modelSha256) throw new Error("read-back sha256 differs from mask-policy.json");
console.log(`policy #${count} reads back: ${stored.maskLibrary}, ${stored.modelSize}, ${stored.modelSha256}`);
console.log(`\nPut this in web/.env and the README:\nVITE_MASK_POLICY_ADDRESS=${contract.address}`);
