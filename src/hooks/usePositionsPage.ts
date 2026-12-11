import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { env } from '../config/env'
import { Observe } from '../observe'
import { createMockPortfolioResult, MOCK_SOL_USD_PRICE } from '../services/mockPortfolio'
import { createPositionPipeline, type PortfolioResult, type Protocol } from '../services/positionPipeline'
import { getCurrentSolUsdPrice } from '../services/solPrice'

export type { ResolvedPosition, PortfolioSummaryData, Protocol } from '../services/positionPipeline'

export interface PositionsPageResult {
  /** Fully resolved position view models (token data + PnL baked in) */
  positions: PortfolioResult['positions']
  /** Aggregated portfolio summary */
  summary: PortfolioResult['summary']
  /** Whether PnL data has been fetched and is available */
  hasPnLData: boolean
  /** Count of out-of-range positions */
  outOfRangeCount: number
  /** Pool addresses for PnL-aware components */
  poolAddresses: string[]
  /** Total position count */
  positionCount: number
  /** Protocols whose load rejected; the loaded positions are still shown */
  failedSources: Protocol[]
  /** True during initial skeleton load */
  loading: boolean
  /** True when token prices have been resolved (prevents LegendList blank frame) */
  tokenDataReady: boolean
  /** Live SOL→USD price for the SOL/USD display toggle; null while loading or on failure */
  solUsdPrice: number | null
  /** Epoch ms of the last successful portfolio load (initial, pull, or silent auto-refresh) */
  lastUpdatedAt: number | null
  /** True when the last portfolio load failed and no data is on screen */
  loadError: boolean
  /** Refresh handler (pull / button); `silent: true` skips skeleton and spinner (auto-refresh) */
  refresh: (options?: { silent?: boolean }) => void
  /** Wallet ready status */
  walletReady: boolean
  /** Wallet address */
  walletAddress?: string
}

/** Foreground auto-refresh cadence — keeps bin/shape state current without pulls */
const AUTO_REFRESH_INTERVAL_MS = 60_000

/** Dev-mock data is static for the session — stamp it once at module load (render stays pure) */
const MOCK_LOADED_AT = Date.now()

export function usePositionsPage(walletAddress: string | undefined, walletReady: boolean): PositionsPageResult {
  const pipeline = useMemo(() => createPositionPipeline(), [])
  const mockPortfolio = useMemo(() => createMockPortfolioResult(), [])

  const [result, setResult] = useState<PortfolioResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [tokenDataReady, setTokenDataReady] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null)
  const [solUsdPrice, setSolUsdPrice] = useState<number | null>(env.devMock ? MOCK_SOL_USD_PRICE : null)
  const lastRefreshRef = useRef(0)

  const applyPortfolioResult = useCallback((res: PortfolioResult) => {
    setResult(res)
    setLoading(false)
    setLoadError(false)
    setLastUpdatedAt(Date.now())
    // Positions arrive with token info resolved (or deliberately unavailable) —
    // nothing prices later, so the skeleton lifts on settle even when every
    // token info is null.
    setTokenDataReady(true)
  }, [])

  const handleLoadFailure = useCallback((error: unknown) => {
    console.error('Portfolio load failed:', error)
    Observe.logEvent('positions.load_failed', { severity: 'error' })
    setLoadError(true)
    setLoading(false)
    lastRefreshRef.current = 0
  }, [])

  const prevWalletRef = useRef<string | null>(null)

  useEffect(() => {
    if (env.devMock) return
    const currentAddress = walletAddress ?? null
    const prevAddress = prevWalletRef.current

    if (prevAddress !== null && prevAddress !== currentAddress) {
      pipeline.invalidateWallet(prevAddress)
    }

    if (currentAddress !== null && currentAddress !== prevAddress) {
      setTokenDataReady(false)
      setLoading(true)
      setResult(null)
      setLastUpdatedAt(null)

      pipeline.loadPortfolio(currentAddress).then(applyPortfolioResult).catch(handleLoadFailure)
      getCurrentSolUsdPrice()
        .then(setSolUsdPrice)
        .catch(() => setSolUsdPrice(null))
    } else if (currentAddress === null && prevAddress !== null) {
      setResult(null)
      setLoading(false)
      setLoadError(false)
      setSolUsdPrice(null)
      setLastUpdatedAt(null)
    }

    prevWalletRef.current = currentAddress
  }, [walletAddress, pipeline, applyPortfolioResult, handleLoadFailure])

  useEffect(() => {
    if (env.devMock) return
    if (walletReady && !walletAddress) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLoading(false)
      setLoadError(false)
      setTokenDataReady(true)
    }
  }, [walletReady, walletAddress])

  const refresh = useCallback(
    (options?: { silent?: boolean }) => {
      if (env.devMock) return
      if (!walletAddress) return
      const now = Date.now()
      if (now - lastRefreshRef.current < 30_000) return
      lastRefreshRef.current = now

      const source = options?.silent ? 'auto' : 'pull'
      pipeline.invalidateWallet(walletAddress)
      if (!options?.silent) setLoading(true)
      const startedAt = Date.now()
      pipeline
        .loadPortfolio(walletAddress)
        .then((res) => {
          applyPortfolioResult(res)
          Observe.logEvent('positions.refreshed', {
            attributes: { durationMs: Date.now() - startedAt, positionCount: res.positionCount, source },
          })
        })
        .catch(handleLoadFailure)
      getCurrentSolUsdPrice()
        .then(setSolUsdPrice)
        .catch(() => setSolUsdPrice(null))
    },
    [walletAddress, pipeline, applyPortfolioResult, handleLoadFailure],
  )

  useEffect(() => {
    if (env.devMock || !walletAddress) return
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') refresh({ silent: true })
    }, AUTO_REFRESH_INTERVAL_MS)
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh({ silent: true })
    })
    return () => {
      clearInterval(interval)
      subscription.remove()
    }
  }, [walletAddress, refresh])

  if (env.devMock) {
    if (!walletAddress) {
      return {
        positions: [],
        summary: null,
        hasPnLData: false,
        outOfRangeCount: 0,
        poolAddresses: [],
        positionCount: 0,
        failedSources: [],
        loading: false,
        tokenDataReady: true,
        loadError: false,
        solUsdPrice,
        lastUpdatedAt: null,
        refresh,
        walletReady: true,
        walletAddress,
      }
    }
    return {
      positions: mockPortfolio.positions,
      summary: mockPortfolio.summary,
      hasPnLData: mockPortfolio.hasPnLData,
      outOfRangeCount: mockPortfolio.outOfRangeCount,
      poolAddresses: mockPortfolio.poolAddresses,
      positionCount: mockPortfolio.positionCount,
      failedSources: mockPortfolio.failedSources,
      loading: false,
      tokenDataReady: true,
      loadError: false,
      solUsdPrice,
      lastUpdatedAt: MOCK_LOADED_AT,
      refresh,
      walletReady: true,
      walletAddress,
    }
  }

  return {
    positions: result?.positions ?? [],
    summary: result?.summary ?? null,
    hasPnLData: result?.hasPnLData ?? false,
    outOfRangeCount: result?.outOfRangeCount ?? 0,
    poolAddresses: result?.poolAddresses ?? [],
    positionCount: result?.positionCount ?? 0,
    failedSources: result?.failedSources ?? [],
    loading,
    loadError,
    tokenDataReady,
    solUsdPrice,
    lastUpdatedAt,
    refresh,
    walletReady,
    walletAddress,
  }
}
