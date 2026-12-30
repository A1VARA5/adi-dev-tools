// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title ADIPaymaster
 * @notice ERC-4337 Paymaster template for ADI Chain.
 *         Pays the gas for smart accounts you picked. Nobody else, or a stranger
 *         would empty your deposit in an afternoon.
 *
 * @dev Important ADI-specific notes:
 *      - ADI uses ADI token as the native gas token, NOT ETH.
 *      - The ERC-4337 EntryPoints are deployed, but ADI runs no bundler and no paymaster.
 *        Bring your own bundler, or a provider that supports chain 36900 or 99999.
 *      - EIP-7702 works on mainnet and testnet and is often the simpler road.
 *
 *      EntryPoint addresses (same on testnet and mainnet):
 *        v0.7 — 0x0000000071727De22E5E9d8BAf0edAc6f37da032
 *        v0.8 — 0x4337084d9e255ff0702461cf8895ce9e3b5ff108
 *
 *      This is a minimal sponsoring paymaster. For production use, extend with:
 *        - A look at which contract the account wants to call
 *        - Per-user gas limits, an allowed account can still use up the deposit
 *        - ERC-20 token payment (user pays in ERC-20, paymaster covers ADI gas)
 *
 * @example
 *   // Deploy against EntryPoint v0.7
 *   const paymaster = await deployContract("ADIPaymaster",
 *     ["0x0000000071727De22E5E9d8BAf0edAc6f37da032"]
 *   );
 *   // Fund via depositToEntryPoint()
 *   // Stake via addStake() before going live
 *   // Then allowSender(smartAccount, true) for everybody you want to pay for
 */

/// @dev Minimal IEntryPoint interface — only what the paymaster needs.
interface IEntryPoint {
    function depositTo(address account) external payable;
    function getDepositInfo(address account) external view returns (
        uint112 deposit, bool staked, uint112 stake, uint32 unstakeDelaySec, uint48 withdrawTime
    );
    function addStake(uint32 unstakeDelaySec) external payable;
    function unlockStake() external;
    function withdrawStake(address payable withdrawAddress) external;
    function withdrawTo(address payable withdrawAddress, uint256 withdrawAmount) external;
}

/// @dev Minimal UserOperation struct (v0.7).
struct PackedUserOperation {
    address sender;
    uint256 nonce;
    bytes initCode;
    bytes callData;
    bytes32 accountGasLimits;
    uint256 preVerificationGas;
    bytes32 gasFees;
    bytes paymasterAndData;
    bytes signature;
}

contract ADIPaymaster {
    address public immutable owner;
    IEntryPoint public immutable entryPoint;

    event Deposited(address indexed depositor, uint256 amount);
    event SenderUpdated(address indexed sender, bool allowed);

    error Unauthorized();
    error NotEntryPoint();
    error SenderNotAllowed(address sender);

    /// @dev Smart accounts this paymaster pays for. Starts empty, so it starts by paying for nobody.
    mapping(address => bool) public allowedSenders;

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    modifier onlyEntryPoint() {
        if (msg.sender != address(entryPoint)) revert NotEntryPoint();
        _;
    }

    constructor(address _entryPoint) {
        owner = msg.sender;
        entryPoint = IEntryPoint(_entryPoint);
    }

    // ─── ERC-4337 Paymaster Interface ─────────────────────────────────────────

    /**
     * @notice Called by EntryPoint before execution.
     *         Returns context passed to postOp. Reverts to reject sponsorship.
     */
    function validatePaymasterUserOp(
        PackedUserOperation calldata userOp,
        bytes32, /* userOpHash */
        uint256 /* maxCost */
    ) external view onlyEntryPoint returns (bytes memory context, uint256 validationData) {
        if (!allowedSenders[userOp.sender]) revert SenderNotAllowed(userOp.sender);
        // validationData = 0 means valid immediately, no time bounds
        return (abi.encode(userOp.sender), 0);
    }

    /**
     * @notice Called by EntryPoint after execution. Used for post-op accounting.
     */
    function postOp(
        uint8, /* mode */
        bytes calldata, /* context */
        uint256, /* actualGasCost */
        uint256  /* actualUserOpFeePerGas */
    ) external onlyEntryPoint {
        // No post-op action needed for a simple sponsoring paymaster.
    }

    // ─── Funding ──────────────────────────────────────────────────────────────

    /// @notice Deposit ADI into the EntryPoint to cover sponsored gas.
    function depositToEntryPoint() external payable onlyOwner {
        entryPoint.depositTo{value: msg.value}(address(this));
        emit Deposited(msg.sender, msg.value);
    }

    /// @notice Withdraw ETH/ADI deposited in the EntryPoint back to owner.
    function withdrawFromEntryPoint(uint256 amount) external onlyOwner {
        entryPoint.withdrawTo(payable(owner), amount);
    }

    /// @notice Stake ADI in the EntryPoint (required for paymasters).
    function addStake(uint32 unstakeDelaySec) external payable onlyOwner {
        entryPoint.addStake{value: msg.value}(unstakeDelaySec);
    }

    function unlockStake() external onlyOwner { entryPoint.unlockStake(); }
    function withdrawStake() external onlyOwner { entryPoint.withdrawStake(payable(owner)); }

    /// @notice Returns this paymaster's deposit in the EntryPoint.
    function getDeposit() external view returns (uint256) {
        (uint112 deposit,,,, ) = entryPoint.getDepositInfo(address(this));
        return uint256(deposit);
    }

    // ─── Policy ───────────────────────────────────────────────────────────────

    /// @notice Say whose fees you pay. Take somebody off again with allowed = false.
    function allowSender(address sender, bool allowed) external onlyOwner {
        allowedSenders[sender] = allowed;
        emit SenderUpdated(sender, allowed);
    }

    // ─── Receive ──────────────────────────────────────────────────────────────

    /// @notice ADI sent straight here goes into the deposit too, or nobody could get it out again.
    receive() external payable {
        entryPoint.depositTo{value: msg.value}(address(this));
        emit Deposited(msg.sender, msg.value);
    }
}
