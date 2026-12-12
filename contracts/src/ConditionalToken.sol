// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice A YES or NO claim on one raw unit of a market's collateral.
/// A plain ERC-20 whose decimals follow the collateral. Only the vault mints and burns.
contract ConditionalToken is ERC20 {
    address public immutable vault;
    uint8 private immutable _decimals;

    error OnlyVault();

    modifier onlyVault() {
        if (msg.sender != vault) revert OnlyVault();
        _;
    }

    constructor(string memory name_, string memory symbol_, uint8 decimals_) ERC20(name_, symbol_) {
        vault = msg.sender;
        _decimals = decimals_;
    }

    function decimals() public view override returns (uint8) {
        return _decimals;
    }

    function mint(address to, uint256 amount) external onlyVault {
        _mint(to, amount);
    }

    /// @dev Uses no allowance: the vault only ever burns from its own caller.
    function burn(address from, uint256 amount) external onlyVault {
        _burn(from, amount);
    }
}
