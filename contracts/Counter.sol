// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Counter
/// @notice The smallest useful contract: anyone can add one, and the count is public.
contract Counter {
    uint256 public count;
    event Incremented(address indexed by, uint256 newCount);

    function increment() external {
        unchecked { count += 1; }
        emit Incremented(msg.sender, count);
    }
}
