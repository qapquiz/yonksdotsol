import { buildWidgetTree } from 'react-native-android-widget/src/api/build-widget-tree'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PositionPnLData } from '../../services/dlmmApi'
import { createPositionPipeline, type PositionPipeline } from '../../services/positionPipeline'
import { CacheManager } from '../../utils/cache/CacheManager'
import PositionLiquidityWidget from '../../widgets/PositionLiquidityWidget'
import { toPositionWidgetData } from '../../widgets/positionWidgetData'

// ─── Mocks ────────────────────────────────────────────────────────────

vi.mock('react-native-android-widget', async () => ({
  ...(await vi.importActual('react-native-android-widget/src/widgets/FlexWidget')),
  ...(await vi.importActual('react-native-android-widget/src/widgets/TextWidget')),
  ...(await vi.importActual('react-native-android-widget/src/widgets/SvgWidget')),
}))

// Mock DLMM SDK
vi.mock('@meteora-ag/dlmm', () => ({
  default: {
    getAllLbPairPositionsByUser: vi.fn(),
  },
}))

// Mock @solana/web3.js PublicKey
vi.mock('@solana/web3.js', () => {
  class MockPublicKey {
    private value: string
    constructor(val: string) {
      this.value = val
    }
    toString() {
      return this.value
    }
    toBase58() {
      return this.value
    }
  }
  return { Connection: vi.fn(), PublicKey: MockPublicKey }
})

// Exercise the real API clients and pagination; replace only their network
// transport. Classic PnL and the DLMM Pro API share the global fetch, so
// routes pick the responder by URL and an unmatched URL rejects — failing
// whichever source fed on it.
const fetchMock = vi.fn()

const PRO_HOST = 'dlmm-pro.datapi.meteora.ag'
const isProUrl = (url: unknown) => String(url).includes(PRO_HOST)
const isClassicPnlUrl = (url: unknown) => String(url).includes('/pnl?')
const classicCalls = () => fetchMock.mock.calls.filter(([url]) => !isProUrl(url))
const proCalls = () => fetchMock.mock.calls.filter(([url]) => isProUrl(url))

function page(body: unknown): Response {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
}

function pnlPage(positions: PositionPnLData[], hasNext = false): unknown {
  return { positions, hasNext }
}

type FetchRoute = { match: (url: string) => boolean; reply: (url: string) => unknown }

const routes = new Map<string, FetchRoute>()

function setRoute(name: string, match: (url: string) => boolean, reply: (url: string) => unknown): void {
  routes.set(name, { match, reply })
}

/** One page per call; a fetch past the last given page rejects, as a failed later page would. */
function routeClassicPnl(...pages: unknown[]): void {
  let pageIdx = 0
  setRoute('classicPnl', isClassicPnlUrl, () => {
    if (pageIdx >= pages.length) throw new Error('classic PnL page failed')
    return pages[pageIdx++]
  })
}

function routePro(pools: unknown[], positionsByPool: Record<string, unknown[]>): void {
  setRoute(
    'proPositions',
    (url) => isProUrl(url) && url.includes('/positions/pools/'),
    (url) => {
      const pool = url.split('/positions/pools/')[1].split('?')[0]
      return { data: positionsByPool[pool] ?? [], current_page: 1, pages: 1 }
    },
  )
  setRoute('proPools', isProUrl, () => ({ data: pools, current_page: 1, pages: 1 }))
}

// ─── DLMM Pro fixtures ────────────────────────────────────────────────

const PRO_MINT_X = 'ProMintX1111111111111111111111111111111111111111'
const PRO_MINT_Y = 'ProMintY1111111111111111111111111111111111111111'
const PRO_POOL_ADDRESS = 'pro-pool-1'

function proAmount(amount: number, usd: number): Record<string, unknown> {
  return { amount, amount_sol: null, usd }
}

function proPair(xUsd: number, yUsd: number, totalUsd: number): Record<string, unknown> {
  return {
    token_x: proAmount(1, xUsd),
    token_y: proAmount(1, yUsd),
    total: { usd: totalUsd, sol: null },
  }
}

const PRO_POOL_WIRE = {
  pool_address: PRO_POOL_ADDRESS,
  token_x: PRO_MINT_X,
  token_y: PRO_MINT_Y,
  pool: { tick_current_id: 125, pool_price: 155.25, tick_spacing: 10 },
  positions_open: 1,
}

function proPositionWire(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    position_address: 'pro-pos-1',
    nft_mint: 'pro-nft-1',
    pool_address: PRO_POOL_ADDRESS,
    token_x: PRO_MINT_X,
    token_y: PRO_MINT_Y,
    current_ranges: [{ lower_tick_id: 120, upper_tick_id: 130, min_price: 150, max_price: 160, liquidity: 1000 }],
    out_of_range: false,
    fee_per_tvl_24h: 0.42,
    is_closed: false,
    pnl_usd: 30,
    pnl_pct_change: 4.2,
    pnl_sol: 0.2,
    pnl_sol_pct_change: 4.2,
    all_time_deposits: proPair(0, 0, 100),
    all_time_withdrawals: proPair(0, 0, 0),
    all_time_fees: proPair(2, 1, 3),
    unrealized_pnl: {
      balances: 1234.5,
      balances_sol: 8,
      balance_token_x: proAmount(4, 734.5),
      balance_token_y: proAmount(500, 500),
      unclaimed_fee_token_x: proAmount(0.1, 15),
      unclaimed_fee_token_y: proAmount(5, 5),
      unclaimed_reward_token_x: proAmount(0, 0),
      unclaimed_reward_token_y: proAmount(0, 0),
    },
    created_at: 1700000000,
    closed_at: null,
    ...overrides,
  }
}

// Mock token fetching
vi.mock('../../tokens', () => ({
  fetchTokenFromRpc: vi.fn(),
  fetchTokensFromRpc: vi.fn(),
}))

// Mock env
vi.mock('../../config/env', () => ({
  env: { rpcUrl: 'https://test.rpc' },
}))

// Mock config/cache
vi.mock('../../config/cache', () => ({
  CACHE_TTL: {
    POSITIONS: 60 * 1000,
    UPNL_PER_POSITION: 15 * 60 * 1000,
    TOKEN_DATA: 60 * 1000,
  },
}))

// Mock connection
vi.mock('../../config/connection', () => ({
  getSharedConnection: vi.fn(() => ({})),
}))

// ─── Test data ─────────────────────────────────────────────────────────

const MOCK_TOKEN_X = {
  mint: 'So11111111111111111111111111111111111111112',
  symbol: 'SOL',
  supply: 1_000_000_000,
  decimals: 9,
  cdn_url: 'https://example.com/sol.png',
  price_info: { price_per_token: 150, currency: 'USD' },
}

const MOCK_TOKEN_Y = {
  mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  symbol: 'USDC',
  supply: 1_000_000_000,
  decimals: 6,
  cdn_url: 'https://example.com/usdc.png',
  price_info: { price_per_token: 1, currency: 'USD' },
}

const MOCK_PNL_DATA: PositionPnLData = {
  positionAddress: 'pos-addr-0',
  minPrice: '0.5',
  maxPrice: '2.0',
  lowerBinId: 40,
  upperBinId: 60,
  feePerTvl24h: '1.31', // API returns a percentage (1.31 = 1.31% daily)
  isClosed: false,
  pnlUsd: '50',
  pnlPctChange: '10.5',
  pnlSol: 0.5,
  pnlSolPctChange: 10.5,
  allTimeDeposits: {
    tokenX: { amount: '0', amountSol: null, usd: '0' },
    tokenY: { amount: '0', amountSol: null, usd: '0' },
    total: { usd: '100', sol: '1.0' },
  },
  allTimeWithdrawals: {
    tokenX: { amount: '0', amountSol: null, usd: '0' },
    tokenY: { amount: '0', amountSol: null, usd: '0' },
    total: { usd: '0', sol: null },
  },
  allTimeFees: {
    tokenX: { amount: '0', amountSol: null, usd: '0' },
    tokenY: { amount: '0', amountSol: null, usd: '0' },
    total: { usd: '0', sol: null },
  },
  unrealizedPnl: {
    balances: 300,
    balancesSol: '1.5',
    balanceTokenX: { amount: '0', amountSol: null, usd: '0' },
    balanceTokenY: { amount: '0', amountSol: null, usd: '0' },
    unclaimedFeeTokenX: { amount: '100', amountSol: '0.1', usd: '10' },
    unclaimedFeeTokenY: { amount: '50', amountSol: '0.05', usd: '5' },
    unclaimedRewardTokenX: { amount: '0', amountSol: null, usd: '0' },
    unclaimedRewardTokenY: { amount: '0', amountSol: null, usd: '0' },
  },
  isOutOfRange: false,
  poolActiveBinId: 50,
  poolActivePrice: '1.0',
  createdAt: 1700000000,
  closedAt: null,
}

// ─── Tests ────────────────────────────────────────────────────────────

describe('PositionPipeline', () => {
  let pipeline: PositionPipeline
  let cache: CacheManager

  beforeEach(() => {
    vi.clearAllMocks()
    routes.clear()
    fetchMock.mockReset()
    fetchMock.mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : String((input as Request).url)
      for (const r of routes.values()) {
        if (r.match(url)) return page(r.reply(url))
      }
      console.error('NO ROUTE', url)
      throw new Error(`no fetch route for ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    cache = CacheManager.createFresh()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('loadPortfolio — empty wallet', () => {
    it('returns empty result when wallet has no positions', async () => {
      const DLMM = await import('@meteora-ag/dlmm')
      vi.mocked(DLMM.default.getAllLbPairPositionsByUser).mockResolvedValue(new Map())
      routePro([], {})

      pipeline = createPositionPipeline({ cache })

      const result = await pipeline.loadPortfolio('wallet1')

      expect(result.positions).toEqual([])
      expect(result.summary).toBeNull()
      expect(result.hasPnLData).toBe(false)
      expect(result.outOfRangeCount).toBe(0)
      expect(result.positionCount).toBe(0)
      expect(result.poolAddresses).toEqual([])
      expect(result.failedSources).toEqual([])
    })
  })

  describe('loadPortfolio — with positions', () => {
    it.each([false, true])('resolves and caches every PnL page (paginated: %s)', async (paginated) => {
      // Create a mock position
      const mockPosition = {
        publicKey: { toString: () => 'pos-pubkey', toBase58: () => 'pos-pubkey' },
        tokenX: { mint: { address: { toBase58: () => MOCK_TOKEN_X.mint } } },
        tokenY: { mint: { address: { toBase58: () => MOCK_TOKEN_Y.mint } } },
        lbPair: { activeId: 50 },
        lbPairPositionsData: [
          {
            publicKey: { toBase58: () => 'pos-addr-0' },
            positionData: {
              totalXAmount: '1000000000',
              totalYAmount: '1000000',
              lowerBinId: 40,
              upperBinId: 60,
              positionBinData: [],
              feeX: { toString: () => '100000000' },
              feeY: { toString: () => '100000' },
              totalClaimedFeeXAmount: { toString: () => '200000000' },
              totalClaimedFeeYAmount: { toString: () => '200000' },
            },
          },
        ],
      }

      if (paginated) {
        mockPosition.lbPairPositionsData.push({
          ...mockPosition.lbPairPositionsData[0],
          publicKey: { toBase58: () => 'pos-addr-1' },
        })
      }

      const positionsMap = new Map([['pool1', mockPosition as any]])
      const DLMM = await import('@meteora-ag/dlmm')
      vi.mocked(DLMM.default.getAllLbPairPositionsByUser).mockResolvedValue(positionsMap)

      // Mock token fetching
      const { fetchTokensFromRpc } = await import('../../tokens')
      vi.mocked(fetchTokensFromRpc).mockResolvedValue(
        new Map([
          [MOCK_TOKEN_X.mint, MOCK_TOKEN_X as any],
          [MOCK_TOKEN_Y.mint, MOCK_TOKEN_Y as any],
        ]),
      )

      // Mock PnL fetching
      const pnlPages = paginated
        ? [pnlPage([MOCK_PNL_DATA], true), pnlPage([{ ...MOCK_PNL_DATA, positionAddress: 'pos-addr-1' }])]
        : [pnlPage([MOCK_PNL_DATA])]
      routeClassicPnl(...pnlPages)

      pipeline = createPositionPipeline({ cache })

      const result = await pipeline.loadPortfolio('wallet1')

      expect(result.positions).toHaveLength(paginated ? 2 : 1)
      expect(result.positionCount).toBe(paginated ? 2 : 1)
      expect(result.poolAddresses).toEqual(['pool1'])
      expect(result.hasPnLData).toBe(true)
      expect(result.summary).not.toBeNull()
      expect(result.summary!.totalPnlSol).toBeCloseTo(paginated ? 1 : 0.5)
      expect(result.outOfRangeCount).toBe(0) // activeId 50 is within range 40-60

      // API feePerTvl24h is a percentage (1.31 = 1.31%); the view model
      // stores the internal ratio (0.0131), so the UI renders 1.31% — not 131%.
      expect(result.positions[0].vm.feesTvl24h).toBeCloseTo(0.0131)
      if (paginated) expect(result.positions[1].vm.pnlSol).toBeCloseTo(0.5)

      const cachedResult = await pipeline.loadPortfolio('wallet1')
      expect(cachedResult.summary).toEqual(result.summary)
      expect(classicCalls()).toHaveLength(paginated ? 2 : 1)
      if (paginated) expect(String(classicCalls()[1][0])).toContain('page=2')
    })

    it.each([false, true])('does not cache partial PnL when a page fails (later page: %s)', async (laterPage) => {
      const mockPosition = {
        publicKey: { toString: () => 'pos-pubkey', toBase58: () => 'pos-pubkey' },
        tokenX: { mint: { address: { toBase58: () => MOCK_TOKEN_X.mint } } },
        tokenY: { mint: { address: { toBase58: () => MOCK_TOKEN_Y.mint } } },
        lbPair: { activeId: 50 },
        lbPairPositionsData: [
          {
            publicKey: { toBase58: () => 'pos-addr-0' },
            positionData: {
              totalXAmount: '1000000000',
              totalYAmount: '1000000',
              lowerBinId: 40,
              upperBinId: 60,
              positionBinData: [],
              feeX: { toString: () => '0' },
              feeY: { toString: () => '0' },
              totalClaimedFeeXAmount: { toString: () => '0' },
              totalClaimedFeeYAmount: { toString: () => '0' },
            },
          },
        ],
      }

      const positionsMap = new Map([['pool1', mockPosition as any]])
      const DLMM = await import('@meteora-ag/dlmm')
      vi.mocked(DLMM.default.getAllLbPairPositionsByUser).mockResolvedValue(positionsMap)

      const { fetchTokensFromRpc } = await import('../../tokens')
      vi.mocked(fetchTokensFromRpc).mockResolvedValue(
        new Map([
          [MOCK_TOKEN_X.mint, MOCK_TOKEN_X as any],
          [MOCK_TOKEN_Y.mint, MOCK_TOKEN_Y as any],
        ]),
      )

      // PnL fetch throws on the first load
      if (laterPage) routeClassicPnl(pnlPage([MOCK_PNL_DATA], true))

      pipeline = createPositionPipeline({ cache })

      const result = await pipeline.loadPortfolio('wallet1')

      // Positions still returned, but PnL is missing
      expect(result.positions.length).toBeGreaterThan(0)
      expect(result.hasPnLData).toBe(false)
      expect(result.summary).toBeNull()
      // Position view models have null PnL
      expect(result.positions[0].vm.pnlSol).toBeNull()

      routeClassicPnl(pnlPage([MOCK_PNL_DATA]))
      const retried = await pipeline.loadPortfolio('wallet1')
      expect(retried.hasPnLData).toBe(true)
      expect(retried.summary!.totalPnlSol).toBeCloseTo(0.5)
      expect(classicCalls()).toHaveLength(laterPage ? 3 : 2)
    })

    it('returns positions with null token info when token price fetch fails', async () => {
      const mockPosition = {
        publicKey: { toString: () => 'pos-pubkey', toBase58: () => 'pos-pubkey' },
        tokenX: { mint: { address: { toBase58: () => MOCK_TOKEN_X.mint } } },
        tokenY: { mint: { address: { toBase58: () => MOCK_TOKEN_Y.mint } } },
        lbPair: { activeId: 50 },
        lbPairPositionsData: [
          {
            publicKey: { toBase58: () => 'pos-addr-0' },
            positionData: {
              totalXAmount: '1000000000',
              totalYAmount: '1000000',
              lowerBinId: 40,
              upperBinId: 60,
              positionBinData: [],
              feeX: { toString: () => '0' },
              feeY: { toString: () => '0' },
              totalClaimedFeeXAmount: { toString: () => '0' },
              totalClaimedFeeYAmount: { toString: () => '0' },
            },
          },
        ],
      }

      const positionsMap = new Map([['pool1', mockPosition as any]])
      const DLMM = await import('@meteora-ag/dlmm')
      vi.mocked(DLMM.default.getAllLbPairPositionsByUser).mockResolvedValue(positionsMap)

      // Token fetch fails
      const { fetchTokensFromRpc } = await import('../../tokens')
      vi.mocked(fetchTokensFromRpc).mockRejectedValue(new Error('RPC error'))

      pipeline = createPositionPipeline({ cache })

      const result = await pipeline.loadPortfolio('wallet1')

      expect(result.positions.length).toBeGreaterThan(0)
      // Token info is null when fetch fails
      expect(result.positions[0].tokenXInfo).toBeNull()
      expect(result.positions[0].tokenYInfo).toBeNull()
      // Values are unavailable, not zero
      expect(result.positions[0].vm.totalValue).toBe('—')
    })

    it.each(['number', 'string'])('renders API uPnL without a Helius key (wire: %s)', async (wireType) => {
      const mockPosition = {
        publicKey: { toString: () => 'pos-pubkey', toBase58: () => 'pos-pubkey' },
        tokenX: { mint: { address: { toBase58: () => MOCK_TOKEN_X.mint } } },
        tokenY: { mint: { address: { toBase58: () => MOCK_TOKEN_Y.mint } } },
        lbPair: { activeId: 50 },
        lbPairPositionsData: [
          {
            publicKey: { toBase58: () => 'pos-addr-0' },
            positionData: {
              totalXAmount: '1000000000',
              totalYAmount: '1000000',
              lowerBinId: 40,
              upperBinId: 60,
              positionBinData: [],
              feeX: { toString: () => '0' },
              feeY: { toString: () => '0' },
              totalClaimedFeeXAmount: { toString: () => '0' },
              totalClaimedFeeYAmount: { toString: () => '0' },
            },
          },
        ],
      }

      const positionsMap = new Map([['pool1', mockPosition as any]])
      const DLMM = await import('@meteora-ag/dlmm')
      vi.mocked(DLMM.default.getAllLbPairPositionsByUser).mockResolvedValue(positionsMap)

      const { fetchTokensFromRpc } = await import('../../tokens')
      vi.mocked(fetchTokensFromRpc).mockResolvedValue(
        new Map([
          [MOCK_TOKEN_X.mint, MOCK_TOKEN_X as any],
          [MOCK_TOKEN_Y.mint, MOCK_TOKEN_Y as any],
        ]),
      )

      pipeline = createPositionPipeline({ cache })
      // Live position PnL responses can encode these SOL fields as decimal strings.
      const pnlSol = -0.12129474620252356
      const pnlSolPctChange = -0.8565415711963087
      routeClassicPnl(
        pnlPage([
          {
            ...MOCK_PNL_DATA,
            pnlSol: wireType === 'string' ? String(pnlSol) : pnlSol,
            pnlSolPctChange: wireType === 'string' ? String(pnlSolPctChange) : pnlSolPctChange,
          },
        ]),
      )

      const result = await pipeline.loadPortfolio('wallet1')

      const [position] = toPositionWidgetData(result)
      expect(position).toMatchObject({
        value: '$151.00',
        pnlSol,
      })
      const tree = buildWidgetTree(
        PositionLiquidityWidget({ position, index: 0, count: 1, width: 320, height: 340, updatedAt: null }),
      )
      expect(JSON.stringify(tree)).toContain('"-0.1213 SOL"')
      expect(result.positions[0].vm.pnlSolPctChange).toBe(pnlSolPctChange)
      expect(result.hasPnLData).toBe(true)
      expect(classicCalls()).toHaveLength(1)
    })
  })

  describe('position identity', () => {
    it('uses the position address as the id, distinct for two positions in one pool', async () => {
      const positionData = {
        totalXAmount: '1000000000',
        totalYAmount: '1000000',
        lowerBinId: 40,
        upperBinId: 60,
        positionBinData: [],
        feeX: { toString: () => '0' },
        feeY: { toString: () => '0' },
        totalClaimedFeeXAmount: { toString: () => '0' },
        totalClaimedFeeYAmount: { toString: () => '0' },
      }
      const mockPosition = {
        publicKey: { toString: () => 'pool-pubkey', toBase58: () => 'pool-pubkey' },
        tokenX: { mint: { address: { toBase58: () => MOCK_TOKEN_X.mint } } },
        tokenY: { mint: { address: { toBase58: () => MOCK_TOKEN_Y.mint } } },
        lbPair: { activeId: 50 },
        lbPairPositionsData: [
          { publicKey: { toBase58: () => 'pos-addr-0' }, positionData },
          { publicKey: { toBase58: () => 'pos-addr-1' }, positionData },
        ],
      }

      const positionsMap = new Map([['pool1', mockPosition as any]])
      const DLMM = await import('@meteora-ag/dlmm')
      vi.mocked(DLMM.default.getAllLbPairPositionsByUser).mockResolvedValue(positionsMap)

      const { fetchTokensFromRpc } = await import('../../tokens')
      vi.mocked(fetchTokensFromRpc).mockResolvedValue(
        new Map([
          [MOCK_TOKEN_X.mint, MOCK_TOKEN_X as any],
          [MOCK_TOKEN_Y.mint, MOCK_TOKEN_Y as any],
        ]),
      )

      pipeline = createPositionPipeline({ cache })

      const result = await pipeline.loadPortfolio('wallet1')

      expect(result.positions).toHaveLength(2)
      for (const position of result.positions) {
        expect(position.id).toBe(position.positionAddress)
        expect(position.protocol).toBe('dlmm')
      }
      expect(new Set(result.positions.map((p) => p.id)).size).toBe(2)
      expect(result.positions.map((p) => p.id)).toEqual(['pos-addr-0', 'pos-addr-1'])
    })
  })

  describe('invalidateWallet', () => {
    it('clears cached data for the given wallet', async () => {
      // Pre-populate cache with wallet-specific data
      cache.set('pnl:pool1:wallet1', 'some-pnl-data')
      cache.set('token_data:mint1', 'some-token-data')
      cache.set('pnl:pool1:wallet2', 'other-wallet-data')

      pipeline = createPositionPipeline({ cache })
      pipeline.invalidateWallet('wallet1')

      expect(cache.get('pnl:pool1:wallet1')).toBeNull()
      // Token data doesn't have wallet suffix, so it survives
      expect(cache.get('token_data:mint1')).toBe('some-token-data')
      // Other wallet's data survives
      expect(cache.get('pnl:pool1:wallet2')).toBe('other-wallet-data')
    })
  })

  describe('positions cache', () => {
    it('serves a second load within the TTL from cache and refetches after invalidateWallet', async () => {
      const DLMM = await import('@meteora-ag/dlmm')
      vi.mocked(DLMM.default.getAllLbPairPositionsByUser).mockResolvedValue(new Map())
      routePro([], {})
      pipeline = createPositionPipeline({ cache })

      await pipeline.loadPortfolio('wallet1')
      await pipeline.loadPortfolio('wallet1')
      expect(DLMM.default.getAllLbPairPositionsByUser).toHaveBeenCalledTimes(1)

      pipeline.invalidateWallet('wallet1')
      await pipeline.loadPortfolio('wallet1')
      expect(DLMM.default.getAllLbPairPositionsByUser).toHaveBeenCalledTimes(2)
    })
  })

  describe('loadPortfolio — two sources', () => {
    const wallet = 'wallet1'

    async function mockClassicPositions(): Promise<void> {
      const positionData = {
        totalXAmount: '1000000000',
        totalYAmount: '1000000',
        lowerBinId: 40,
        upperBinId: 60,
        positionBinData: [],
        feeX: { toString: () => '0' },
        feeY: { toString: () => '0' },
        totalClaimedFeeXAmount: { toString: () => '0' },
        totalClaimedFeeYAmount: { toString: () => '0' },
      }
      const mockPosition = {
        publicKey: { toString: () => 'pool-pubkey', toBase58: () => 'pool-pubkey' },
        tokenX: { mint: { address: { toBase58: () => MOCK_TOKEN_X.mint } } },
        tokenY: { mint: { address: { toBase58: () => MOCK_TOKEN_Y.mint } } },
        lbPair: { activeId: 50 },
        lbPairPositionsData: [{ publicKey: { toBase58: () => 'pos-addr-0' }, positionData }],
      }
      const DLMM = await import('@meteora-ag/dlmm')
      vi.mocked(DLMM.default.getAllLbPairPositionsByUser).mockResolvedValue(new Map([['pool1', mockPosition as any]]))
      const { fetchTokensFromRpc } = await import('../../tokens')
      vi.mocked(fetchTokensFromRpc).mockResolvedValue(
        new Map([
          [MOCK_TOKEN_X.mint, MOCK_TOKEN_X as any],
          [MOCK_TOKEN_Y.mint, MOCK_TOKEN_Y as any],
        ]),
      )
    }

    async function rejectClassicPositions(): Promise<void> {
      const DLMM = await import('@meteora-ag/dlmm')
      vi.mocked(DLMM.default.getAllLbPairPositionsByUser).mockRejectedValue(new Error('RPC down'))
    }

    async function resolveProTokens(): Promise<void> {
      const { fetchTokensFromRpc } = await import('../../tokens')
      vi.mocked(fetchTokensFromRpc).mockResolvedValue(
        new Map([
          [PRO_MINT_X, { ...MOCK_TOKEN_X, mint: PRO_MINT_X, symbol: 'PX' } as any],
          [PRO_MINT_Y, { ...MOCK_TOKEN_Y, mint: PRO_MINT_Y, symbol: 'PY' } as any],
        ]),
      )
    }

    it('keeps classic positions and names the Pro source when Pro rejects', async () => {
      await mockClassicPositions()
      routeClassicPnl(pnlPage([MOCK_PNL_DATA]))
      pipeline = createPositionPipeline({ cache })

      const result = await pipeline.loadPortfolio(wallet)

      expect(result.failedSources).toEqual(['dlmm-pro'])
      expect(result.positions.map((p) => p.id)).toEqual(['pos-addr-0'])
      expect(result.positions[0].protocol).toBe('dlmm')
      expect(result.hasPnLData).toBe(true)
      expect(result.summary!.totalPnlSol).toBeCloseTo(0.5)
    })

    it('keeps Pro positions with API values and names the classic source when classic rejects', async () => {
      await rejectClassicPositions()
      await resolveProTokens()
      routePro([PRO_POOL_WIRE], { [PRO_POOL_ADDRESS]: [proPositionWire()] })
      pipeline = createPositionPipeline({ cache })

      const result = await pipeline.loadPortfolio(wallet)

      expect(result.failedSources).toEqual(['dlmm'])
      expect(result.positions.map((p) => p.id)).toEqual(['pro-pos-1'])
      expect(result.positions[0].protocol).toBe('dlmm-pro')
      expect(result.positions[0].vm.totalValue).toBe('$1,234.50')
      expect(result.positions[0].vm.inRange).toBe(true)
      expect(result.positions[0].vm.unrealizedFeesDisplay).toContain('PX')
      expect(result.hasPnLData).toBe(true)
      expect(result.summary!.totalPnlSol).toBeCloseTo(0.2)
    })

    it('lists classic first and merges the summary when both sources resolve', async () => {
      await mockClassicPositions()
      routeClassicPnl(pnlPage([MOCK_PNL_DATA]))
      routePro([PRO_POOL_WIRE], {
        [PRO_POOL_ADDRESS]: [
          proPositionWire({
            out_of_range: true,
            current_ranges: [{ lower_tick_id: 0, upper_tick_id: 10, min_price: 1, max_price: 2, liquidity: 1000 }],
          }),
        ],
      })
      pipeline = createPositionPipeline({ cache })

      const result = await pipeline.loadPortfolio(wallet)

      expect(result.failedSources).toEqual([])
      expect(result.positions.map((p) => [p.id, p.protocol])).toEqual([
        ['pos-addr-0', 'dlmm'],
        ['pro-pos-1', 'dlmm-pro'],
      ])
      expect(result.positionCount).toBe(2)
      expect(result.summary!.totalPnlSol).toBeCloseTo(0.7)
      expect(result.outOfRangeCount).toBe(1)
      expect(result.poolAddresses).toEqual(['pool1', PRO_POOL_ADDRESS])
    })

    it('yields a Pro position with the API value when its mint has no token info', async () => {
      await rejectClassicPositions()
      const { fetchTokensFromRpc } = await import('../../tokens')
      vi.mocked(fetchTokensFromRpc).mockResolvedValue(new Map())
      routePro([PRO_POOL_WIRE], { [PRO_POOL_ADDRESS]: [proPositionWire()] })
      pipeline = createPositionPipeline({ cache })

      const result = await pipeline.loadPortfolio(wallet)

      const pro = result.positions[0]
      expect(pro.tokenXInfo).toBeNull()
      expect(pro.tokenYInfo).toBeNull()
      expect(pro.vm.totalValue).toBe('$1,234.50')
      expect(pro.vm.unrealizedFeesValue).toBe('$20.00')
      expect(pro.vm.claimedFeesValue).toBe('$3.00')
      expect(pro.vm.unrealizedFeesDisplay).toBe('-')
    })

    it('yields an unpriced classic position without rejecting the load', async () => {
      await mockClassicPositions()
      const { fetchTokensFromRpc } = await import('../../tokens')
      vi.mocked(fetchTokensFromRpc).mockRejectedValue(new Error('RPC token error'))
      routePro([], {})
      pipeline = createPositionPipeline({ cache })

      const result = await pipeline.loadPortfolio(wallet)

      expect(result.failedSources).toEqual([])
      expect(result.positions[0].vm.totalValue).toBe('—')
    })

    it('clears the Pro cache keys on invalidateWallet', async () => {
      await rejectClassicPositions()
      await resolveProTokens()
      routePro([PRO_POOL_WIRE], { [PRO_POOL_ADDRESS]: [proPositionWire()] })
      pipeline = createPositionPipeline({ cache })

      await pipeline.loadPortfolio(wallet)
      expect(cache.get(`pro_pools:${wallet}`)).not.toBeNull()
      expect(cache.get(`pro_positions:${PRO_POOL_ADDRESS}:${wallet}`)).not.toBeNull()
      const proCallsBefore = proCalls().length

      pipeline.invalidateWallet(wallet)
      expect(cache.get(`pro_pools:${wallet}`)).toBeNull()
      expect(cache.get(`pro_positions:${PRO_POOL_ADDRESS}:${wallet}`)).toBeNull()

      await pipeline.loadPortfolio(wallet)
      expect(proCalls().length).toBeGreaterThan(proCallsBefore)
    })
  })
})
