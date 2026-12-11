/**
 * Dev-only mock portfolio data.
 *
 * Renders realistic positions so the Positions UI (summary, cards, charts,
 * fees/TVL metric) can be exercised without a connected wallet or RPC.
 * Gated by `env.devMock` — never used in production builds unless the
 * EXPO_PUBLIC_DEV_MOCK flag is explicitly set.
 *
 * The UI layer (PositionCard, PortfolioSummary, LiquidityBarChart) only
 * consumes `vm`, `tokenXInfo`, `tokenYInfo` and the summary fields.
 */
import { env } from '../config/env'
import { WRAPPED_SOL_MINT } from '../tokens'
import type { PortfolioResult, ResolvedPosition } from './positionPipeline'
import { computePositionViewData } from '../utils/positions/computePositionViewData'
import type { ChartBinData, LiquidityShape, PositionViewModel } from '../utils/positions/computePositionViewData'
import type { ProPositionPnL, ProTickRange } from './dlmmProApi'
import type { TokenInfo } from '../tokens'

export const MOCK_WALLET_ADDRESS = 'DeVMoCK1Wallet11111111111111111111111111111111'

export const MOCK_SOL_USD_PRICE = 145.0

const MINT = {
  SOL: WRAPPED_SOL_MINT,
  USDC: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  BONK: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  JUP: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbHedAuSjreC',
} as const

function token(mint: string, symbol: string, decimals: number, price: number): TokenInfo {
  return {
    mint,
    symbol,
    decimals,
    supply: 1_000_000_000,
    // Empty cdn_url → TokenIcons falls back to the symbol's first letter
    cdn_url: '',
    price_info: { price_per_token: price, currency: 'usd' },
  }
}

const TOKENS = {
  SOL: token(MINT.SOL, 'SOL', 9, MOCK_SOL_USD_PRICE),
  USDC: token(MINT.USDC, 'USDC', 6, 1.0),
  BONK: token(MINT.BONK, 'BONK', 5, 0.0000285),
  JUP: token(MINT.JUP, 'JUP', 6, 0.78),
}

function buildLiquidityShape(
  pairAddress: string,
  positionAddress: string,
  activeBinId: number,
  numBins: number,
  basePrice: number,
): LiquidityShape {
  const offset = Math.floor(numBins / 2)
  const minBinId = activeBinId - offset
  const maxBinId = minBinId + numBins - 1

  const binDistribution: ChartBinData[] = []
  let tokenXTotal = 0
  let tokenYTotal = 0

  for (let i = 0; i < numBins; i++) {
    const binId = minBinId + i
    const dist = Math.abs(i - offset)
    const weight = Math.exp(-(dist * dist) / (2 * 3 * 3)) * 50
    const price = basePrice * (1 + (i - offset) * 0.012)

    const x = i > offset ? weight : 0 // above active price → token X
    const y = i <= offset ? weight : 0 // at/below active price → token Y

    tokenXTotal += x
    tokenYTotal += y
    binDistribution.push({ binId, positionXAmountInSOL: x, positionYAmountInSOL: y, price })
  }

  return {
    positionAddress,
    pairAddress,
    binRange: { minBinId, maxBinId, totalBins: numBins },
    binDistribution,
    tokenTotals: { tokenX: tokenXTotal, tokenY: tokenYTotal },
    currentActiveId: activeBinId,
    unit: 'bin',
  }
}

interface MockPositionDef {
  id: string
  pairAddress: string
  tokenX: TokenInfo
  tokenY: TokenInfo
  vm: Omit<PositionViewModel, 'liquidityShape'> & { liquidityShape: null }
  activeBinId: number
  numBins: number
}

function vm(
  values: Omit<PositionViewModel, 'liquidityShape'>,
): Omit<PositionViewModel, 'liquidityShape'> & { liquidityShape: null } {
  return { ...values, liquidityShape: null }
}

const POSITION_DEFS: MockPositionDef[] = [
  {
    id: 'mock-sol-usdc-0',
    pairAddress: 'MocKSolUsdcPool11111111111111111111111111111',
    tokenX: TOKENS.SOL,
    tokenY: TOKENS.USDC,
    activeBinId: 8420,
    numBins: 17,
    vm: vm({
      totalValue: '$8,420.50',
      inRange: true,
      currentPrice: '$145.00',
      unrealizedFeesDisplay: '0.42 SOL / 125.30 USDC',
      claimedFeesDisplay: '1.8 SOL / 980.0 USDC',
      unrealizedFeesValue: '$186.25',
      claimedFeesValue: '$1,241.00',
      pnlSol: 12.3456,
      pnlSolPctChange: 18.42,
      feesTvl24h: 0.0131,
    }),
  },
  {
    id: 'mock-bonk-sol-0',
    pairAddress: 'MocKBonkSolPool11111111111111111111111111111',
    tokenX: TOKENS.BONK,
    tokenY: TOKENS.SOL,
    activeBinId: 2530,
    numBins: 15,
    vm: vm({
      totalValue: '$1,204.80',
      inRange: false,
      currentPrice: '$0.0000285',
      unrealizedFeesDisplay: '1,250,000 BONK / 0.12 SOL',
      claimedFeesDisplay: '8,400,000 BONK / 0.05 SOL',
      unrealizedFeesValue: '$52.10',
      claimedFeesValue: '$264.50',
      pnlSol: -3.2,
      pnlSolPctChange: -27.5,
      feesTvl24h: 0.045,
    }),
  },
  {
    id: 'mock-jup-sol-0',
    pairAddress: 'MocKJupSolPool111111111111111111111111111111',
    tokenX: TOKENS.JUP,
    tokenY: TOKENS.SOL,
    activeBinId: 4110,
    numBins: 13,
    vm: vm({
      totalValue: '$3,150.00',
      inRange: true,
      currentPrice: '$0.78',
      unrealizedFeesDisplay: '420.0 JUP / 0.08 SOL',
      claimedFeesDisplay: '2,100.0 JUP / 0.22 SOL',
      unrealizedFeesValue: '$19.40',
      claimedFeesValue: '$80.30',
      pnlSol: 1.8,
      pnlSolPctChange: 5.2,
      feesTvl24h: 0.0082,
    }),
  },
]

/** Pro mock position: three disjoint ranges with the tick inside the middle one. */
interface MockProPositionDef {
  id: string
  pairAddress: string
  tokenX: TokenInfo
  tokenY: TokenInfo
  ranges: ProTickRange[]
  tickCurrentId: number
  poolPrice: number
  pnl: ProPositionPnL
}

const PRO_POSITION_DEFS: MockProPositionDef[] = [
  {
    id: 'mock-pro-sol-usdc-0',
    pairAddress: 'MocKProSolUsdcPool111111111111111111111111111',
    tokenX: TOKENS.SOL,
    tokenY: TOKENS.USDC,
    ranges: [
      { lowerTickId: 100, upperTickId: 110, minPrice: 140, maxPrice: 150, liquidity: 500_000 },
      { lowerTickId: 120, upperTickId: 130, minPrice: 150, maxPrice: 160, liquidity: 1_000_000 },
      { lowerTickId: 140, upperTickId: 150, minPrice: 160, maxPrice: 170, liquidity: 500_000 },
    ],
    tickCurrentId: 125,
    poolPrice: 155.25,
    pnl: {
      positionAddress: 'mock-pro-sol-usdc-0',
      minPrice: '140',
      maxPrice: '170',
      feePerTvl24h: '0.42',
      isClosed: false,
      pnlUsd: '4200.50',
      pnlPctChange: '7.8',
      pnlSol: 2.75,
      pnlSolPctChange: 7.8,
      allTimeDeposits: {
        tokenX: { amount: '5000', amountSol: null, usd: '6250' },
        tokenY: { amount: '1800', amountSol: null, usd: '1800' },
        total: { usd: '8050', sol: '55.5' },
      },
      allTimeWithdrawals: {
        tokenX: { amount: '0', amountSol: null, usd: '0' },
        tokenY: { amount: '0', amountSol: null, usd: '0' },
        total: { usd: '0', sol: null },
      },
      allTimeFees: {
        tokenX: { amount: '1.4', amountSol: null, usd: '210.45' },
        tokenY: { amount: '100', amountSol: null, usd: '100' },
        total: { usd: '310.45', sol: null },
      },
      unrealizedPnl: {
        balances: 4200.5,
        balancesSol: '29',
        balanceTokenX: { amount: '17.24', amountSol: null, usd: '2600.50' },
        balanceTokenY: { amount: '1600', amountSol: null, usd: '1600' },
        unclaimedFeeTokenX: { amount: '0.125', amountSol: null, usd: '18.15' },
        unclaimedFeeTokenY: { amount: '6.05', amountSol: null, usd: '6.05' },
        unclaimedRewardTokenX: { amount: '0', amountSol: null, usd: '0' },
        unclaimedRewardTokenY: { amount: '0', amountSol: null, usd: '0' },
      },
      isOutOfRange: false,
      poolActiveBinId: null,
      poolActivePrice: null,
      createdAt: 1700000000,
      closedAt: null,
    },
  },
]

/** Base price per mock pool — anchors mock OHLCV generation (`mockOhlcv.ts`). */
export const MOCK_POOL_BASE_PRICES: Readonly<Record<string, number>> = Object.fromEntries(
  [...POSITION_DEFS, ...PRO_POSITION_DEFS].map((def) => [def.pairAddress, def.tokenX.price_info.price_per_token]),
)

function resolveMockPosition(def: MockPositionDef): ResolvedPosition {
  const liquidityShape = buildLiquidityShape(
    def.pairAddress,
    def.id,
    def.activeBinId,
    def.numBins,
    def.tokenX.price_info.price_per_token,
  )

  return {
    id: def.id,
    protocol: 'dlmm',
    positionAddress: def.id,
    poolAddress: def.pairAddress,
    tokenXMint: def.tokenX.mint,
    tokenYMint: def.tokenY.mint,
    tokenXInfo: def.tokenX,
    tokenYInfo: def.tokenY,
    vm: { ...def.vm, liquidityShape },
  }
}

/** Build the Pro position through the real view-model path, so the web mock exercises it. */
function resolveMockProPosition(def: MockProPositionDef): ResolvedPosition {
  return {
    id: def.id,
    protocol: 'dlmm-pro',
    positionAddress: def.id,
    poolAddress: def.pairAddress,
    tokenXMint: def.tokenX.mint,
    tokenYMint: def.tokenY.mint,
    tokenXInfo: def.tokenX,
    tokenYInfo: def.tokenY,
    vm: computePositionViewData({
      protocol: 'dlmm-pro',
      positionAddress: def.id,
      poolAddress: def.pairAddress,
      tokenXInfo: def.tokenX,
      tokenYInfo: def.tokenY,
      ranges: def.ranges,
      tickCurrentId: def.tickCurrentId,
      poolPrice: def.poolPrice,
      pnlData: def.pnl,
    }),
  }
}

/** Build the full mock PortfolioResult. Pure & synchronous. */
export function createMockPortfolioResult(): PortfolioResult {
  if (!env.devMock) {
    return {
      positions: [],
      summary: null,
      hasPnLData: false,
      outOfRangeCount: 0,
      poolAddresses: [],
      positionCount: 0,
      failedSources: [],
    }
  }

  const positions = [...POSITION_DEFS.map(resolveMockPosition), ...PRO_POSITION_DEFS.map(resolveMockProPosition)]

  const totalPnlSol = positions.reduce((sum, p) => sum + (p.vm.pnlSol ?? 0), 0)
  const totalUsd = positions.reduce((sum, p) => sum + parseFloat(p.vm.totalValue.replace(/[$,]/g, '')), 0)
  const solPrice = TOKENS.SOL.price_info.price_per_token
  const totalValueSol = totalUsd / solPrice
  const totalInitialDepositSol = totalValueSol - totalPnlSol
  const totalUnclaimedFeesSol =
    positions.reduce((sum, p) => sum + parseFloat(p.vm.unrealizedFeesValue.replace(/[$,]/g, '')), 0) / solPrice

  let weightedFeeSum = 0
  let feeWeightSum = 0
  for (const p of positions) {
    const usd = parseFloat(p.vm.totalValue.replace(/[$,]/g, ''))
    const ratio = p.vm.feesTvl24h ?? 0
    weightedFeeSum += ratio * usd
    feeWeightSum += usd
  }
  const feesTvl24h = feeWeightSum > 0 ? weightedFeeSum / feeWeightSum : null

  return {
    positions,
    summary: {
      totalPnlSol,
      totalPnlPercent: 9.4,
      totalValueSol,
      totalInitialDepositSol,
      totalUnclaimedFeesSol,
      feesTvl24h,
      positionCount: positions.length,
    },
    hasPnLData: true,
    outOfRangeCount: positions.filter((p) => !p.vm.inRange).length,
    poolAddresses: positions.map((p) => p.poolAddress),
    positionCount: positions.length,
    failedSources: [],
  }
}
