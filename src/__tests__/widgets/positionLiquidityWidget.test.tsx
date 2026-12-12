import { buildWidgetTree } from 'react-native-android-widget/src/api/build-widget-tree'
import type { WidgetTree } from 'react-native-android-widget/src/api/build-widget-tree'
import type { WidgetInfo, WidgetRepresentation } from 'react-native-android-widget'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { themeTokens } from '../../config/theme'
import type { ProPositionPnL, ProTickRange } from '../../services/dlmmProApi'
import type { PortfolioResult, ResolvedPosition } from '../../services/positionPipeline'
import { setStoredWalletAddress } from '../../stores/walletStore'
import type { LiquidityShape } from '../../utils/positions/computePositionViewData'
import { computePositionViewData } from '../../utils/positions/computePositionViewData'
import { buildLiquidityGraph, PADDING } from '../../widgets/liquidityGraph'
import { toPositionWidgetData } from '../../widgets/positionWidgetData'
import portfolioWidgetTaskHandler from '../../widgets/portfolioWidgetTaskHandler'

const native = vi.hoisted(() => ({
  storage: new Map<string, Map<string, string | number>>(),
  rendered: new Map<number, WidgetTree>(),
  history: [] as WidgetTree[],
  widgetIds: [10, 11],
  loadPortfolio: vi.fn<(...args: unknown[]) => Promise<PortfolioResult>>(),
  lookup: vi.fn(async () => {}),
}))

let widgetDims = { width: 320, height: 340 }

function info(widgetId: number): WidgetInfo {
  return {
    widgetName: 'PositionLiquidity',
    widgetId,
    width: widgetDims.width,
    height: widgetDims.height,
    screenInfo: { screenWidthDp: 400, screenHeightDp: 800, density: 1, densityDpi: 160 },
  }
}

vi.mock('react-native-mmkv', () => ({
  createMMKV: ({ id }: { id: string }) => {
    const store = (): Map<string, string | number> => {
      if (!native.storage.has(id)) native.storage.set(id, new Map())
      return native.storage.get(id)!
    }
    return {
      getString: (key: string) => store().get(key),
      getNumber: (key: string) => store().get(key),
      set: (key: string, value: string | number) => store().set(key, value),
      remove: (key: string) => store().delete(key),
    }
  },
}))
vi.mock('react-native-android-widget', async () => ({
  // Use the library's real primitives and tree conversion, replacing only native transport.
  ...(await vi.importActual('react-native-android-widget/src/widgets/FlexWidget')),
  ...(await vi.importActual('react-native-android-widget/src/widgets/TextWidget')),
  ...(await vi.importActual('react-native-android-widget/src/widgets/SvgWidget')),
  getWidgetInfo: async (widgetName: string) => (widgetName === 'PositionLiquidity' ? native.widgetIds.map(info) : []),
  requestWidgetUpdateById: async ({
    widgetId,
    renderWidget,
  }: {
    widgetId: number
    renderWidget: (info: WidgetInfo) => WidgetRepresentation | Promise<WidgetRepresentation>
  }) => {
    await native.lookup()
    const tree = await renderWidget(info(widgetId))
    const converted = buildWidgetTree('light' in tree ? tree.light : tree)
    native.rendered.set(widgetId, converted)
    native.history.push(converted)
  },
}))
vi.mock('../../config/env', () => ({ env: { devMock: false } }))
vi.mock('../../services/positionPipeline', () => ({
  createPositionPipeline: () => ({ loadPortfolio: native.loadPortfolio }),
}))

function shape(activeId = 2, count = 3): LiquidityShape {
  return {
    positionAddress: 'position-A',
    pairAddress: 'pool',
    binRange: { minBinId: 1, maxBinId: count, totalBins: count },
    currentActiveId: activeId,
    tokenTotals: { tokenX: 1, tokenY: 2 },
    unit: 'bin',
    binDistribution: Array.from({ length: count }, (_, index) => ({
      binId: index + 1,
      positionXAmountInSOL: index + 1,
      positionYAmountInSOL: index === 1 ? 2 : 0,
      price: 140 + index,
    })),
  }
}

function position(address: string): ResolvedPosition {
  const liquidityShape = { ...shape(), positionAddress: address }
  const token = {
    mint: 'mint',
    symbol: 'SOL',
    decimals: 9,
    supply: 0,
    cdn_url: '',
    price_info: { price_per_token: 145, currency: 'USD' },
  }
  return {
    id: address,
    protocol: 'dlmm',
    positionAddress: address,
    poolAddress: 'pool',
    tokenXMint: 'SOL-mint',
    tokenYMint: 'USDC-mint',
    tokenXInfo: token,
    tokenYInfo: { ...token, symbol: 'USDC' },
    vm: {
      inRange: true,
      totalValue: '$1,250.00',
      currentPrice: '$145.00',
      unrealizedFeesDisplay: '',
      claimedFeesDisplay: '',
      unrealizedFeesValue: '$12.50',
      claimedFeesValue: '$0.00',
      pnlSol: 0.2,
      pnlSolPctChange: 2,
      feesTvl24h: null,
      liquidityShape,
    },
  }
}

function portfolio(addresses = ['position-A', 'position-B', 'position-C']): PortfolioResult {
  return {
    positions: addresses.map(position),
    summary: null,
    hasPnLData: true,
    outOfRangeCount: 0,
    poolAddresses: ['pool'],
    positionCount: addresses.length,
    failedSources: [],
  }
}

const PRO_RANGES: ProTickRange[] = [
  { lowerTickId: 100, upperTickId: 110, minPrice: 140, maxPrice: 150, liquidity: 500_000 },
  { lowerTickId: 120, upperTickId: 130, minPrice: 150, maxPrice: 160, liquidity: 1_000_000 },
  { lowerTickId: 140, upperTickId: 150, minPrice: 160, maxPrice: 170, liquidity: 500_000 },
]

const PRO_MIN_TICK = Math.min(...PRO_RANGES.map((range) => range.lowerTickId))
const PRO_MAX_TICK = Math.max(...PRO_RANGES.map((range) => range.upperTickId))

const PRO_PNL: ProPositionPnL = {
  positionAddress: 'position-pro',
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
}

function proPortfolio(tick: number): PortfolioResult {
  const token = {
    mint: 'mint',
    symbol: 'SOL',
    decimals: 9,
    supply: 0,
    cdn_url: '',
    price_info: { price_per_token: 145, currency: 'USD' },
  }
  const resolved: ResolvedPosition = {
    id: 'position-pro',
    protocol: 'dlmm-pro',
    positionAddress: 'position-pro',
    poolAddress: 'pool-pro',
    tokenXMint: 'SOL-mint',
    tokenYMint: 'USDC-mint',
    tokenXInfo: token,
    tokenYInfo: { ...token, symbol: 'USDC' },
    vm: computePositionViewData({
      protocol: 'dlmm-pro',
      positionAddress: 'position-pro',
      poolAddress: 'pool-pro',
      tokenXInfo: token,
      tokenYInfo: { ...token, symbol: 'USDC' },
      ranges: PRO_RANGES,
      tickCurrentId: tick,
      poolPrice: 155.25,
      pnlData: PRO_PNL,
    }),
  }
  return {
    positions: [resolved],
    summary: null,
    hasPnLData: true,
    outOfRangeCount: 0,
    poolAddresses: ['pool-pro'],
    positionCount: 1,
    failedSources: [],
  }
}

function rectFills(widgetId = 10): string[] {
  const svgString = svg(widgetId) ?? ''
  return [...svgString.matchAll(/<rect [^>]*fill="([^"]+)"/g)].map((match) => match[1])
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function flattened(tree: WidgetTree | undefined): WidgetTree[] {
  return tree ? [tree, ...(tree.children ?? []).flatMap(flattened)] : []
}

function visible(widgetId = 10): string {
  return flattened(native.rendered.get(widgetId))
    .map((node) => (node.props as { text?: string }).text ?? '')
    .join(' ')
}

function svg(widgetId = 10): string | undefined {
  return flattened(native.rendered.get(widgetId))
    .map((node) => (node.props as { svgString?: string }).svgString)
    .find(Boolean)
}

async function run(action?: string, widgetId = 10): Promise<void> {
  await portfolioWidgetTaskHandler({
    widgetInfo: info(widgetId),
    widgetAction: action ? 'WIDGET_CLICK' : 'WIDGET_UPDATE',
    clickAction: action,
    renderWidget: () => {},
  })
}

beforeEach(() => {
  widgetDims = { width: 320, height: 340 }
  native.storage.clear()
  native.rendered.clear()
  native.history.length = 0
  native.widgetIds = [10, 11]
  native.loadPortfolio.mockReset().mockResolvedValue(portfolio())
  native.lookup.mockReset().mockResolvedValue(undefined)
  setStoredWalletAddress('wallet-A')
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('position liquidity widget', () => {
  it('renders each position using native-compatible components and a real liquidity SVG', async () => {
    await run()
    expect(visible()).toContain('SOL / USDC')
    expect(visible()).toContain('position-A')
    expect(visible()).toContain('$1,250.00')
    expect(visible()).toContain('+0.2000 SOL')
    expect(visible()).toContain('IN RANGE')
    expect(visible()).toContain('1 / 3')
    expect(svg()).toContain('<rect')
    expect(svg()).toContain(themeTokens.dark.primary)
    expect(visible(11)).toContain('position-A')
  })

  it('navigates independently per instance without fetching and wraps in both directions', async () => {
    await run()
    await run('NEXT_POSITION')
    expect(visible()).toContain('position-B')
    expect(visible(11)).toContain('position-A')
    await run('PREVIOUS_POSITION')
    await run('PREVIOUS_POSITION')
    expect(visible()).toContain('position-C')
    await run('NEXT_POSITION')
    expect(visible()).toContain('position-A')
    expect(native.loadPortfolio).toHaveBeenCalledTimes(1)
  })

  it('keeps the selected address across reordered data and falls back when it closes', async () => {
    await run()
    await run('NEXT_POSITION')
    native.loadPortfolio.mockResolvedValueOnce(portfolio(['position-C', 'position-B', 'position-A']))
    await run()
    expect(visible()).toContain('position-B')
    native.loadPortfolio.mockResolvedValueOnce(portfolio(['position-C', 'position-A']))
    await run()
    expect(visible()).toContain('position-A')
    expect(visible()).toContain('1 / 2')
  })

  it('keeps navigation made while a refresh is in progress', async () => {
    await run()
    const pending = deferred<PortfolioResult>()
    native.loadPortfolio.mockReturnValueOnce(pending.promise)
    const refresh = run('REFRESH')
    await vi.waitFor(() => expect(native.loadPortfolio).toHaveBeenCalledTimes(2))
    await run('NEXT_POSITION')
    expect(visible()).toContain('Updating…')
    pending.resolve(portfolio())
    await refresh
    expect(visible()).toContain('position-B')
  })

  it('does not reuse a previous wallet’s cached graph or late response', async () => {
    await run()
    const pending = deferred<PortfolioResult>()
    native.loadPortfolio.mockReturnValueOnce(pending.promise)
    const refresh = run('REFRESH')
    await vi.waitFor(() => expect(native.loadPortfolio).toHaveBeenCalledTimes(2))
    setStoredWalletAddress('wallet-B')
    native.loadPortfolio.mockResolvedValueOnce(portfolio(['position-D']))
    await run('REFRESH')
    pending.resolve(portfolio())
    await refresh
    expect(visible()).toContain('position-D')
    expect(visible()).not.toContain('position-A')
  })

  it('clears data on disconnect and does not restore it on reconnect', async () => {
    await run()
    await run('NEXT_POSITION')
    setStoredWalletAddress(undefined)
    await run()
    expect(visible()).toContain('Connect wallet')
    expect(svg()).toBeUndefined()
    setStoredWalletAddress('wallet-A')
    const pending = deferred<PortfolioResult>()
    native.loadPortfolio.mockReturnValueOnce(pending.promise)
    const refresh = run()
    await vi.waitFor(() => expect(visible()).toContain('Loading positions'))
    expect(svg()).toBeUndefined()
    pending.resolve(portfolio())
    await refresh
    expect(visible()).toContain('position-A')
  })

  it('replaces closed positions with the empty state, including on subsequent navigation', async () => {
    await run()
    native.loadPortfolio.mockResolvedValue(portfolio([]))
    await run()
    expect(visible()).toContain('No open positions')
    expect(svg()).toBeUndefined()
    await run('NEXT_POSITION')
    expect(visible()).not.toContain('position-A')
  })

  it('shows missing prices and liquidity as unavailable instead of inventing zero values', async () => {
    const data = portfolio(['position-A'])
    data.positions[0].tokenXInfo = null
    data.positions[0].vm.liquidityShape = null
    native.loadPortfolio.mockResolvedValueOnce(data)
    await run()
    expect(visible()).toContain('Liquidity data unavailable')
    expect(visible()).not.toContain('$1,250.00')
    expect(visible()).toContain('position-A')
  })

  it('retains the last graph and timestamp on a failed refresh and offers retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await run()
    native.loadPortfolio.mockRejectedValueOnce(new Error('offline'))
    await run('REFRESH')
    expect(visible()).toContain('Could not update. Tap Refresh to retry.')
    expect(visible()).toContain('position-A')
    expect(svg()).toContain('<rect')
  })

  it('returns to a retry state before a stalled fetch exhausts the headless deadline', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await run()
    vi.useFakeTimers()
    const pending = deferred<PortfolioResult>()
    native.loadPortfolio.mockReturnValueOnce(pending.promise)
    const refresh = run('REFRESH')
    await vi.advanceTimersByTimeAsync(20_000)
    await refresh
    expect(visible()).toContain('Could not update. Tap Refresh to retry.')
    expect(visible()).not.toContain('Updating…')
    pending.resolve(portfolio(['late-position']))
    await vi.advanceTimersByTimeAsync(0)
    expect(visible()).toContain('position-A')
  })

  it('does not fetch positions when this widget type is not installed', async () => {
    native.widgetIds = []
    await run()
    expect(native.loadPortfolio).not.toHaveBeenCalled()
  })

  it('forgets a deleted widget’s selection', async () => {
    await run()
    await run('NEXT_POSITION')
    await portfolioWidgetTaskHandler({ widgetInfo: info(10), widgetAction: 'WIDGET_DELETED', renderWidget: () => {} })
    await run()
    expect(visible()).toContain('position-A')
  })

  it('persists per-instance navigation across headless module reloads', async () => {
    await run()
    await run('NEXT_POSITION')
    vi.resetModules()
    const { default: handler } = await import('../../widgets/portfolioWidgetTaskHandler')
    await handler({
      widgetInfo: info(10),
      widgetAction: 'WIDGET_CLICK',
      clickAction: 'NEXT_POSITION',
      renderWidget: () => {},
    })
    expect(visible()).toContain('position-C')
    expect(native.loadPortfolio).toHaveBeenCalledTimes(1)
  })
})

describe('layout tiers', () => {
  it('keeps the chart visible and drops chrome rows as the widget shrinks', async () => {
    await run()
    expect(svg()).toContain('<rect')
    expect(visible()).toContain('UNREALIZED FEES')
    expect(visible()).toContain('Dashed line: active bin')
    expect(visible()).toContain('LIQUIDITY SHAPE')
    expect(visible()).toContain('$1,250.00')

    widgetDims = { width: 320, height: 270 }
    await run()
    expect(svg()).toContain('<rect')
    expect(visible()).toContain('LIQUIDITY SHAPE')
    expect(visible()).toContain('$1,250.00')
    expect(visible()).toContain('position-A')
    expect(visible()).not.toContain('UNREALIZED FEES')
    expect(visible()).not.toContain('Dashed line: active bin')

    widgetDims = { width: 320, height: 210 }
    await run()
    expect(svg()).toContain('<rect')
    expect(visible()).toContain('$1,250.00')
    expect(visible()).not.toContain('position-A')
    expect(visible()).not.toContain('LIQUIDITY SHAPE')
    expect(visible()).not.toContain('UNREALIZED FEES')

    widgetDims = { width: 320, height: 160 }
    await run()
    expect(svg()).toContain('<rect')
    expect(visible()).not.toContain('$1,250.00')
    expect(visible()).not.toContain('UNREALIZED FEES')

    widgetDims = { width: 320, height: 140 }
    await run()
    expect(svg()).toContain('<rect')
    expect(visible()).toContain('1 / 3')
  })
})

describe('liquidity graph', () => {
  it('keeps a flat distribution flat when bin counts do not divide evenly into bars', () => {
    const flat = shape(250, 500)
    for (const bin of flat.binDistribution) {
      bin.positionXAmountInSOL = 10
      bin.positionYAmountInSOL = 0
    }
    const graph = buildLiquidityGraph(flat, 288, 80)!
    const heights = [...graph.svg.matchAll(/<rect [^>]*height="([^"]+)"/g)].map((match) => Number(match[1]))
    expect(heights).toHaveLength(48)
    expect(new Set(heights)).toEqual(new Set([68]))
  })

  it('groups large ranges while preserving a bounded bar count and finite coordinates', () => {
    const graph = buildLiquidityGraph(shape(123, 500), 288, 80)!
    expect(graph.svg.match(/<rect /g)).toHaveLength(48)
    expect(graph.svg).not.toMatch(/NaN|Infinity/)
    expect(graph.totalBins).toBe(500)
    expect(graph.minPrice).toBe('140.0')
    expect(graph.maxPrice).toBe('639.0')
  })

  it.each([0, 4])('places an out-of-range marker at the edge for active bin %s', (activeId) => {
    const graph = buildLiquidityGraph(shape(activeId), 288, 80)!
    expect(graph.svg).toContain(`stroke="${themeTokens.dark.secondary}" stroke-width="1.5"`)
    expect(graph.svg).not.toContain(`fill="${themeTokens.dark.primary}"`)
    expect(graph.svg).toContain(`x1="${activeId === 0 ? 6 : 282}" y1="1"`)
  })

  it('handles empty, single-bin, and zero-liquidity shapes without invalid SVG', () => {
    expect(buildLiquidityGraph(null, 288, 80)).toBeNull()
    const single = shape(1, 1)
    single.binDistribution[0].positionXAmountInSOL = 0
    const graph = buildLiquidityGraph(single, 288, 80)!
    expect(graph.svg).not.toMatch(/NaN|Infinity/)
    expect(graph.svg.match(/<rect /g)).toHaveLength(1)
    expect(graph.minPrice).toBe(graph.maxPrice)
  })

  it('maps positions to JSON-safe snapshots with stable on-chain addresses', () => {
    const data = portfolio(['position-B', 'position-A'])
    const snapshot = toPositionWidgetData(data)
    expect(snapshot.map((item) => item.positionAddress)).toEqual(['position-A', 'position-B'])
    expect(() => JSON.stringify(snapshot)).not.toThrow()
    expect(snapshot[0]).not.toHaveProperty('position')
  })
})

describe('pro liquidity widget', () => {
  it('draws one bar per range and marks the range holding the tick primary', async () => {
    native.loadPortfolio.mockResolvedValueOnce(proPortfolio(125))
    await run()
    expect(rectFills()).toEqual([themeTokens.dark.secondary, themeTokens.dark.primary, themeTokens.dark.border])
    const innerWidth = Math.max(120, widgetDims.width - 32) - PADDING * 2
    const fraction = Math.max(0, Math.min(1, (125 - PRO_MIN_TICK) / (PRO_MAX_TICK - PRO_MIN_TICK)))
    expect(svg()).toContain(`x1="${PADDING + fraction * innerWidth}" y1="1"`)
    expect(svg()).toContain(`stroke="${themeTokens.dark.primary}" stroke-width="1.5"`)
    expect(visible()).toContain('3 ranges')
    expect(visible()).toContain('Dashed line: active tick')
    expect(visible()).toContain('IN RANGE')
  })

  it('marks no bar when the tick falls in a gap', async () => {
    native.loadPortfolio.mockResolvedValueOnce(proPortfolio(115))
    await run()
    expect(rectFills()).toEqual([themeTokens.dark.secondary, themeTokens.dark.border, themeTokens.dark.border])
    expect(svg()).not.toContain(`fill="${themeTokens.dark.primary}"`)
    const innerWidth = Math.max(120, widgetDims.width - 32) - PADDING * 2
    const fraction = Math.max(0, Math.min(1, (115 - PRO_MIN_TICK) / (PRO_MAX_TICK - PRO_MIN_TICK)))
    expect(svg()).toContain(`x1="${PADDING + fraction * innerWidth}" y1="1"`)
    expect(svg()).toContain(`stroke="${themeTokens.dark.secondary}" stroke-width="1.5"`)
    expect(visible()).toContain('OUT OF RANGE')
    expect(visible()).toContain('Active tick is outside this range')
  })

  it('pins the marker to the left edge when the tick is below every range', async () => {
    native.loadPortfolio.mockResolvedValueOnce(proPortfolio(50))
    await run()
    expect(svg()).toContain(`x1="${PADDING}" y1="1"`)
  })

  it('pins the marker to the right edge when the tick is above every range', async () => {
    const innerWidth = Math.max(120, widgetDims.width - 32) - PADDING * 2
    native.loadPortfolio.mockResolvedValueOnce(proPortfolio(500))
    await run()
    expect(svg()).toContain(`x1="${PADDING + innerWidth}" y1="1"`)
  })
})
