import { PositionBinData, type PositionData } from '@meteora-ag/dlmm'
import type { PositionPnLData, TokenAmount, UnrealizedPnL } from '../../services/dlmmApi'
import type { ProTickRange } from '../../services/dlmmProApi'
import type { TokenInfo } from '../../tokens'
import { formatDecimalTokenAmount, formatPriceUSD, formatTokenAmount, formatUSD, parseFeePerTvl24h } from './formatters'

export interface ChartBinData {
  binId: number
  positionXAmountInSOL: number
  positionYAmountInSOL: number
  price: number
}

export interface LiquidityShape {
  positionAddress: string
  pairAddress: string
  binRange: {
    minBinId: number
    maxBinId: number
    totalBins: number
  }
  binDistribution: ChartBinData[]
  tokenTotals: {
    tokenX: number
    tokenY: number
  }
  currentActiveId: number
  /** 'bin' for classic positions, 'tick' for DLMM Pro ranges */
  unit: 'bin' | 'tick'
}

export interface PositionViewModel {
  /** "$X.XX" formatted total position value */
  totalValue: string
  /** Whether position is in the active bin range */
  inRange: boolean
  /** Current price as formatted string */
  currentPrice: string
  /** Unrealized fees as "X TOKEN / Y TOKEN" */
  unrealizedFeesDisplay: string
  /** Claimed fees as "X TOKEN / Y TOKEN" */
  claimedFeesDisplay: string
  /** Unrealized fees value as "$X.XX" */
  unrealizedFeesValue: string
  /** Claimed fees value as "$X.XX" */
  claimedFeesValue: string
  /** Liquidity chart data */
  liquidityShape: LiquidityShape | null
  /** PnL data from external API */
  pnlSol: number | null
  pnlSolPctChange: number | null
  /** 24h fees/TVL ratio (daily, e.g. 0.01 = 1%), null if unavailable */
  feesTvl24h: number | null
}

export interface PositionContext {
  positionAddress: string
  poolAddress: string
  tokenXInfo: TokenInfo | null
  tokenYInfo: TokenInfo | null
}

export interface ClassicComputeInput extends PositionContext {
  protocol: 'dlmm'
  positionData: PositionData | undefined
  activeId: number
  pnlData: PositionPnLData | null
}

export interface ProComputeInput extends PositionContext {
  protocol: 'dlmm-pro'
  ranges: ProTickRange[]
  tickCurrentId: number
  poolPrice: number
  pnlData: PositionPnLData
}

export type ComputeViewInput = ClassicComputeInput | ProComputeInput

const ZERO_TOKEN_AMOUNT: TokenAmount = { amount: '0', amountSol: null, usd: '0' }

const ZERO_UNREALIZED_PNL: UnrealizedPnL = {
  balances: 0,
  balancesSol: null,
  balanceTokenX: ZERO_TOKEN_AMOUNT,
  balanceTokenY: ZERO_TOKEN_AMOUNT,
  unclaimedFeeTokenX: ZERO_TOKEN_AMOUNT,
  unclaimedFeeTokenY: ZERO_TOKEN_AMOUNT,
  unclaimedRewardTokenX: ZERO_TOKEN_AMOUNT,
  unclaimedRewardTokenY: ZERO_TOKEN_AMOUNT,
}

/** Normalize API decimals at the view-model boundary; unavailable values must not become zero. */
function parsePnlNumber(value: string | number | null | undefined): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  if (typeof value === 'string' && value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function calculateTokenPairUSD(
  xRaw: bigint,
  yRaw: bigint,
  tokenXInfo: TokenInfo | null,
  tokenYInfo: TokenInfo | null,
): number {
  if (!tokenXInfo || !tokenYInfo) return 0

  const xAmount = Number(xRaw) / Number(10n ** BigInt(tokenXInfo.decimals))
  const yAmount = Number(yRaw) / Number(10n ** BigInt(tokenYInfo.decimals))

  return xAmount * tokenXInfo.price_info.price_per_token + yAmount * tokenYInfo.price_info.price_per_token
}

function generateLiquidityChartData(
  positionBinData: PositionBinData[],
  lowerBinId: number,
  upperBinId: number,
  tokenXDecimal: number,
  tokenYDecimal: number,
): ChartBinData[] {
  const binMap = new Map(positionBinData.map((b) => [Number(b.binId), b]))

  const chartBins: ChartBinData[] = []
  for (let i = lowerBinId; i <= upperBinId; i++) {
    const bin = binMap.get(i)
    const positionXAmountInSOL =
      (Number(bin?.positionXAmount || 0) / 10 ** tokenXDecimal) * Number(bin?.pricePerToken || 0)
    const positionYAmountInSOL = Number(bin?.positionYAmount || 0) / 10 ** tokenYDecimal
    chartBins.push({
      binId: i,
      positionXAmountInSOL,
      positionYAmountInSOL,
      price: bin ? Number(bin.pricePerToken) : 0,
    })
  }

  return chartBins
}

function generateLiquidityShape(
  positionData: PositionData,
  positionAddress: string,
  pairAddress: string,
  currentActiveId: number,
  tokenXDecimal: number,
  tokenYDecimal: number,
): LiquidityShape | null {
  if (!positionData) return null

  const minBinId = positionData.lowerBinId
  const maxBinId = positionData.upperBinId
  const totalBins = maxBinId - minBinId + 1

  const binDistribution = generateLiquidityChartData(
    positionData.positionBinData,
    minBinId,
    maxBinId,
    tokenXDecimal,
    tokenYDecimal,
  )

  const tokenTotals = binDistribution.reduce(
    (acc, bin) => ({
      tokenX: acc.tokenX + bin.positionXAmountInSOL,
      tokenY: acc.tokenY + bin.positionYAmountInSOL,
    }),
    { tokenX: 0, tokenY: 0 },
  )

  return {
    positionAddress,
    pairAddress,
    binRange: {
      minBinId,
      maxBinId,
      totalBins,
    },
    binDistribution,
    tokenTotals,
    currentActiveId,
    unit: 'bin',
  }
}

/** One bar per tick range; heights are USD shares of the position's balances. */
function generateProLiquidityShape(
  ranges: ProTickRange[],
  tickCurrentId: number,
  unrealizedPnl: UnrealizedPnL,
  positionAddress: string,
  poolAddress: string,
): LiquidityShape {
  const sortedRanges = [...ranges].sort((a, b) => a.minPrice - b.minPrice)
  const totalLiquidity = ranges.reduce((sum, range) => sum + range.liquidity, 0)
  const valueUsd = Number(unrealizedPnl.balances)
  const tokenXUsd = Number(unrealizedPnl.balanceTokenX.usd)
  const tokenYUsd = Number(unrealizedPnl.balanceTokenY.usd)

  const containingLiquidity = ranges.reduce((sum, range) => {
    return range.lowerTickId <= tickCurrentId && tickCurrentId < range.upperTickId ? sum + range.liquidity : sum
  }, 0)

  const binDistribution = sortedRanges.map((range): ChartBinData => {
    const bar: ChartBinData = {
      binId: range.lowerTickId,
      positionXAmountInSOL: 0,
      positionYAmountInSOL: 0,
      price: range.minPrice,
    }
    if (totalLiquidity <= 0) return bar
    if (range.lowerTickId >= tickCurrentId) {
      // Entirely above the active tick — all token X, priced share of the position value.
      bar.positionXAmountInSOL = (valueUsd * range.liquidity) / totalLiquidity
    } else if (range.upperTickId <= tickCurrentId) {
      // Entirely below the active tick — all token Y.
      bar.positionYAmountInSOL = (valueUsd * range.liquidity) / totalLiquidity
    } else if (containingLiquidity > 0) {
      // Contains the active tick — real balances, split by liquidity.
      bar.positionXAmountInSOL = (tokenXUsd * range.liquidity) / containingLiquidity
      bar.positionYAmountInSOL = (tokenYUsd * range.liquidity) / containingLiquidity
    }
    return bar
  })

  const tokenTotals = binDistribution.reduce(
    (acc, bin) => ({
      tokenX: acc.tokenX + bin.positionXAmountInSOL,
      tokenY: acc.tokenY + bin.positionYAmountInSOL,
    }),
    { tokenX: 0, tokenY: 0 },
  )

  return {
    positionAddress,
    pairAddress: poolAddress,
    binRange: {
      minBinId: ranges.length > 0 ? Math.min(...ranges.map((range) => range.lowerTickId)) : 0,
      maxBinId: ranges.length > 0 ? Math.max(...ranges.map((range) => range.upperTickId)) : 0,
      totalBins: ranges.length,
    },
    binDistribution,
    tokenTotals,
    currentActiveId: tickCurrentId,
    unit: 'tick',
  }
}

/**
 * Pure function: transforms raw position data + token info + PnL into
 * a display-ready view model. No side effects, no store access.
 */
export function computePositionViewData(input: ComputeViewInput): PositionViewModel {
  return input.protocol === 'dlmm-pro' ? proViewModel(input) : classicViewModel(input)
}

function classicViewModel(input: ClassicComputeInput): PositionViewModel {
  const { positionData, activeId, positionAddress, poolAddress, tokenXInfo, tokenYInfo, pnlData } = input

  const hasTokenData = tokenXInfo !== null && tokenYInfo !== null

  const totalValue =
    positionData && hasTokenData
      ? formatUSD(
          calculateTokenPairUSD(
            BigInt(positionData.totalXAmount),
            BigInt(positionData.totalYAmount),
            tokenXInfo,
            tokenYInfo,
          ),
        )
      : '$0.00'

  const inRange = positionData ? activeId >= positionData.lowerBinId && activeId <= positionData.upperBinId : false

  const currentPrice =
    tokenXInfo && tokenYInfo
      ? formatPriceUSD(tokenXInfo.price_info.price_per_token / tokenYInfo.price_info.price_per_token)
      : '$0.00'

  const unrealizedFeesDisplay =
    tokenXInfo && tokenYInfo && positionData
      ? `${formatTokenAmount(positionData.feeX.toString(), tokenXInfo.decimals)} ${tokenXInfo.symbol} / ${formatTokenAmount(positionData.feeY.toString(), tokenYInfo.decimals)} ${tokenYInfo.symbol}`
      : '-'

  const claimedFeesDisplay =
    tokenXInfo && tokenYInfo && positionData
      ? `${formatTokenAmount(positionData.totalClaimedFeeXAmount.toString(), tokenXInfo.decimals)} ${tokenXInfo.symbol} / ${formatTokenAmount(positionData.totalClaimedFeeYAmount.toString(), tokenYInfo.decimals)} ${tokenYInfo.symbol}`
      : '-'

  const unrealizedFeesValue =
    tokenXInfo && tokenYInfo && positionData
      ? formatUSD(
          calculateTokenPairUSD(
            BigInt(positionData.feeX.toString()),
            BigInt(positionData.feeY.toString()),
            tokenXInfo,
            tokenYInfo,
          ),
        )
      : '$0.00'

  const claimedFeesValue =
    tokenXInfo && tokenYInfo && positionData
      ? formatUSD(
          calculateTokenPairUSD(
            BigInt(positionData.totalClaimedFeeXAmount.toString()),
            BigInt(positionData.totalClaimedFeeYAmount.toString()),
            tokenXInfo,
            tokenYInfo,
          ),
        )
      : '$0.00'

  const liquidityShape =
    positionData && tokenXInfo && tokenYInfo
      ? generateLiquidityShape(
          positionData,
          positionAddress,
          poolAddress,
          activeId,
          tokenXInfo.decimals,
          tokenYInfo.decimals,
        )
      : null

  const feesTvl24h = parseFeePerTvl24h(pnlData?.feePerTvl24h)

  return {
    totalValue,
    inRange,
    currentPrice,
    unrealizedFeesDisplay,
    claimedFeesDisplay,
    unrealizedFeesValue,
    claimedFeesValue,
    liquidityShape,
    pnlSol: parsePnlNumber(pnlData?.pnlSol),
    pnlSolPctChange: parsePnlNumber(pnlData?.pnlSolPctChange),
    feesTvl24h,
  }
}

function proViewModel(input: ProComputeInput): PositionViewModel {
  const { ranges, tickCurrentId, poolPrice, positionAddress, poolAddress, tokenXInfo, tokenYInfo, pnlData } = input
  const unrealizedPnl = pnlData.unrealizedPnl ?? ZERO_UNREALIZED_PNL
  const hasTokenData = tokenXInfo !== null && tokenYInfo !== null

  const inRange = ranges.some((range) => range.lowerTickId <= tickCurrentId && tickCurrentId < range.upperTickId)

  const totalValue = formatUSD(Number(unrealizedPnl.balances))

  const currentPrice = formatPriceUSD(poolPrice)

  const unrealizedFeesDisplay = hasTokenData
    ? `${formatDecimalTokenAmount(unrealizedPnl.unclaimedFeeTokenX.amount, tokenXInfo.decimals)} ${tokenXInfo.symbol} / ${formatDecimalTokenAmount(unrealizedPnl.unclaimedFeeTokenY.amount, tokenYInfo.decimals)} ${tokenYInfo.symbol}`
    : '-'

  const claimedFeesDisplay = hasTokenData
    ? `${formatDecimalTokenAmount(pnlData.allTimeFees.tokenX.amount, tokenXInfo.decimals)} ${tokenXInfo.symbol} / ${formatDecimalTokenAmount(pnlData.allTimeFees.tokenY.amount, tokenYInfo.decimals)} ${tokenYInfo.symbol}`
    : '-'

  const unrealizedFeesValue = formatUSD(
    Number(unrealizedPnl.unclaimedFeeTokenX.usd) + Number(unrealizedPnl.unclaimedFeeTokenY.usd),
  )

  const claimedFeesValue = formatUSD(Number(pnlData.allTimeFees.total.usd))

  const liquidityShape = generateProLiquidityShape(ranges, tickCurrentId, unrealizedPnl, positionAddress, poolAddress)

  const feesTvl24h = parseFeePerTvl24h(pnlData.feePerTvl24h)

  return {
    totalValue,
    inRange,
    currentPrice,
    unrealizedFeesDisplay,
    claimedFeesDisplay,
    unrealizedFeesValue,
    claimedFeesValue,
    liquidityShape,
    pnlSol: parsePnlNumber(pnlData.pnlSol),
    pnlSolPctChange: parsePnlNumber(pnlData.pnlSolPctChange),
    feesTvl24h,
  }
}
