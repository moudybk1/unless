// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {ConditionalToken} from "./ConditionalToken.sol";

/// @notice Holds the collateral of every market and splits it into YES and NO tokens.
/// Not upgradeable. The owner can only create markets: there is no withdraw, pause or
/// change-resolver function, and no function gives the owner access to collateral.
contract ConditionalVault is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum State {
        OPEN,
        YES,
        NO,
        VOID
    }

    struct Market {
        address stock;
        address usdc;
        address stockYes;
        address stockNo;
        address usdcYes;
        address usdcNo;
        address resolver;
        uint64 freezeTime;
        uint64 deadline;
        State state;
    }

    /// @notice A market still OPEN this long after its deadline can be voided by anyone.
    uint256 public constant VOID_DELAY = 7 days;

    /// @notice Market ids run from 1 to marketCount.
    uint256 public marketCount;
    mapping(uint256 id => Market) private _markets;

    event MarketCreated(
        uint256 indexed id, address indexed stock, address usdc, address resolver, uint64 freezeTime, uint64 deadline
    );
    event Split(uint256 indexed id, address indexed account, bool isStock, uint256 amount);
    event Merged(uint256 indexed id, address indexed account, bool isStock, uint256 amount);
    event Resolved(uint256 indexed id, State outcome);
    event Redeemed(uint256 indexed id, address indexed account, bool isStock, uint256 amount);
    event RedeemedVoid(uint256 indexed id, address indexed account, bool isStock, bool isYesToken, uint256 amount);

    error UnknownMarket();
    error BadMarket();
    error BadTimes();
    error NotTradable();
    error WrongState();
    error NotResolver();
    error BadOutcome();
    error TooEarly();

    constructor(address owner_) Ownable(owner_) {}

    // ---------------------------------------------------------------- views

    function getMarket(uint256 id) external view returns (Market memory) {
        return _markets[id];
    }

    /// @notice True while the market is OPEN and the freeze time has not been reached.
    function isTradable(uint256 id) public view returns (bool) {
        Market storage m = _markets[id];
        return m.state == State.OPEN && block.timestamp < m.freezeTime;
    }

    // ---------------------------------------------------------------- owner

    function createMarket(address stock, address usdc, address resolver, uint64 freezeTime, uint64 deadline)
        external
        onlyOwner
        returns (uint256 id)
    {
        if (stock == address(0) || usdc == address(0) || resolver == address(0) || stock == usdc) {
            revert BadMarket();
        }
        if (freezeTime <= block.timestamp || freezeTime > deadline) revert BadTimes();

        id = ++marketCount;
        string memory n = Strings.toString(id);
        string memory s = IERC20Metadata(stock).symbol();
        string memory u = IERC20Metadata(usdc).symbol();
        uint8 sd = IERC20Metadata(stock).decimals();
        uint8 ud = IERC20Metadata(usdc).decimals();

        Market storage m = _markets[id];
        m.stock = stock;
        m.usdc = usdc;
        m.resolver = resolver;
        m.freezeTime = freezeTime;
        m.deadline = deadline;
        m.stockYes = _newToken(s, "YES", n, sd);
        m.stockNo = _newToken(s, "NO", n, sd);
        m.usdcYes = _newToken(u, "YES", n, ud);
        m.usdcNo = _newToken(u, "NO", n, ud);

        emit MarketCreated(id, stock, usdc, resolver, freezeTime, deadline);
    }

    // ---------------------------------------------------------------- anyone

    /// @notice Pulls collateral and mints YES and NO tokens equal to the collateral actually received.
    function split(uint256 id, bool isStock, uint256 amount) external nonReentrant {
        if (!isTradable(id)) revert NotTradable();
        Market storage m = _markets[id];
        IERC20 collateral = IERC20(isStock ? m.stock : m.usdc);

        uint256 before = collateral.balanceOf(address(this));
        collateral.safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = collateral.balanceOf(address(this)) - before;

        (ConditionalToken yes, ConditionalToken no) = _pair(m, isStock);
        yes.mint(msg.sender, received);
        no.mint(msg.sender, received);
        emit Split(id, msg.sender, isStock, received);
    }

    /// @notice Burns a YES and NO pair and returns collateral 1:1. Works while OPEN (also after the freeze) or VOID.
    function merge(uint256 id, bool isStock, uint256 amount) external nonReentrant {
        Market storage m = _existing(id);
        if (m.state != State.OPEN && m.state != State.VOID) revert WrongState();

        (ConditionalToken yes, ConditionalToken no) = _pair(m, isStock);
        yes.burn(msg.sender, amount);
        no.burn(msg.sender, amount);
        IERC20(isStock ? m.stock : m.usdc).safeTransfer(msg.sender, amount);
        emit Merged(id, msg.sender, isStock, amount);
    }

    /// @notice Sets the outcome. Only that market's resolver, only once, only YES or NO.
    function resolve(uint256 id, State outcome) external {
        Market storage m = _existing(id);
        if (msg.sender != m.resolver) revert NotResolver();
        if (m.state != State.OPEN) revert WrongState();
        if (outcome != State.YES && outcome != State.NO) revert BadOutcome();
        m.state = outcome;
        emit Resolved(id, outcome);
    }

    /// @notice Voids a market that is still OPEN seven days after its deadline, so funds cannot get stuck.
    function emergencyVoid(uint256 id) external {
        Market storage m = _existing(id);
        if (m.state != State.OPEN) revert WrongState();
        if (block.timestamp <= uint256(m.deadline) + VOID_DELAY) revert TooEarly();
        m.state = State.VOID;
        emit Resolved(id, State.VOID);
    }

    /// @notice Burns the caller's winning-side tokens and sends collateral 1:1.
    /// Stock and USDC are redeemed in separate calls, so a failing stock transfer never blocks USDC.
    function redeem(uint256 id, bool isStock, uint256 amount) external nonReentrant {
        Market storage m = _existing(id);
        State s = m.state;
        if (s != State.YES && s != State.NO) revert WrongState();

        (ConditionalToken yes, ConditionalToken no) = _pair(m, isStock);
        (s == State.YES ? yes : no).burn(msg.sender, amount);
        IERC20(isStock ? m.stock : m.usdc).safeTransfer(msg.sender, amount);
        emit Redeemed(id, msg.sender, isStock, amount);
    }

    /// @notice After VOID every token redeems for half of its collateral (rounded down).
    function redeemVoid(uint256 id, bool isStock, bool isYesToken, uint256 amount) external nonReentrant {
        Market storage m = _existing(id);
        if (m.state != State.VOID) revert WrongState();

        (ConditionalToken yes, ConditionalToken no) = _pair(m, isStock);
        (isYesToken ? yes : no).burn(msg.sender, amount);
        IERC20(isStock ? m.stock : m.usdc).safeTransfer(msg.sender, amount / 2);
        emit RedeemedVoid(id, msg.sender, isStock, isYesToken, amount);
    }

    // ---------------------------------------------------------------- internal

    function _existing(uint256 id) private view returns (Market storage m) {
        m = _markets[id];
        if (m.stock == address(0)) revert UnknownMarket();
    }

    function _pair(Market storage m, bool isStock) private view returns (ConditionalToken yes, ConditionalToken no) {
        return isStock
            ? (ConditionalToken(m.stockYes), ConditionalToken(m.stockNo))
            : (ConditionalToken(m.usdcYes), ConditionalToken(m.usdcNo));
    }

    /// @dev Symbol carries the side and the market number, e.g. MSTRc-YES-1.
    function _newToken(string memory base, string memory side, string memory n, uint8 decimals_)
        private
        returns (address)
    {
        return address(
            new ConditionalToken(
                string.concat(base, " if ", side, " (Unless #", n, ")"),
                string.concat(base, "-", side, "-", n),
                decimals_
            )
        );
    }
}
