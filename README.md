# DEX AMM Project

## Overview
A simplified Decentralized Exchange (DEX) implementing the Automated Market Maker (AMM) model on Ethereum. This project demonstrates core DeFi concepts including liquidity pools, constant product pricing, and LP token rewards.

## Features
- **Liquidity Provision**: Users can add liquidity to trading pairs and receive LP tokens representing their share.
- **Liquidity Removal**: Users can burn LP tokens to withdraw their share of tokens plus accumulated fees.
- **Token Swaps**: Direct swapping between two ERC-20 tokens using the Constant Product Formula (`x * y = k`).
- **Trading Fees**: A 0.3% fee is applied to every trade, distributed proportionally to liquidity providers.
- **LP Tokens**: Standardized tracking of pool ownership.

## Architecture
The project consists of:
- `DEX.sol`: The core contract managing reserves, liquidity, and swaps. It holds the token balances and tracks LP shares.
- `MockERC20.sol`: A simple ERC-20 token with minting capabilities used for testing and simulation.

**Key Design Decisions:**
- **Integrated LP Logic**: Liquidity provider shares are tracked internally within `DEX.sol` via a mapping, simplifying the architecture by avoiding a separate LP token contract for this educational scope.
- **Math**: Uses Solidity 0.8.x built-in overflow protection and OpenZeppelin's `Math` library for square root calculations.

## Mathematical Implementation

### Constant Product Formula
The core invariant `x * y = k` is maintained during swaps (before fees).
- `x`: Reserve of Token A
- `y`: Reserve of Token B
- `k`: Constant product

When swapping `dx` amount of Token A:
`y_new = k / (x + dx)`
`quantity_received = y - y_new`

### Fee Calculation
A 0.3% fee is charged on the input amount.
Effective Input = `amountIn * 997 / 1000`
This fee remains in the pool reserves, causing `k` to grow slightly after each trade, which represents profit for LPs.

`amountOut = (amountInWithFee * reserveOut) / (reserveIn * 1000 + amountInWithFee)`

### LP Token Minting
- **Initial Deposit**: `liquidity = sqrt(amountA * amountB)`
- **Subsequent Deposits**:
  `liquidity = min((amountA * totalLiquidity) / reserveA, (amountB * totalLiquidity) / reserveB)`
  This ensures deposits match the current price ratio.

## Setup Instructions

### Prerequisites
- Docker and Docker Compose
- Node.js (for local run)

### Installation & Usage (Docker)

1. Clone the repository and navigate to the folder:
   ```bash
   cd dex-amm
   ```

2. Start the Docker environment:
   ```bash
   docker-compose up -d
   ```

3. Compile contracts:
   ```bash
   docker-compose exec app npm run compile
   ```

4. Run tests:
   ```bash
   docker-compose exec app npm test
   ```

5. Check coverage:
   ```bash
   docker-compose exec app npm run coverage
   ```

6. Stop Docker:
   ```bash
   docker-compose down
   ```

## Running Tests Locally
```bash
npm install
npx hardhat compile
npx hardhat test
```

## Security Considerations
- **Reentrancy**: While not explicitly using `ReentrancyGuard` in this simplified version, the state updates are done before external calls (Checks-Effects-Interactions pattern).
- **Overflow**: Solidity 0.8.x protects against arithmetic overflows.
- **Ratio Checks**: Liquidity addition enforces current price ratio to prevent manipulation.

## Known Limitations
- **Slippage Protection**: The current `swap` functions do not accept a `minAmountOut` parameter, making them susceptible to front-running in a production environment.
- **Single Pair**: This DEX instance manages exactly two tokens defined at deployment.
