import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'

import { DlmmApiError } from '../../services/dlmmApi'
import {
  DLMM_PRO_API_BASE,
  fetchOpenProPools,
  fetchOpenProPositions,
  parseProPools,
  parseProPositions,
} from '../../services/dlmmProApi'

// ─── Fixtures: live responses from dlmm-pro.datapi.meteora.ag ────────

interface PageFixture {
  total: number
  pages: number
  current_page: number
  page_size: number
  data: Record<string, unknown>[]
}

function loadFixture(name: string): PageFixture {
  return JSON.parse(readFileSync(resolve(__dirname, `../fixtures/dlmm-pro/${name}`), 'utf-8')) as PageFixture
}

const positionsFixture = loadFixture('positions.json')
const poolsFixture = loadFixture('pools.json')

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

// ─── fetch stub ──────────────────────────────────────────────────────

const fetchMock = vi.fn()

function jsonResponse(body: unknown, ok = true, status = 200) {
  return { ok, status, json: () => Promise.resolve(body) }
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

// ─── Minimal raw wire objects for fetch/malformed cases ──────────────

function tokenAmountWire() {
  return { amount: 1, amount_sol: 0.1, usd: 2 }
}

function tokenPairWire() {
  return { token_x: tokenAmountWire(), token_y: tokenAmountWire(), total: { usd: 4, sol: 0.2 } }
}

function unrealizedWire() {
  return {
    balances: 10,
    balances_sol: 5,
    balance_token_x: tokenAmountWire(),
    balance_token_y: tokenAmountWire(),
    unclaimed_fee_token_x: tokenAmountWire(),
    unclaimed_fee_token_y: tokenAmountWire(),
    unclaimed_reward_token_x: tokenAmountWire(),
    unclaimed_reward_token_y: tokenAmountWire(),
  }
}

function positionWire(overrides: Record<string, unknown> = {}) {
  return {
    position_address: 'POS',
    pool_address: 'POOL',
    nft_mint: 'NFT',
    owner: 'WALLET',
    token_x: 'TOKEN_X',
    token_y: 'TOKEN_Y',
    is_closed: false,
    created_at: 1795277865,
    closed_at: null,
    current_ranges: [
      {
        lower_tick_id: -100,
        upper_tick_id: 100,
        min_price: 0.9,
        max_price: 1.1,
        liquidity: 5,
        unlocked_liquidity: null,
        permanent_locked_liquidity: null,
        vesting_liquidity: null,
        released_vesting_liquidity: null,
      },
    ],
    out_of_range: false,
    pnl_usd: 1,
    pnl_sol: 0.5,
    pnl_pct_change: 1,
    pnl_sol_pct_change: 2,
    fee_per_tvl_24h: 0.5,
    all_time_deposits: tokenPairWire(),
    all_time_withdrawals: tokenPairWire(),
    all_time_fees: tokenPairWire(),
    unrealized_pnl: unrealizedWire(),
    ...overrides,
  }
}

function poolWire(poolAddress: string) {
  return {
    pool_address: poolAddress,
    token_x: 'TOKEN_X',
    token_y: 'TOKEN_Y',
    positions_open: 1,
    pool: { tick_current_id: 100, pool_price: 1.5, tick_spacing: 1 },
  }
}

function page(data: unknown[], currentPage = 1, pages = 1) {
  return { total: data.length, pages, current_page: currentPage, page_size: 20, data }
}

// ─── parseProPositions ───────────────────────────────────────────────

describe('parseProPositions', () => {
  it('parses the live positions page into typed values', () => {
    const positions = parseProPositions(positionsFixture)

    expect(positions).toHaveLength(1)
    const position = positions[0]
    expect(position.positionAddress).toBe('tx3rTQTAqJz3TSyxeFfEeqJBFdG1BniSPsZMtk1GtVD')
    expect(position.poolAddress).toBe('AdmoAEv4VKu2nUwYt8Ps59SoPnF53yFxQgZD6sFwMZF5')
    expect(position.currentRanges).toHaveLength(1)
    expect(position.currentRanges[0].lowerTickId).toBe(-29024)
    expect(position.currentRanges[0].upperTickId).toBe(-24080)
    expect(position.outOfRange).toBe(false)
    expect(position.liquidity).toBe(1623951058040)

    const wireUnrealized = positionsFixture.data[0].unrealized_pnl as { balances: number }
    expect(position.valueUsd).toBe(wireUnrealized.balances)
    expect(position.unrealizedFeesUsd).toBeCloseTo(3218.224679930404, 10)
  })

  it('emits the classic string-money PnL convention for the shared type', () => {
    const position = parseProPositions(positionsFixture)[0]

    expect(Number.isFinite(Number(position.pnl.pnlSol))).toBe(true)
    expect(position.pnl.pnlSol).toBe('147.4287414051821')
    expect(position.pnl.pnlSolPctChange).toBe('10.353581256576586')
    expect(position.pnl.pnlUsd).toBe('-9972.523008271528')
    expect(position.pnl.feePerTvl24h).toBe('0.16200426519380232') // percent, like classic
    expect(position.pnl.minPrice).toBe('54.89928854412979')
    expect(position.pnl.maxPrice).toBe('90.00594025235068')
    expect(position.pnl.isOutOfRange).toBe(false)
    expect(position.pnl.unrealizedPnl?.balancesSol).toBe('1515.2130240519257')
    expect(position.pnl.unrealizedPnl?.balances).toBe(86835.90373558544)
    expect(position.pnl.allTimeDeposits.total.usd).toBe('100026.65142378736')
    expect(position.pnl.lowerBinId).toBeUndefined() // Pro has ticks, not bins
    expect(position.pnl.upperBinId).toBeUndefined()
    expect(position.pnl.closedAt).toBeNull() // nullable wire field stays null
  })

  it('rejects a body that lacks a required number', () => {
    const body = clone(positionsFixture)
    const wire = body.data[0] as { pnl_usd?: unknown }
    delete wire.pnl_usd

    expect(() => parseProPositions(body)).toThrow(DlmmApiError)
  })

  it('rejects NaN and non-finite numbers at the boundary', () => {
    const nanBody = clone(positionsFixture)
    nanBody.data[0].fee_per_tvl_24h = NaN
    expect(() => parseProPositions(nanBody)).toThrow(DlmmApiError)

    const infiniteBody = clone(positionsFixture)
    infiniteBody.data[0].pnl_sol = Infinity
    expect(() => parseProPositions(infiniteBody)).toThrow(DlmmApiError)
  })

  it('maps a nullable wire number to null, never 0', () => {
    const body = clone(positionsFixture)
    const unrealized = body.data[0].unrealized_pnl as Record<string, unknown>
    unrealized.balances_sol = null

    const parsed = parseProPositions(body)

    expect(parsed[0].pnl.unrealizedPnl?.balancesSol).toBeNull()
  })
})

// ─── parseProPools ───────────────────────────────────────────────────

describe('parseProPools', () => {
  it('parses all four pools from the live page', () => {
    const pools = parseProPools(poolsFixture)

    expect(pools).toHaveLength(4)
    expect(pools[0].poolAddress).toBe('2ZpMe2JCc9hsNDJgV2oGUyVhCuociD3TNEdBcjF8KMbz')
    expect(pools[0].tokenX).toBe('AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P')
    expect(pools[0].tokenY).toBe('Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB')
    expect(pools[0].tickCurrentId).toBe(82168)
    expect(pools[0].poolPrice).toBe(3701.1402759717375)
    expect(pools[0].tickSpacing).toBe(2)
    expect(pools[0].positionsOpen).toBe(1)
  })

  it('rejects an envelope whose data is missing', () => {
    const body = clone(poolsFixture) as { data?: unknown[] }
    delete body.data

    expect(() => parseProPools(body)).toThrow(DlmmApiError)
  })
})

// ─── fetchOpenProPools ───────────────────────────────────────────────

describe('fetchOpenProPools', () => {
  it('builds the documented URL with status=open', async () => {
    fetchMock.mockResolvedValue(jsonResponse(page([])))
    await fetchOpenProPools('WALLET')

    expect(fetchMock.mock.calls[0][0]).toBe(`${DLMM_PRO_API_BASE}/wallets/WALLET/positions/pools?status=open&page=1`)
  })

  it('walks two pages into one list', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(page([poolWire('A'), poolWire('B')], 1, 2)))
      .mockResolvedValueOnce(jsonResponse(page([poolWire('C')], 2, 2)))

    const pools = await fetchOpenProPools('WALLET')

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1][0]).toContain('page=2')
    expect(pools.map((p) => p.poolAddress)).toEqual(['A', 'B', 'C'])
  })

  it('throws DlmmApiError with status on non-OK responses', async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, false, 503))
    const err = await fetchOpenProPools('WALLET').catch((e) => e)

    expect(err).toBeInstanceOf(DlmmApiError)
    expect(err.status).toBe(503)
  })
})

// ─── fetchOpenProPositions ───────────────────────────────────────────

describe('fetchOpenProPositions', () => {
  it('builds the documented per-pool URL with status=open', async () => {
    fetchMock.mockResolvedValue(jsonResponse(page([])))
    await fetchOpenProPositions('WALLET', 'POOL')

    expect(fetchMock.mock.calls[0][0]).toBe(
      `${DLMM_PRO_API_BASE}/wallets/WALLET/positions/pools/POOL?status=open&page=1`,
    )
  })

  it('walks two pages into one list', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(page([positionWire(), positionWire({ position_address: 'POS2' })], 1, 2)))
      .mockResolvedValueOnce(jsonResponse(page([positionWire({ position_address: 'POS3' })], 2, 2)))

    const positions = await fetchOpenProPositions('WALLET', 'POOL')

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(positions.map((p) => p.positionAddress)).toEqual(['POS', 'POS2', 'POS3'])
  })

  it('rejects when the page envelope lacks current_page', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ pages: 1, data: [] }))

    await expect(fetchOpenProPositions('WALLET', 'POOL')).rejects.toThrow(DlmmApiError)
  })
})
