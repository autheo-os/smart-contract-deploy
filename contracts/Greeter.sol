// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Greeter
/// @notice A contract with a constructor argument: deploy it with  --args '["hello Autheo"]'.
contract Greeter {
    address public immutable owner;
    string public greeting;
    event GreetingChanged(string greeting);

    error NotOwner();

    constructor(string memory initial) {
        owner = msg.sender;
        greeting = initial;
    }

    function setGreeting(string calldata next) external {
        if (msg.sender != owner) revert NotOwner();
        greeting = next;
        emit GreetingChanged(next);
    }
}
