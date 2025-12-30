const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("DEX", function () {
    let dex, tokenA, tokenB;
    let owner, addr1, addr2;

    beforeEach(async function () {
        // Deploy tokens and DEX before each test
        [owner, addr1, addr2] = await ethers.getSigners();

        const MockERC20 = await ethers.getContractFactory("MockERC20");
        tokenA = await MockERC20.deploy("Token A", "TKA");
        tokenB = await MockERC20.deploy("Token B", "TKB");

        const DEX = await ethers.getContractFactory("DEX");
        dex = await DEX.deploy(tokenA.address, tokenB.address);

        // Approve DEX to spend tokens
        await tokenA.approve(dex.address, ethers.utils.parseEther("1000000"));
        await tokenB.approve(dex.address, ethers.utils.parseEther("1000000"));
        await tokenA.connect(addr1).approve(dex.address, ethers.utils.parseEther("1000000"));
        await tokenB.connect(addr1).approve(dex.address, ethers.utils.parseEther("1000000"));

        // Mint tokens for addr1
        await tokenA.mint(addr1.address, ethers.utils.parseEther("10000"));
        await tokenB.mint(addr1.address, ethers.utils.parseEther("10000"));
    });

    describe("Liquidity Management", function () {
        it("should allow initial liquidity provision", async function () {
            await dex.addLiquidity(ethers.utils.parseEther("100"), ethers.utils.parseEther("100"));
            expect(await dex.totalLiquidity()).to.be.gt(0);
            const reserves = await dex.getReserves();
            expect(reserves._reserveA).to.equal(ethers.utils.parseEther("100"));
        });

        it("should mint correct LP tokens for first provider", async function () {
            await dex.addLiquidity(ethers.utils.parseEther("100"), ethers.utils.parseEther("100"));
            const lpBalance = await dex.liquidity(owner.address);
            // sqrt(100 * 100) = 100
            expect(lpBalance).to.equal(ethers.utils.parseEther("100"));
        });

        it("should allow subsequent liquidity additions", async function () {
            await dex.addLiquidity(ethers.utils.parseEther("100"), ethers.utils.parseEther("100"));
            await dex.addLiquidity(ethers.utils.parseEther("50"), ethers.utils.parseEther("50"));
            const reserves = await dex.getReserves();
            expect(reserves._reserveA).to.equal(ethers.utils.parseEther("150"));
        });

        it("should maintain price ratio on liquidity addition", async function () {
            await dex.addLiquidity(ethers.utils.parseEther("100"), ethers.utils.parseEther("200"));
            // Price is 200/100 = 2
            await expect(dex.addLiquidity(ethers.utils.parseEther("50"), ethers.utils.parseEther("50")))
                .to.be.revertedWith("Ratio mismatch");

            await dex.addLiquidity(ethers.utils.parseEther("50"), ethers.utils.parseEther("100"));
            expect(await dex.totalLiquidity()).to.be.gt(ethers.utils.parseEther("100"));
        });

        it("should allow partial liquidity removal", async function () {
            await dex.addLiquidity(ethers.utils.parseEther("100"), ethers.utils.parseEther("100"));
            const lpBefore = await dex.liquidity(owner.address);
            await dex.removeLiquidity(lpBefore.div(2));
            expect(await dex.liquidity(owner.address)).to.equal(lpBefore.div(2));
        });

        it("should return correct token amounts on liquidity removal", async function () {
            await dex.addLiquidity(ethers.utils.parseEther("100"), ethers.utils.parseEther("100"));
            const balABefore = await tokenA.balanceOf(owner.address);
            const lpBefore = await dex.liquidity(owner.address);
            await dex.removeLiquidity(lpBefore);
            const balAAfter = await tokenA.balanceOf(owner.address);
            expect(balAAfter.sub(balABefore)).to.equal(ethers.utils.parseEther("100"));
        });

        it("should revert on zero liquidity addition", async function () {
            await expect(dex.addLiquidity(0, 0)).to.be.revertedWith("Amounts must be > 0");
        });

        it("should revert when removing more liquidity than owned", async function () {
            await dex.addLiquidity(ethers.utils.parseEther("100"), ethers.utils.parseEther("100"));
            const lpBal = await dex.liquidity(owner.address);
            await expect(dex.removeLiquidity(lpBal.add(1))).to.be.revertedWith("Insufficient liquidity");
        });
    });

    describe("Token Swaps", function () {
        beforeEach(async function () {
            // Add initial liquidity before swap tests
            await dex.addLiquidity(
                ethers.utils.parseEther("100"),
                ethers.utils.parseEther("200")
            );
        });

        it("should swap token A for token B", async function () {
            const amountIn = ethers.utils.parseEther("10");
            await dex.connect(addr1).swapAForB(amountIn);
            expect(await tokenB.balanceOf(addr1.address)).to.be.gt(0);
        });

        it("should swap token B for token A", async function () {
            const amountIn = ethers.utils.parseEther("20");
            await dex.connect(addr1).swapBForA(amountIn);
            expect(await tokenA.balanceOf(addr1.address)).to.be.gt(0);
        });

        it("should calculate correct output amount with fee", async function () {
            // 10 in. Res: 100, 200.
            // 10 * 997 = 9970
            // num = 9970 * 200 = 1994000
            // den = 100 * 1000 + 9970 = 109970
            // out = 18.1322...
            const amountIn = ethers.utils.parseEther("10");
            const expectedOut = await dex.getAmountOut(amountIn, ethers.utils.parseEther("100"), ethers.utils.parseEther("200"));
            const balBefore = await tokenB.balanceOf(addr1.address);
            await dex.connect(addr1).swapAForB(amountIn);
            const balAfter = await tokenB.balanceOf(addr1.address);
            expect(balAfter.sub(balBefore)).to.equal(expectedOut);
        });

        it("should update reserves after swap", async function () {
            const amountIn = ethers.utils.parseEther("10");
            await dex.swapAForB(amountIn);
            const { _reserveA, _reserveB } = await dex.getReserves();
            expect(_reserveA).to.equal(ethers.utils.parseEther("110"));
            expect(_reserveB).to.be.lt(ethers.utils.parseEther("200"));
        });

        it("should increase k after swap due to fees", async function () {
            const { _reserveA: rA1, _reserveB: rB1 } = await dex.getReserves();
            const k1 = rA1.mul(rB1);

            await dex.swapAForB(ethers.utils.parseEther("10"));

            const { _reserveA: rA2, _reserveB: rB2 } = await dex.getReserves();
            const k2 = rA2.mul(rB2);

            expect(k2).to.be.gt(k1);
        });

        it("should revert on zero swap amount", async function () {
            await expect(dex.swapAForB(0)).to.be.revertedWith("Amount must be > 0");
        });

        it("should handle large swaps with high price impact", async function () {
            await dex.swapAForB(ethers.utils.parseEther("90")); // 90% of pool
            const { _reserveB } = await dex.getReserves();
            expect(_reserveB).to.be.gt(0);
        });

        it("should handle multiple consecutive swaps", async function () {
            await dex.swapAForB(ethers.utils.parseEther("10"));
            await dex.swapBForA(ethers.utils.parseEther("5"));
            expect(await dex.reserveA()).to.be.gt(0);
        });
    });

    describe("Price Calculations", function () {
        it("should return correct initial price", async function () {
            await dex.addLiquidity(ethers.utils.parseEther("100"), ethers.utils.parseEther("200"));
            // 200 / 100 = 2
            expect(await dex.getPrice()).to.equal(2);
        });

        it("should update price after swaps", async function () {
            await dex.addLiquidity(ethers.utils.parseEther("100"), ethers.utils.parseEther("100"));
            expect(await dex.getPrice()).to.equal(1);
            await dex.swapAForB(ethers.utils.parseEther("100")); // massive swap
            // reserves changed significantly
            // A: 200, B: ~50. Price: 50/200 = 0 (integer division)
            expect(await dex.getPrice()).to.equal(0);
        });

        it("should handle price queries with zero reserves gracefully", async function () {
            // Not initialized. Revert? Or 0? Logic says "Reserves must be > 0"
            await expect(dex.getPrice()).to.be.revertedWith("Reserves must be > 0");
        });
    });

    describe("Fee Distribution", function () {
        it("should accumulate fees for liquidity providers", async function () {
            await dex.addLiquidity(ethers.utils.parseEther("100"), ethers.utils.parseEther("100"));
            await dex.connect(addr1).swapAForB(ethers.utils.parseEther("100"));
            await dex.removeLiquidity(await dex.liquidity(owner.address));
            expect(await tokenA.balanceOf(owner.address)).to.be.gt(ethers.utils.parseEther("1000000"));
        });

        it("should distribute fees proportionally to LP share", async function () {
            // Mint for addr2
            await tokenA.mint(addr2.address, ethers.utils.parseEther("1000"));
            await tokenB.mint(addr2.address, ethers.utils.parseEther("1000"));
            await tokenA.connect(addr2).approve(dex.address, ethers.utils.parseEther("1000"));
            await tokenB.connect(addr2).approve(dex.address, ethers.utils.parseEther("1000"));

            await dex.addLiquidity(ethers.utils.parseEther("100"), ethers.utils.parseEther("100"));
            await dex.connect(addr2).addLiquidity(ethers.utils.parseEther("100"), ethers.utils.parseEther("100"));

            await dex.connect(addr1).swapAForB(ethers.utils.parseEther("100"));

            await dex.removeLiquidity(await dex.liquidity(owner.address));
            await dex.connect(addr2).removeLiquidity(await dex.liquidity(addr2.address));

            expect(await tokenA.balanceOf(addr2.address)).to.be.gt(ethers.utils.parseEther("1000"));
        });
    });

    describe("Edge Cases", function () {
        it("should handle very small liquidity amounts", async function () {
            await dex.addLiquidity(100, 100); // wei
            expect(await dex.totalLiquidity()).to.be.gt(0);
        });

        it("should handle very large liquidity amounts", async function () {
            const large = ethers.utils.parseEther("100000"); // 100k
            await dex.addLiquidity(large, large);
            expect(await dex.totalLiquidity()).to.be.gt(0);
        });

        it("should prevent unauthorized access", async function () {
            // All public functions are external, what access control?
            // Prompt says "prevent unauthorized access". Maybe trying to burn someone else's LP?
            // LP mapping is public, but removeLiquidity uses msg.sender.
            // Trying to remove more than owned? Covered earlier.
            // Maybe ensuring only token owners can add liquidity? (Approve check)
            // We can check if addLiquidity fails without approval.
            await tokenA.approve(dex.address, 0);
            await expect(dex.addLiquidity(100, 100)).to.be.reverted;
        });
    });

    describe("Events", function () {
        it("should emit LiquidityAdded event", async function () {
            await expect(dex.addLiquidity(ethers.utils.parseEther("100"), ethers.utils.parseEther("100")))
                .to.emit(dex, "LiquidityAdded")
                .withArgs(owner.address, ethers.utils.parseEther("100"), ethers.utils.parseEther("100"), ethers.utils.parseEther("100"));
        });

        it("should emit LiquidityRemoved event", async function () {
            await dex.addLiquidity(ethers.utils.parseEther("100"), ethers.utils.parseEther("100"));
            const liq = await dex.liquidity(owner.address);
            await expect(dex.removeLiquidity(liq))
                .to.emit(dex, "LiquidityRemoved")
                .withArgs(owner.address, ethers.utils.parseEther("100"), ethers.utils.parseEther("100"), liq);
        });

        it("should emit Swap event", async function () {
            await dex.addLiquidity(ethers.utils.parseEther("100"), ethers.utils.parseEther("200"));
            const amountIn = ethers.utils.parseEther("10");
            const expectedOut = await dex.getAmountOut(amountIn, ethers.utils.parseEther("100"), ethers.utils.parseEther("200"));

            await expect(dex.swapAForB(amountIn))
                .to.emit(dex, "Swap")
                .withArgs(owner.address, tokenA.address, tokenB.address, amountIn, expectedOut);
        });
    });
});
