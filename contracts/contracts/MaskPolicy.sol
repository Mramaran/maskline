// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

/// @title MaskPolicy
/// @notice Numbered records of which masking model Maskline uses. Each receipt names a policy
///         number, and the page compares the model it loaded with the current policy.
///         Writes are ordinary (classical) EVM transactions.
contract MaskPolicy {
    /// @dev `maskLibrary` because `library` is a reserved word in Solidity.
    struct Policy {
        string maskLibrary;
        string modelSize;
        bytes32 modelSha256;
        string labels;
        uint64 addedAt;
    }

    address public immutable owner;
    Policy[] private policies;

    event PolicyAdded(uint256 indexed id, bytes32 modelSha256);

    error NotOwner();
    error UnknownPolicy(uint256 id);

    constructor() {
        owner = msg.sender;
    }

    /// @return id The new policy's number; ids start at 1.
    function addPolicy(
        string calldata maskLibrary,
        string calldata modelSize,
        bytes32 modelSha256,
        string calldata labels
    ) external returns (uint256 id) {
        if (msg.sender != owner) revert NotOwner();
        policies.push(Policy(maskLibrary, modelSize, modelSha256, labels, uint64(block.timestamp)));
        id = policies.length;
        emit PolicyAdded(id, modelSha256);
    }

    function policyCount() external view returns (uint256) {
        return policies.length;
    }

    function getPolicy(uint256 id) external view returns (Policy memory) {
        if (id == 0 || id > policies.length) revert UnknownPolicy(id);
        return policies[id - 1];
    }
}
