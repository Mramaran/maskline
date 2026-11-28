import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";

const SHA = "0xa84ba05d2e98e51c6d1a10cc898285862e98c02e1c5604f0a1be0e367e46c6ad";
const ARGS = ["@newmean-ai/pii 1.7.2", "medium", SHA, "PERSON,EMAIL,PHONE"] as const;

describe("MaskPolicy", async () => {
  const { viem } = await network.create();
  const [owner, other] = await viem.getWalletClients();

  it("the owner adds a policy with id 1 and reads it back", async () => {
    const policy = await viem.deployContract("MaskPolicy");
    await policy.write.addPolicy([...ARGS]);
    assert.equal(await policy.read.policyCount(), 1n);
    const p = await policy.read.getPolicy([1n]);
    assert.equal(p.maskLibrary, ARGS[0]);
    assert.equal(p.modelSize, ARGS[1]);
    assert.equal(p.modelSha256, ARGS[2]);
    assert.equal(p.labels, ARGS[3]);
    assert.ok(p.addedAt > 0n);
  });

  it("emits PolicyAdded with id 1", async () => {
    const policy = await viem.deployContract("MaskPolicy");
    await viem.assertions.emitWithArgs(policy.write.addPolicy([...ARGS]), policy, "PolicyAdded", [1n, SHA]);
  });

  it("only the owner can add a policy", async () => {
    const policy = await viem.deployContract("MaskPolicy");
    const asOther = await viem.getContractAt("MaskPolicy", policy.address, { client: { wallet: other } });
    await viem.assertions.revertWithCustomError(asOther.write.addPolicy([...ARGS]), policy, "NotOwner");
    assert.equal((await policy.read.owner()).toLowerCase(), owner.account.address.toLowerCase());
  });

  it("unknown ids revert with UnknownPolicy", async () => {
    const policy = await viem.deployContract("MaskPolicy");
    await policy.write.addPolicy([...ARGS]);
    await viem.assertions.revertWithCustomErrorWithArgs(policy.read.getPolicy([0n]), policy, "UnknownPolicy", [0n]);
    await viem.assertions.revertWithCustomErrorWithArgs(policy.read.getPolicy([2n]), policy, "UnknownPolicy", [2n]);
  });
});
