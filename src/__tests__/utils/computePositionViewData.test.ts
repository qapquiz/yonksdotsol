import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import type { PositionPnLData } from '../../services/dlmmApi'
import type { PositionBinData, PositionData } from '@meteora-ag/dlmm'
import { parseProPositions, type ProPositionPnL, type ProTickRange } from '../../services/dlmmProApi'
import { computePositionViewData } from '../../utils/positions/computePositionViewData'
import { formatUSD } from '../../utils/positions/formatters'
import type { TokenInfo } from '../../tokens'

const mockTokenX: TokenInfo = {
  mint: 'So11111111111111111111111111111111111111112',
  symbol: 'SOL',
  supply: 1_000_000_000,
  decimals: 9,
  cdn_url: 'https://example.com/sol.png',
  price_info: {
    price_per_token: 150,
    currency: 'USD',
  },
}

const mockTokenY: TokenInfo = {
  mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  symbol: 'USDC',
  supply: 1_000_000_000,
  decimals: 6,
  cdn_url: 'https://example.com/usdc.png',
  price_info: {
    price_per_token: 1.0,
    currency: 'USD',
  },
}

function createMockPositionData(overrides: Partial<PositionData> = {}): PositionData {
  return {
    totalXAmount: '1000000000', // 1 SOL
    totalYAmount: '1000000', // 1 USDC
    positionBinData: [
      {
        binId: 50n,
        positionXAmount: 500000000n,
        positionYAmount: 500000n,
        pricePerToken: 150,
      } as unknown as PositionBinData,
      {
        binId: 51n,
        positionXAmount: 500000000n,
        positionYAmount: 500000n,
        pricePerToken: 151,
      } as unknown as PositionBinData,
    ],
    lastUpdatedAt: { toNumber: () => Date.now() } as any,
    upperBinId: 51,
    lowerBinId: 50,
    feeX: { toString: () => '100000000' } as any, // 0.1 SOL
    feeY: { toString: () => '100000' } as any, // 0.1 USDC
    rewardOne: {} as any,
    rewardTwo: {} as any,
    feeOwner: {} as any,
    totalClaimedFeeXAmount: { toString: () => '200000000' } as any, // 0.2 SOL
    totalClaimedFeeYAmount: { toString: () => '200000' } as any, // 0.2 USDC
    feeXExcludeTransferFee: {} as any,
    feeYExcludeTransferFee: {} as any,
    rewardOneExcludeTransferFee: {} as any,
    rewardTwoExcludeTransferFee: {} as any,
    totalXAmountExcludeTransferFee: {} as any,
    totalYAmountExcludeTransferFee: {} as any,
    owner: {} as any,
    ...overrides,
  } as PositionData
}

describe('computePositionViewData', () => {
  it('returns defaults when positionData is undefined', () => {
    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: undefined,
      activeId: 50,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: mockTokenX,
      tokenYInfo: mockTokenY,
      pnlData: null,
    })

    expect(vm.totalValue).toBe('$0.00')
    expect(vm.inRange).toBe(false)
    expect(vm.unrealizedFeesDisplay).toBe('-')
    expect(vm.claimedFeesDisplay).toBe('-')
    expect(vm.unrealizedFeesValue).toBe('$0.00')
    expect(vm.claimedFeesValue).toBe('$0.00')
    expect(vm.liquidityShape).toBeNull()
    expect(vm.pnlSol).toBeNull()
    expect(vm.pnlSolPctChange).toBeNull()
  })

  it('returns defaults when both tokens are null', () => {
    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: createMockPositionData(),
      activeId: 50,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: null,
      tokenYInfo: null,
      pnlData: null,
    })

    expect(vm.totalValue).toBe('$0.00')
    expect(vm.unrealizedFeesDisplay).toBe('-')
    expect(vm.claimedFeesDisplay).toBe('-')
  })

  it('computes total value from position amounts', () => {
    // 1 SOL ($150) + 1 USDC ($1) = $151.00
    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: createMockPositionData(),
      activeId: 50,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: mockTokenX,
      tokenYInfo: mockTokenY,
      pnlData: null,
    })

    expect(vm.totalValue).toBe('$151.00')
  })

  it('detects in-range position', () => {
    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: createMockPositionData({ lowerBinId: 40, upperBinId: 60 }),
      activeId: 50,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: mockTokenX,
      tokenYInfo: mockTokenY,
      pnlData: null,
    })

    expect(vm.inRange).toBe(true)
  })

  it('detects out-of-range position (below)', () => {
    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: createMockPositionData({ lowerBinId: 40, upperBinId: 60 }),
      activeId: 30,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: mockTokenX,
      tokenYInfo: mockTokenY,
      pnlData: null,
    })

    expect(vm.inRange).toBe(false)
  })

  it('detects out-of-range position (above)', () => {
    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: createMockPositionData({ lowerBinId: 40, upperBinId: 60 }),
      activeId: 70,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: mockTokenX,
      tokenYInfo: mockTokenY,
      pnlData: null,
    })

    expect(vm.inRange).toBe(false)
  })

  it('formats unrealized fees display with token symbols', () => {
    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: createMockPositionData(),
      activeId: 50,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: mockTokenX,
      tokenYInfo: mockTokenY,
      pnlData: null,
    })

    expect(vm.unrealizedFeesDisplay).toContain('SOL')
    expect(vm.unrealizedFeesDisplay).toContain('USDC')
  })

  it('formats claimed fees display with token symbols', () => {
    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: createMockPositionData(),
      activeId: 50,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: mockTokenX,
      tokenYInfo: mockTokenY,
      pnlData: null,
    })

    expect(vm.claimedFeesDisplay).toContain('SOL')
    expect(vm.claimedFeesDisplay).toContain('USDC')
  })

  it('computes unrealized fees value', () => {
    // 0.1 SOL ($150) + 0.1 USDC ($1) = $15.10
    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: createMockPositionData(),
      activeId: 50,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: mockTokenX,
      tokenYInfo: mockTokenY,
      pnlData: null,
    })

    expect(vm.unrealizedFeesValue).toBe('$15.10')
  })

  it('computes claimed fees value', () => {
    // 0.2 SOL ($150) + 0.2 USDC ($1) = $30.20
    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: createMockPositionData(),
      activeId: 50,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: mockTokenX,
      tokenYInfo: mockTokenY,
      pnlData: null,
    })

    expect(vm.claimedFeesValue).toBe('$30.20')
  })

  it('includes pnl data when provided', () => {
    const pnlData = {
      pnlSol: 0.5,
      pnlSolPctChange: 15.5,
    } as PositionPnLData

    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: createMockPositionData(),
      activeId: 50,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: mockTokenX,
      tokenYInfo: mockTokenY,
      pnlData,
    })

    expect(vm.pnlSol).toBe(0.5)
    expect(vm.pnlSolPctChange).toBe(15.5)
  })

  it('returns null pnl when pnlData is null', () => {
    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: createMockPositionData(),
      activeId: 50,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: mockTokenX,
      tokenYInfo: mockTokenY,
      pnlData: null,
    })

    expect(vm.pnlSol).toBeNull()
    expect(vm.pnlSolPctChange).toBeNull()
  })

  it.each([0, '0'])('preserves zero PnL from the API (%s)', (value) => {
    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: createMockPositionData(),
      activeId: 50,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: mockTokenX,
      tokenYInfo: mockTokenY,
      pnlData: { pnlSol: value, pnlSolPctChange: value } as PositionPnLData,
    })

    expect(vm.pnlSol).toBe(0)
    expect(vm.pnlSolPctChange).toBe(0)
  })

  it.each([undefined, null, '', '  ', 'not-a-number', '1.2 SOL', 'Infinity', Infinity, NaN])(
    'keeps missing or invalid PnL unavailable (%s)',
    (value) => {
      const vm = computePositionViewData({
        protocol: 'dlmm',
        positionData: createMockPositionData(),
        activeId: 50,
        positionAddress: 'pos1',
        poolAddress: 'pool1',
        tokenXInfo: mockTokenX,
        tokenYInfo: mockTokenY,
        pnlData: { pnlSol: value, pnlSolPctChange: value } as PositionPnLData,
      })

      expect(vm.pnlSol).toBeNull()
      expect(vm.pnlSolPctChange).toBeNull()
    },
  )

  it('converts API feePerTvl24h percentage to internal ratio', () => {
    // The Meteora API returns a percentage string ("1.31" = 1.31% daily).
    // The view model must store the ratio (0.0131) so the UI renders 1.31%.
    const pnlData = {
      feePerTvl24h: '1.31',
    } as PositionPnLData

    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: createMockPositionData(),
      activeId: 50,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: mockTokenX,
      tokenYInfo: mockTokenY,
      pnlData,
    })

    expect(vm.feesTvl24h).toBeCloseTo(0.0131)
  })

  it('returns null feesTvl24h for missing or invalid API values', () => {
    for (const feePerTvl24h of [undefined, '', '-1', 'not-a-number']) {
      const vm = computePositionViewData({
        protocol: 'dlmm',
        positionData: createMockPositionData(),
        activeId: 50,
        positionAddress: 'pos1',
        poolAddress: 'pool1',
        tokenXInfo: mockTokenX,
        tokenYInfo: mockTokenY,
        pnlData: { feePerTvl24h } as PositionPnLData,
      })

      expect(vm.feesTvl24h).toBeNull()
    }
  })

  it('generates liquidity shape when all data is present', () => {
    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: createMockPositionData(),
      activeId: 50,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: mockTokenX,
      tokenYInfo: mockTokenY,
      pnlData: null,
    })

    expect(vm.liquidityShape).not.toBeNull()
    expect(vm.liquidityShape!.positionAddress).toBe('pos1')
    expect(vm.liquidityShape!.pairAddress).toBe('pool1')
    expect(vm.liquidityShape!.currentActiveId).toBe(50)
    expect(vm.liquidityShape!.binRange.minBinId).toBe(50)
    expect(vm.liquidityShape!.binRange.maxBinId).toBe(51)
  })

  it('returns null liquidity shape when tokens are missing', () => {
    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: createMockPositionData(),
      activeId: 50,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: null,
      tokenYInfo: null,
      pnlData: null,
    })

    expect(vm.liquidityShape).toBeNull()
  })

  it('computes current price from token prices', () => {
    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: createMockPositionData(),
      activeId: 50,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: mockTokenX,
      tokenYInfo: mockTokenY,
      pnlData: null,
    })

    // SOL ($150) / USDC ($1) = 150
    expect(vm.currentPrice).toBe('$150.00')
  })

  it('handles partial token data (only tokenX)', () => {
    const vm = computePositionViewData({
      protocol: 'dlmm',
      positionData: createMockPositionData(),
      activeId: 50,
      positionAddress: 'pos1',
      poolAddress: 'pool1',
      tokenXInfo: mockTokenX,
      tokenYInfo: null,
      pnlData: null,
    })

    // With only one token, value calculations return $0.00
    expect(vm.totalValue).toBe('$0.00')
    expect(vm.unrealizedFeesDisplay).toBe('-')
    expect(vm.unrealizedFeesValue).toBe('$0.00')
    expect(vm.liquidityShape).toBeNull()
  })
})

describe('computePositionViewData · DLMM Pro input', () => {
  interface PageFixture {
    data: Record<string, unknown>[]
  }

  function loadFixture(name: string): PageFixture {
    return JSON.parse(readFileSync(resolve(__dirname, `../fixtures/dlmm-pro/${name}`), 'utf-8')) as PageFixture
  }

  const positionsFixture = loadFixture('positions.json')
  const poolsFixture = loadFixture('pools.json')

  function tokenAmount(amount: string, usd: string) {
    return { amount, amountSol: null, usd }
  }

  function tokenPair(tokenXUsd: string, tokenYUsd: string, totalUsd: string) {
    return {
      tokenX: tokenAmount('1', tokenXUsd),
      tokenY: tokenAmount('1', tokenYUsd),
      total: { usd: totalUsd, sol: null },
    }
  }

  function proPnl(overrides: Partial<Omit<PositionPnLData, 'unrealizedPnl'>> = {}): ProPositionPnL {
    return {
      positionAddress: 'pro-pos',
      minPrice: '0.5',
      maxPrice: '6',
      feePerTvl24h: '0',
      isClosed: false,
      pnlUsd: '0',
      pnlPctChange: '0',
      pnlSol: '0',
      pnlSolPctChange: '0',
      allTimeDeposits: tokenPair('0', '0', '0'),
      allTimeWithdrawals: tokenPair('0', '0', '0'),
      allTimeFees: tokenPair('375', '1', '376'),
      unrealizedPnl: {
        balances: 1000,
        balancesSol: null,
        balanceTokenX: tokenAmount('4', '600'),
        balanceTokenY: tokenAmount('400', '400'),
        unclaimedFeeTokenX: tokenAmount('0.1', '15'),
        unclaimedFeeTokenY: tokenAmount('5', '5'),
        unclaimedRewardTokenX: tokenAmount('0', '0'),
        unclaimedRewardTokenY: tokenAmount('0', '0'),
      },
      isOutOfRange: false,
      poolActiveBinId: null,
      poolActivePrice: null,
      createdAt: null,
      closedAt: null,
      ...overrides,
    }
  }

  function proInput(
    ranges: ProTickRange[],
    tickCurrentId: number,
    pnlData: ProPositionPnL,
    tokenXInfo: TokenInfo | null = mockTokenX,
    tokenYInfo: TokenInfo | null = mockTokenY,
  ) {
    return {
      protocol: 'dlmm-pro' as const,
      positionAddress: 'pro-pos',
      poolAddress: 'pro-pool',
      tokenXInfo,
      tokenYInfo,
      ranges,
      tickCurrentId,
      poolPrice: 3.5,
      pnlData,
    }
  }

  it('builds the view model from the fixture position with the tick inside its range', () => {
    const [parsed] = parseProPositions(positionsFixture)
    const pool = poolsFixture.data.find((entry) => entry.pool_address === parsed.poolAddress) as {
      pool: { tick_current_id: number; pool_price: number }
    }

    const vm = computePositionViewData(proInput(parsed.currentRanges, pool.pool.tick_current_id, parsed.pnl))

    const unrealizedPnl = parsed.pnl.unrealizedPnl
    expect(vm.inRange).toBe(true)
    expect(vm.totalValue).toBe(formatUSD(unrealizedPnl.balances))

    const shape = vm.liquidityShape!
    expect(shape.unit).toBe('tick')
    expect(shape.currentActiveId).toBe(pool.pool.tick_current_id)
    expect(shape.binDistribution).toHaveLength(1)
    expect(shape.binDistribution[0].positionXAmountInSOL).toBeCloseTo(Number(unrealizedPnl.balanceTokenX.usd), 6)
    expect(shape.binDistribution[0].positionYAmountInSOL).toBeCloseTo(Number(unrealizedPnl.balanceTokenY.usd), 6)
  })

  it('splits three disjoint ranges around the tick in the middle one', () => {
    const ranges: ProTickRange[] = [
      { lowerTickId: -200, upperTickId: -100, minPrice: 1, maxPrice: 2, liquidity: 1000 },
      { lowerTickId: 0, upperTickId: 100, minPrice: 3, maxPrice: 4, liquidity: 3000 },
      { lowerTickId: 200, upperTickId: 300, minPrice: 5, maxPrice: 6, liquidity: 6000 },
    ]

    const vm = computePositionViewData(proInput(ranges, 50, proPnl()))
    const shape = vm.liquidityShape!

    expect(shape.unit).toBe('tick')
    expect(shape.binDistribution).toHaveLength(3)
    expect(shape.binDistribution.map((bar) => bar.price)).toEqual([1, 3, 5])

    const [lower, middle, upper] = shape.binDistribution
    // Lower range sits fully below the tick: all token Y (share of $1000 by liquidity 1000/10000)
    expect(lower.positionXAmountInSOL).toBe(0)
    expect(lower.positionYAmountInSOL).toBeCloseTo(100, 10)
    // Upper range sits fully above the tick: all token X (6000/10000)
    expect(upper.positionXAmountInSOL).toBeCloseTo(600, 10)
    expect(upper.positionYAmountInSOL).toBe(0)
    // Middle range holds the tick: the real balance split
    expect(middle.positionXAmountInSOL).toBeCloseTo(600, 10)
    expect(middle.positionYAmountInSOL).toBeCloseTo(400, 10)

    expect(shape.binRange).toEqual({ minBinId: -200, maxBinId: 300, totalBins: 3 })
    expect(shape.currentActiveId).toBe(50)
  })

  it('reports out of range when the tick sits outside every range', () => {
    const ranges: ProTickRange[] = [
      { lowerTickId: -300, upperTickId: -200, minPrice: 0.5, maxPrice: 0.9, liquidity: 100 },
      { lowerTickId: 100, upperTickId: 200, minPrice: 2, maxPrice: 4, liquidity: 100 },
    ]
    const pnlData = proPnl({ isOutOfRange: true })

    const vm = computePositionViewData(proInput(ranges, 0, pnlData))

    expect(vm.inRange).toBe(false)
    expect(vm.inRange).toBe(!pnlData.isOutOfRange)
  })

  it('keeps API numbers with null token infos and shows dashes for fee displays', () => {
    const [parsed] = parseProPositions(positionsFixture)
    const pool = poolsFixture.data.find((entry) => entry.pool_address === parsed.poolAddress) as {
      pool: { tick_current_id: number; pool_price: number }
    }
    const unrealizedPnl = parsed.pnl.unrealizedPnl

    const vm = computePositionViewData(
      proInput(parsed.currentRanges, pool.pool.tick_current_id, parsed.pnl, null, null),
    )

    expect(vm.totalValue).toBe(formatUSD(unrealizedPnl.balances))
    expect(vm.unrealizedFeesValue).toBe(
      formatUSD(Number(unrealizedPnl.unclaimedFeeTokenX.usd) + Number(unrealizedPnl.unclaimedFeeTokenY.usd)),
    )
    expect(vm.claimedFeesValue).toBe(formatUSD(Number(parsed.pnl.allTimeFees.total.usd)))
    expect(vm.unrealizedFeesDisplay).toBe('-')
    expect(vm.claimedFeesDisplay).toBe('-')

    const shape = vm.liquidityShape!
    expect(shape.binDistribution).toHaveLength(1)
    expect(shape.binDistribution[0].positionXAmountInSOL).toBeCloseTo(Number(unrealizedPnl.balanceTokenX.usd), 6)
    expect(shape.binDistribution[0].positionYAmountInSOL).toBeCloseTo(Number(unrealizedPnl.balanceTokenY.usd), 6)
  })

  it('gives zero-height bars without NaN when total liquidity is zero', () => {
    const ranges: ProTickRange[] = [
      { lowerTickId: 0, upperTickId: 10, minPrice: 1, maxPrice: 2, liquidity: 0 },
      { lowerTickId: 20, upperTickId: 30, minPrice: 3, maxPrice: 4, liquidity: 0 },
    ]

    const vm = computePositionViewData(proInput(ranges, 25, proPnl()))
    const shape = vm.liquidityShape!

    expect(shape.binDistribution).toHaveLength(2)
    for (const bar of shape.binDistribution) {
      expect(bar.positionXAmountInSOL).toBe(0)
      expect(bar.positionYAmountInSOL).toBe(0)
      expect(Number.isFinite(bar.positionXAmountInSOL)).toBe(true)
      expect(Number.isFinite(bar.positionYAmountInSOL)).toBe(true)
      expect(Number.isFinite(bar.price)).toBe(true)
    }
    expect(shape.tokenTotals).toEqual({ tokenX: 0, tokenY: 0 })
    expect(shape.binRange).toEqual({ minBinId: 0, maxBinId: 30, totalBins: 2 })
  })
})
