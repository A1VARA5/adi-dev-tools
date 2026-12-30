// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// The same imports the README tells you to write. If these stop working, the README is lying.
import "@adi-devtools/contracts/src/ADIVoting.sol";
import "@adi-devtools/contracts/src/ADIToken.sol";
import "@adi-devtools/contracts/src/ADINFT.sol";
import "@adi-devtools/contracts/src/ADIFaucet.sol";
import "@adi-devtools/contracts/src/ADIPaymaster.sol";

contract MyPoll is ADIVoting {
    constructor(string memory title, string[] memory options) ADIVoting(title, options) {}
}
