// Thin typed transport over the DLMM Pro data API:
//   https://dlmm-pro.datapi.meteora.ag
// Routes used here:
//   GET /wallets/{wallet}/positions/pools?status=open&page=N        (ProPool items)
//   GET /wallets/{wallet}/positions/pools/{pool}?status=open&page=N (ProPosition items)
// The wire is snake_case with native numbers (not strings) and a page
// envelope `{ total, pages, current_page, page_size, data }` — a page is the
// last one when `current_page === pages`; there is no `hasNext` field.
// Every parse emits the classic camelCase/string-money convention from
// dlmmApi.ts, so consumers read both protocols with parseFloat and Number
// through the one shared PositionPnLData type. Required wire numbers are
// validated at the boundary: a missing, NaN or non-finite value rejects,
// and a nullable wire field becomes null, never 0.

import type { PositionPnLData, TokenAmount, TokenPairWithTotal, TotalUsd, UnrealizedPnL } from './dlmmApi'
import { DlmmApiError, requestJson } from './dlmmApi'

export const DLMM_PRO_API_BASE = 'https://dlmm-pro.datapi.meteora.ag'

const MAX_PAGES = 10

// ─── Parsed types ─────────────────────────────────────────────────────

export interface ProTickRange {
  lowerTickId: number
  upperTickId: number
  minPrice: number
  maxPrice: number
  liquidity: number
}

export interface ProPosition {
  positionAddress: string
  nftMint: string
  poolAddress: string
  tokenX: string
  tokenY: string
  currentRanges: ProTickRange[]
  outOfRange: boolean
  /** Sum of currentRanges liquidity */
  liquidity: number
  /** unrealized_pnl.balances, priced in USD by the server */
  valueUsd: number
  /** unclaimed_fee_token_x.usd + unclaimed_fee_token_y.usd */
  unrealizedFeesUsd: number
  /** Same classic PnL type both protocols consume */
  pnl: PositionPnLData
}

export interface ProPool {
  poolAddress: string
  tokenX: string
  tokenY: string
  tickCurrentId: number
  poolPrice: number
  tickSpacing: number
  positionsOpen: number
}

// ─── Boundary guards ──────────────────────────────────────────────────

function requireObject(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new DlmmApiError(`DLMM Pro API: ${field} must be an object`)
  }
  return value as Record<string, unknown>
}

function requireArray(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new DlmmApiError(`DLMM Pro API: ${field} must be an array`)
  }
  return value
}

function requireNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new DlmmApiError(`DLMM Pro API: ${field} must be a finite number, got ${String(value)}`)
  }
  return value
}

function nullableNumber(value: unknown, field: string): number | null {
  if (value == null) return null
  return requireNumber(value, field)
}

function nullableStringNumber(value: unknown, field: string): string | null {
  const n = nullableNumber(value, field)
  return n == null ? null : String(n)
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new DlmmApiError(`DLMM Pro API: ${field} must be a non-empty string`)
  }
  return value
}

function requireBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new DlmmApiError(`DLMM Pro API: ${field} must be a boolean`)
  }
  return value
}

// ─── Normalisers: wire → classic string-money convention ─────────────

function parseTotalUsd(value: unknown, field: string): TotalUsd {
  const w = requireObject(value, field)
  return {
    usd: String(requireNumber(w.usd, `${field}.usd`)),
    sol: nullableStringNumber(w.sol, `${field}.sol`),
  }
}

function parseTokenAmount(value: unknown, field: string): TokenAmount {
  const w = requireObject(value, field)
  return {
    amount: String(requireNumber(w.amount, `${field}.amount`)),
    amountSol: nullableStringNumber(w.amount_sol, `${field}.amount_sol`),
    usd: String(requireNumber(w.usd, `${field}.usd`)),
  }
}

function parseTokenPair(value: unknown, field: string): TokenPairWithTotal {
  const w = requireObject(value, field)
  return {
    tokenX: parseTokenAmount(w.token_x, `${field}.token_x`),
    tokenY: parseTokenAmount(w.token_y, `${field}.token_y`),
    total: parseTotalUsd(w.total, `${field}.total`),
  }
}

function parseUnrealizedPnl(value: unknown, field: string): UnrealizedPnL {
  const w = requireObject(value, field)
  return {
    balances: requireNumber(w.balances, `${field}.balances`),
    balancesSol: nullableStringNumber(w.balances_sol, `${field}.balances_sol`),
    balanceTokenX: parseTokenAmount(w.balance_token_x, `${field}.balance_token_x`),
    balanceTokenY: parseTokenAmount(w.balance_token_y, `${field}.balance_token_y`),
    unclaimedFeeTokenX: parseTokenAmount(w.unclaimed_fee_token_x, `${field}.unclaimed_fee_token_x`),
    unclaimedFeeTokenY: parseTokenAmount(w.unclaimed_fee_token_y, `${field}.unclaimed_fee_token_y`),
    unclaimedRewardTokenX: parseTokenAmount(w.unclaimed_reward_token_x, `${field}.unclaimed_reward_token_x`),
    unclaimedRewardTokenY: parseTokenAmount(w.unclaimed_reward_token_y, `${field}.unclaimed_reward_token_y`),
  }
}

function parseRange(value: unknown, field: string): ProTickRange {
  const w = requireObject(value, field)
  return {
    lowerTickId: requireNumber(w.lower_tick_id, `${field}.lower_tick_id`),
    upperTickId: requireNumber(w.upper_tick_id, `${field}.upper_tick_id`),
    minPrice: requireNumber(w.min_price, `${field}.min_price`),
    maxPrice: requireNumber(w.max_price, `${field}.max_price`),
    liquidity: requireNumber(w.liquidity, `${field}.liquidity`),
  }
}

function parseProPosition(value: unknown): ProPosition {
  const w = requireObject(value, 'position')
  const outOfRange = requireBoolean(w.out_of_range, 'position.out_of_range')
  const ranges = requireArray(w.current_ranges, 'position.current_ranges').map((range, i) =>
    parseRange(range, `position.current_ranges[${i}]`),
  )
  if (ranges.length === 0) {
    throw new DlmmApiError('DLMM Pro API: position.current_ranges must not be empty')
  }
  const unrealizedPnl = parseUnrealizedPnl(w.unrealized_pnl, 'position.unrealized_pnl')

  const pnl: PositionPnLData = {
    positionAddress: requireString(w.position_address, 'position.position_address'),
    // Pro carries min/max price per range only; the position spans the union.
    minPrice: String(Math.min(...ranges.map((r) => r.minPrice))),
    maxPrice: String(Math.max(...ranges.map((r) => r.maxPrice))),
    feePerTvl24h: String(requireNumber(w.fee_per_tvl_24h, 'position.fee_per_tvl_24h')),
    isClosed: requireBoolean(w.is_closed, 'position.is_closed'),
    pnlUsd: String(requireNumber(w.pnl_usd, 'position.pnl_usd')),
    pnlPctChange: String(requireNumber(w.pnl_pct_change, 'position.pnl_pct_change')),
    pnlSol: String(requireNumber(w.pnl_sol, 'position.pnl_sol')),
    pnlSolPctChange: String(requireNumber(w.pnl_sol_pct_change, 'position.pnl_sol_pct_change')),
    allTimeDeposits: parseTokenPair(w.all_time_deposits, 'position.all_time_deposits'),
    allTimeWithdrawals: parseTokenPair(w.all_time_withdrawals, 'position.all_time_withdrawals'),
    allTimeFees: parseTokenPair(w.all_time_fees, 'position.all_time_fees'),
    unrealizedPnl,
    isOutOfRange: outOfRange,
    // The Pro wallet routes carry no active-bin/price or close-time pair.
    poolActiveBinId: null,
    poolActivePrice: null,
    createdAt: nullableNumber(w.created_at, 'position.created_at'),
    closedAt: nullableNumber(w.closed_at, 'position.closed_at'),
  }

  return {
    positionAddress: pnl.positionAddress,
    nftMint: requireString(w.nft_mint, 'position.nft_mint'),
    poolAddress: requireString(w.pool_address, 'position.pool_address'),
    tokenX: requireString(w.token_x, 'position.token_x'),
    tokenY: requireString(w.token_y, 'position.token_y'),
    currentRanges: ranges,
    outOfRange,
    liquidity: ranges.reduce((sum, range) => sum + range.liquidity, 0),
    valueUsd: unrealizedPnl.balances,
    unrealizedFeesUsd:
      parseFloat(unrealizedPnl.unclaimedFeeTokenX.usd) + parseFloat(unrealizedPnl.unclaimedFeeTokenY.usd),
    pnl,
  }
}

function parseProPool(value: unknown): ProPool {
  const w = requireObject(value, 'pool')
  const pool = requireObject(w.pool, 'pool.pool')
  return {
    poolAddress: requireString(w.pool_address, 'pool.pool_address'),
    tokenX: requireString(w.token_x, 'pool.token_x'),
    tokenY: requireString(w.token_y, 'pool.token_y'),
    tickCurrentId: requireNumber(pool.tick_current_id, 'pool.pool.tick_current_id'),
    poolPrice: requireNumber(pool.pool_price, 'pool.pool.pool_price'),
    tickSpacing: requireNumber(pool.tick_spacing, 'pool.pool.tick_spacing'),
    positionsOpen: requireNumber(w.positions_open, 'pool.positions_open'),
  }
}

// ─── Page parsing ─────────────────────────────────────────────────────

function requirePage(value: unknown): { currentPage: number; pages: number } {
  const w = requireObject(value, 'page')
  return {
    currentPage: requireNumber(w.current_page, 'page.current_page'),
    pages: requireNumber(w.pages, 'page.pages'),
  }
}

/** Parse one `/positions/pools/{pool}` page body into typed positions. */
export function parseProPositions(body: unknown): ProPosition[] {
  return requireArray(requireObject(body, 'positions page').data, 'positions page.data').map(parseProPosition)
}

/** Parse one `/positions/pools` page body into typed pools. */
export function parseProPools(body: unknown): ProPool[] {
  return requireArray(requireObject(body, 'pools page').data, 'pools page.data').map(parseProPool)
}

/** A result is complete only when `current_page` reaches `pages`. */
async function fetchProPages<T>(urlForPage: (page: number) => string, parsePage: (body: unknown) => T[]): Promise<T[]> {
  const items: T[] = []
  for (let page = 1; page <= MAX_PAGES; page++) {
    const body = await requestJson<unknown>(urlForPage(page))
    const { currentPage, pages } = requirePage(body)
    items.push(...parsePage(body))
    if (currentPage >= pages) return items
  }
  throw new DlmmApiError(`DLMM Pro API pagination exceeded ${MAX_PAGES} pages; result is incomplete`)
}

function proPoolsUrl(wallet: string, page: number): string {
  const url = new URL(`${DLMM_PRO_API_BASE}/wallets/${wallet}/positions/pools`)
  url.searchParams.set('status', 'open')
  url.searchParams.set('page', String(page))
  return url.toString()
}

function proPositionsUrl(wallet: string, poolAddress: string, page: number): string {
  const url = new URL(`${DLMM_PRO_API_BASE}/wallets/${wallet}/positions/pools/${poolAddress}`)
  url.searchParams.set('status', 'open')
  url.searchParams.set('page', String(page))
  return url.toString()
}

/** All open Pro pools holding the wallet's positions, across every page. */
export async function fetchOpenProPools(wallet: string): Promise<ProPool[]> {
  return fetchProPages((page) => proPoolsUrl(wallet, page), parseProPools)
}

/** All open Pro positions in one pool, across every page. */
export async function fetchOpenProPositions(wallet: string, poolAddress: string): Promise<ProPosition[]> {
  return fetchProPages((page) => proPositionsUrl(wallet, poolAddress, page), parseProPositions)
}
