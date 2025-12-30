// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";

contract DEX {
    address public tokenA;
    address public tokenB;
    uint256 public reserveA;
    uint256 public reserveB;
    uint256 public totalLiquidity;
    mapping(address => uint256) public liquidity;
    
    event LiquidityAdded(address indexed provider, uint256 amountA, uint256 amountB, uint256 liquidityMinted);
    event LiquidityRemoved(address indexed provider, uint256 amountA, uint256 amountB, uint256 liquidityBurned);
    event Swap(address indexed trader, address indexed tokenIn, address indexed tokenOut, uint256 amountIn, uint256 amountOut);
    
    /**
     * @notice Initializes the DEX with the two tokens to be traded
     * @param _tokenA Address of the first token
     * @param _tokenB Address of the second token
     */
    constructor(address _tokenA, address _tokenB) {
        tokenA = _tokenA;
        tokenB = _tokenB;
    }
    
    /**
     * @notice Adds liquidity to the pool
     * @param amountA Amount of Token A to add
     * @param amountB Amount of Token B to add
     * @return liquidityMinted The amount of LP tokens minted to the provider
     */
    function addLiquidity(uint256 amountA, uint256 amountB) 
        external 
        returns (uint256 liquidityMinted) 
    {
        require(amountA > 0 && amountB > 0, "Amounts must be > 0");

        if (totalLiquidity == 0) {
            liquidityMinted = Math.sqrt(amountA * amountB);
        } else {
            // Check if ratio is maintained (allows some dust error in practice, but strict check for specific requirements)
            // Ideally: amountA / reserveA == amountB / reserveB
            // So: amountA * reserveB == amountB * reserveA
            require(amountA * reserveB == amountB * reserveA, "Ratio mismatch");
            
            uint256 liquidityA = (amountA * totalLiquidity) / reserveA;
            uint256 liquidityB = (amountB * totalLiquidity) / reserveB;
            liquidityMinted = Math.min(liquidityA, liquidityB);
        }
        
        require(liquidityMinted > 0, "Insufficient liquidity minted");

        IERC20(tokenA).transferFrom(msg.sender, address(this), amountA);
        IERC20(tokenB).transferFrom(msg.sender, address(this), amountB);
        
        reserveA += amountA;
        reserveB += amountB;
        totalLiquidity += liquidityMinted;
        liquidity[msg.sender] += liquidityMinted;
        
        emit LiquidityAdded(msg.sender, amountA, amountB, liquidityMinted);
    }
    
    /**
     * @notice Removes liquidity from the pool
     * @param liquidityAmount Amount of LP tokens to burn
     * @return amountA Amount of Token A returned
     * @return amountB Amount of Token B returned
     */
    function removeLiquidity(uint256 liquidityAmount) 
        external 
        returns (uint256 amountA, uint256 amountB) 
    {
        require(liquidityAmount > 0, "Amount must be > 0");
        require(liquidity[msg.sender] >= liquidityAmount, "Insufficient liquidity");
        
        amountA = (liquidityAmount * reserveA) / totalLiquidity;
        amountB = (liquidityAmount * reserveB) / totalLiquidity;
        
        liquidity[msg.sender] -= liquidityAmount;
        totalLiquidity -= liquidityAmount;
        reserveA -= amountA;
        reserveB -= amountB;
        
        IERC20(tokenA).transfer(msg.sender, amountA);
        IERC20(tokenB).transfer(msg.sender, amountB);
        
        emit LiquidityRemoved(msg.sender, amountA, amountB, liquidityAmount);
    }
    
    /**
     * @notice Swaps Token A for Token B
     * @param amountAIn Amount of Token A to swap
     * @return amountBOut Amount of Token B received
     */
    function swapAForB(uint256 amountAIn) 
        external 
        returns (uint256 amountBOut) 
    {
        require(amountAIn > 0, "Amount must be > 0");
        amountBOut = getAmountOut(amountAIn, reserveA, reserveB);
        
        IERC20(tokenA).transferFrom(msg.sender, address(this), amountAIn);
        IERC20(tokenB).transfer(msg.sender, amountBOut);
        
        reserveA += amountAIn;
        reserveB -= amountBOut;
        
        emit Swap(msg.sender, tokenA, tokenB, amountAIn, amountBOut);
    }
    
    /**
     * @notice Swaps Token B for Token A
     * @param amountBIn Amount of Token B to swap
     * @return amountAOut Amount of Token A received
     */
    function swapBForA(uint256 amountBIn) 
        external 
        returns (uint256 amountAOut) 
    {
        require(amountBIn > 0, "Amount must be > 0");
        amountAOut = getAmountOut(amountBIn, reserveB, reserveA);
        
        IERC20(tokenB).transferFrom(msg.sender, address(this), amountBIn);
        IERC20(tokenA).transfer(msg.sender, amountAOut);
        
        reserveB += amountBIn;
        reserveA -= amountAOut;
        
        emit Swap(msg.sender, tokenB, tokenA, amountBIn, amountAOut);
    }
    
    /**
     * @notice Returns the current price of Token A in terms of Token B
     * @return price The price of 1 Unit of Token A in terms of Token B reserves
     */
    function getPrice() external view returns (uint256 price) {
        require(reserveA > 0 && reserveB > 0, "Reserves must be > 0");
        return reserveB / reserveA;
    }
    
    /**
     * @notice Returns the current reserves of both tokens
     * @return _reserveA Reserve of Token A
     * @return _reserveB Reserve of Token B
     */
    function getReserves() external view returns (uint256 _reserveA, uint256 _reserveB) {
        return (reserveA, reserveB);
    }
    
    /**
     * @notice Calculates the output amount for a given input amount
     * @param amountIn Amount of input token
     * @param reserveIn Reserve of input token
     * @param reserveOut Reserve of output token
     * @return amountOut Amount of output token calculated via constant product formula with fee
     */
    function getAmountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut) 
        public 
        pure 
        returns (uint256 amountOut) 
    {
        require(amountIn > 0, "Amount must be > 0");
        require(reserveIn > 0 && reserveOut > 0, "Reserves must be > 0");
        
        uint256 amountInWithFee = amountIn * 997;
        uint256 numerator = amountInWithFee * reserveOut;
        uint256 denominator = (reserveIn * 1000) + amountInWithFee;
        amountOut = numerator / denominator;
    }
}
