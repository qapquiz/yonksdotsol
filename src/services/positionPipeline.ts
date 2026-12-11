import DLMM from '@meteora-ag/dlmm'
import type { PositionInfo } from '@meteora-ag/dlmm'
import { PublicKey } from '@solana/web3.js'
import type { Connection } from '@solana/web3.js'

import { CACHE_TTL } from '../config/cache'
import { getSharedConnection } from '../config/connection'
import type { TokenInfo } from '../tokens'
import { CacheManager } from '../utils/cache/CacheManager'
import { computePositionViewData, type PositionViewModel } from '../utils/positions/computePositionViewData'
import { computePoolPnLSummary, findPositionPnL, type PoolPnLSummary } from '../utils/positions/pnlAggregation'
import { createDataServices, type DataServices } from './data'
import { fetchAllPositionPnL, type PositionPnLData } from './dlmmApi'
import { fetchOpenProPools, fetchOpenProPositions } from './dlmmProApi'

export type { PositionViewModel } from '../utils/positions/computePositionViewData'
export type { PoolPnLSummary } from '../utils/positions/pnlAggregation'

export type Protocol = 'dlmm' | 'dlmm-pro'

export interface ResolvedPosition {
  id: string
  protocol: Protocol
  positionAddress: string
  poolAddress: string
  tokenXMint: string
  tokenYMint: string
  tokenXInfo: TokenInfo | null
  tokenYInfo: TokenInfo | null
  vm: PositionViewModel
}

export interface PortfolioSummaryData extends PoolPnLSummary {
  positionCount: number
}

export interface PortfolioResult {
  /** Fully resolved position view models (token data + PnL baked in) */
  positions: ResolvedPosition[]
  /** Aggregated portfolio summary (null if no PnL data available) */
  summary: PortfolioSummaryData | null
  /** Whether PnL data has been fetched and is available */
  hasPnLData: boolean
  /** Count of out-of-range positions */
  outOfRangeCount: number
  /** Pool addresses for PnL-aware components */
  poolAddresses: string[]
  /** Total position count */
  positionCount: number
  /** Protocols whose load rejected; the others' positions are still present */
  failedSources: Protocol[]
}

export interface PipelineDeps {
  /** CacheManager instance — defaults to singleton; inject createFresh() for tests */
  cache?: CacheManager
  /** Solana Connection — defaults to getSharedConnection() */
  connection?: Connection
  /** DataServices factory override — defaults to createDataServices(cache) */
  dataServices?: DataServices
}

function pnlCacheKey(poolAddress: string, walletAddress: string): string {
  return `pnl:${poolAddress}:${walletAddress}`
}

/** One protocol's contribution to a portfolio load */
interface SourceResult {
  positions: ResolvedPosition[]
  poolAddresses: string[]
  pnlEntries: PositionPnLData[]
}

const EMPTY_SOURCE: SourceResult = { positions: [], poolAddresses: [], pnlEntries: [] }

export class PositionPipeline {
  private readonly cache: CacheManager
  /** Resolved lazily — constructing the pipeline must not require an RPC URL (web mock mode) */
  private readonly injectedConnection: Connection | undefined
  private readonly dataServices: DataServices

  constructor(deps?: PipelineDeps) {
    this.cache = deps?.cache ?? CacheManager.getInstance()
    this.injectedConnection = deps?.connection
    this.dataServices = deps?.dataServices ?? createDataServices(this.cache)
  }

  private get connection(): Connection {
    return this.injectedConnection ?? getSharedConnection()
  }

  /**
   * Load all position data for a wallet across both protocols.
   *
   * Classic (RPC) and DLMM Pro (Pro API) load in parallel. A rejected source
   * yields no positions and is named in failedSources; the other source still
   * resolves. The load rejects outright only when nothing loaded at all.
   */
  async loadPortfolio(walletAddress: string): Promise<PortfolioResult> {
    const [classicSettled, proSettled] = await Promise.allSettled([
      this.loadClassic(walletAddress),
      this.loadPro(walletAddress),
    ])

    const failedSources: Protocol[] = []
    if (classicSettled.status === 'rejected') failedSources.push('dlmm')
    if (proSettled.status === 'rejected') failedSources.push('dlmm-pro')

    const classic = classicSettled.status === 'fulfilled' ? classicSettled.value : EMPTY_SOURCE
    const pro = proSettled.status === 'fulfilled' ? proSettled.value : EMPTY_SOURCE
    const positions = [...classic.positions, ...pro.positions]

    // A fully empty load is a failure whenever any source failed: the wallet
    // may hold positions behind that source, and an empty list would hide them.
    if (failedSources.length > 0 && positions.length === 0) {
      throw new Error(`Portfolio load failed: ${failedSources.join(', ')}`)
    }

    const { summary, hasPnLData } = this.computeSummary([...classic.pnlEntries, ...pro.pnlEntries], positions.length)
    const outOfRangeCount = positions.filter((p) => !p.vm.inRange).length

    return {
      positions,
      summary,
      hasPnLData,
      outOfRangeCount,
      positionCount: positions.length,
      poolAddresses: [...classic.poolAddresses, ...pro.poolAddresses],
      failedSources,
    }
  }

  /**
   * Invalidate all cached data for a wallet.
   * Clears PnL entries from CacheManager matching the wallet suffix.
   */
  invalidateWallet(walletAddress: string): void {
    this.cache.invalidatePattern(`:${walletAddress}`)
  }

  // ─── Private helpers ───────────────────────────────────────────────

  private async loadClassic(walletAddress: string): Promise<SourceResult> {
    const positionsMap = await this.cache.getOrFetch(
      `positions:${walletAddress}`,
      () => DLMM.getAllLbPairPositionsByUser(this.connection, new PublicKey(walletAddress)),
      CACHE_TTL.POSITIONS,
    )
    const positionsEntries = Array.from(positionsMap.entries())
    const positionsArray = positionsEntries.map(([, pos]) => pos)
    const poolAddresses = positionsEntries.map(([addr]) => addr)

    if (positionsArray.length === 0) {
      return { positions: [], poolAddresses, pnlEntries: [] }
    }

    const mintSet = new Set<string>()
    for (const position of positionsArray) {
      mintSet.add(position.tokenX.mint.address.toBase58())
      mintSet.add(position.tokenY.mint.address.toBase58())
    }
    const uniqueMints = Array.from(mintSet)

    const [tokenData, pnlResults] = await Promise.all([
      this.dataServices.tokens.getPrices(uniqueMints),
      this.fetchAllPnL(poolAddresses, walletAddress),
    ])

    const resolvedPositions = this.resolvePositions(positionsEntries, tokenData, pnlResults)

    return {
      positions: resolvedPositions,
      poolAddresses,
      pnlEntries: poolAddresses.flatMap((pool) => pnlResults[pool] ?? []),
    }
  }

  /**
   * DLMM Pro positions: pool list, then each pool's positions, then token
   * infos. Value and fees come from the API, so a mint the RPC cannot price
   * still shows the right value.
   */
  private async loadPro(walletAddress: string): Promise<SourceResult> {
    const pools = await this.cache.getOrFetch(
      `pro_pools:${walletAddress}`,
      () => fetchOpenProPools(walletAddress),
      CACHE_TTL.POSITIONS,
    )
    const poolAddresses = pools.map((pool) => pool.poolAddress)
    if (poolAddresses.length === 0) {
      return { positions: [], poolAddresses, pnlEntries: [] }
    }

    const positionLists = await Promise.all(
      pools.map((pool) =>
        this.cache.getOrFetch(
          `pro_positions:${pool.poolAddress}:${walletAddress}`,
          () => fetchOpenProPositions(walletAddress, pool.poolAddress),
          CACHE_TTL.POSITIONS,
        ),
      ),
    )
    const proPositions = positionLists.flat()

    const mintSet = new Set<string>()
    for (const position of proPositions) {
      mintSet.add(position.tokenX)
      mintSet.add(position.tokenY)
    }
    const tokenData = await this.dataServices.tokens.getPrices(Array.from(mintSet))

    const resolvedPositions: ResolvedPosition[] = []
    const pnlEntries: PositionPnLData[] = []
    for (let poolIdx = 0; poolIdx < pools.length; poolIdx++) {
      const pool = pools[poolIdx]
      for (const position of positionLists[poolIdx]) {
        const tokenXInfo = tokenData.get(position.tokenX) ?? null
        const tokenYInfo = tokenData.get(position.tokenY) ?? null

        const vm = computePositionViewData({
          protocol: 'dlmm-pro',
          positionAddress: position.positionAddress,
          poolAddress: pool.poolAddress,
          tokenXInfo,
          tokenYInfo,
          ranges: position.currentRanges,
          tickCurrentId: pool.tickCurrentId,
          poolPrice: pool.poolPrice,
          pnlData: position.pnl,
        })

        resolvedPositions.push({
          id: position.positionAddress,
          protocol: 'dlmm-pro',
          positionAddress: position.positionAddress,
          poolAddress: pool.poolAddress,
          tokenXMint: position.tokenX,
          tokenYMint: position.tokenY,
          tokenXInfo,
          tokenYInfo,
          vm,
        })
        pnlEntries.push(position.pnl)
      }
    }

    return { positions: resolvedPositions, poolAddresses, pnlEntries }
  }

  private async fetchAllPnL(
    poolAddresses: string[],
    walletAddress: string,
  ): Promise<Record<string, PositionPnLData[]>> {
    const results: Record<string, PositionPnLData[]> = {}

    await Promise.allSettled(
      poolAddresses.map(async (poolAddress) => {
        try {
          const positions = await this.cache.getOrFetch(
            pnlCacheKey(poolAddress, walletAddress),
            () => fetchAllPositionPnL({ poolAddress, user: walletAddress, status: 'open' }),
            CACHE_TTL.UPNL_PER_POSITION,
          )
          results[poolAddress] = positions
        } catch {}
      }),
    )

    return results
  }

  private resolvePositions(
    positionsEntries: [string, PositionInfo][],
    tokenData: Map<string, TokenInfo>,
    pnlResults: Record<string, PositionPnLData[]>,
  ): ResolvedPosition[] {
    const result: ResolvedPosition[] = []

    for (const [pairAddress, position] of positionsEntries) {
      for (let idx = 0; idx < position.lbPairPositionsData.length; idx++) {
        const lbPosition = position.lbPairPositionsData[idx]
        const positionData = lbPosition?.positionData
        const positionAddress = lbPosition?.publicKey.toBase58() || position.publicKey.toBase58()
        const activeId = Number(position.lbPair.activeId)

        const tokenXMint = position.tokenX.mint.address.toBase58()
        const tokenYMint = position.tokenY.mint.address.toBase58()
        const tokenXInfo = tokenData.get(tokenXMint) ?? null
        const tokenYInfo = tokenData.get(tokenYMint) ?? null

        const poolPositions = pnlResults[pairAddress]
        const pnlData = poolPositions ? findPositionPnL(poolPositions, positionAddress) : null

        const vm = computePositionViewData({
          protocol: 'dlmm',
          positionData,
          activeId,
          positionAddress,
          poolAddress: pairAddress,
          tokenXInfo,
          tokenYInfo,
          pnlData,
        })

        result.push({
          id: positionAddress,
          protocol: 'dlmm',
          positionAddress,
          poolAddress: pairAddress,
          tokenXMint,
          tokenYMint,
          tokenXInfo,
          tokenYInfo,
          vm,
        })
      }
    }

    return result
  }

  private computeSummary(
    pnlEntries: PositionPnLData[],
    positionCount: number,
  ): { summary: PortfolioSummaryData | null; hasPnLData: boolean } {
    if (pnlEntries.length === 0) {
      return { summary: null, hasPnLData: false }
    }

    const aggregated = computePoolPnLSummary(pnlEntries)
    return {
      summary: {
        ...aggregated,
        positionCount,
      },
      hasPnLData: true,
    }
  }
}

/** Create a PositionPipeline. Pass deps to inject test doubles. */
export function createPositionPipeline(deps?: PipelineDeps): PositionPipeline {
  return new PositionPipeline(deps)
}
