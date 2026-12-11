import { LegendList } from '@legendapp/list/react-native'
import { useCallback, useMemo } from 'react'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import EmptyState from './EmptyState'
import LastUpdatedStamp from './LastUpdatedStamp'
import PortfolioSummary from './PortfolioSummary'
import PortfolioSummarySkeleton from './PortfolioSummarySkeleton'
import PositionCard from './PositionCard'
import PositionCardSkeleton from './PositionCardSkeleton'
import PositionsErrorState from './PositionsErrorState'
import { useThemeTokens } from '../../hooks/useThemeTokens'
import type { Protocol, ResolvedPosition, PortfolioSummaryData } from '../../hooks/usePositionsPage'

interface PositionsListProps {
  positions: ResolvedPosition[]
  summary: PortfolioSummaryData | null
  hasPnLData: boolean
  outOfRangeCount: number
  /** Protocols whose load rejected — the header names them with a retry */
  failedSources: Protocol[]
  positionCount: number
  loading: boolean
  /** True when the portfolio load failed with nothing on screen — shows the retry UI */
  loadError: boolean
  tokenDataReady: boolean
  /** Live SOL→USD price for the SOL/USD display toggle */
  solUsdPrice: number | null
  /** Epoch ms of the last successful load; null hides the freshness stamp — and it's
   *  intentionally omitted from skeleton/empty states, so it only describes live data */
  lastUpdatedAt: number | null
  walletReady: boolean
  walletAddress?: string
  refresh: () => void
}

export default function PositionsList({
  positions,
  summary,
  hasPnLData,
  outOfRangeCount,
  positionCount,
  failedSources,
  loading,
  loadError,
  tokenDataReady,
  solUsdPrice,
  lastUpdatedAt,
  walletReady,
  walletAddress,
  refresh,
}: PositionsListProps) {
  const tokens = useThemeTokens()

  const listData = useMemo(() => positions.map((resolved) => ({ id: resolved.id, resolved })), [positions])

  const renderItem = useCallback(
    ({ item }: { item: (typeof listData)[number] }) => {
      const r = item.resolved
      return (
        <PositionCard
          vm={r.vm}
          poolAddress={r.poolAddress}
          tokenXInfo={r.tokenXInfo}
          tokenYInfo={r.tokenYInfo}
          solUsdPrice={solUsdPrice}
        />
      )
    },
    [solUsdPrice],
  )

  const failedSourcesLine = useMemo(() => {
    if (failedSources.length === 0) return null
    if (failedSources.length === 2) return 'Some positions could not load.'
    return failedSources[0] === 'dlmm-pro' ? 'DLMM Pro positions could not load.' : 'DLMM positions could not load.'
  }, [failedSources])

  const listHeader = useMemo(
    () => (
      <>
        <PortfolioSummary
          summary={summary}
          hasData={hasPnLData}
          positionCount={positionCount}
          solUsdPrice={solUsdPrice}
        />
        <LastUpdatedStamp lastUpdatedAt={lastUpdatedAt} loading={loading} onRefresh={refresh} />
        {outOfRangeCount > 0 && (
          <View className="flex-row items-center gap-2 mb-4 px-1">
            <View className="w-4 h-4 rounded-full bg-app-secondary-dim items-center justify-center">
              <Text className="text-app-secondary-dim-text text-[10px] font-sans-bold">!</Text>
            </View>
            <Text className="text-app-secondary text-xs font-sans-bold">
              {outOfRangeCount} {outOfRangeCount === 1 ? 'position' : 'positions'} out of range
            </Text>
          </View>
        )}
        {failedSourcesLine && (
          <View className="flex-row items-center gap-2 mb-4 px-1">
            <View className="w-4 h-4 rounded-full bg-app-negative-dim items-center justify-center">
              <Text className="text-app-negative-dim-text text-[10px] font-sans-bold">!</Text>
            </View>
            <Text className="text-app-negative text-xs font-sans-bold">{failedSourcesLine}</Text>
            <Pressable onPress={refresh} hitSlop={4} className="active:opacity-70">
              <Text className="text-app-primary text-xs font-sans-bold">Retry</Text>
            </Pressable>
          </View>
        )}
      </>
    ),
    [
      summary,
      hasPnLData,
      positionCount,
      outOfRangeCount,
      failedSourcesLine,
      solUsdPrice,
      lastUpdatedAt,
      loading,
      refresh,
    ],
  )

  const showSkeleton = !walletReady || !tokenDataReady || (positions.length === 0 && loading)
  const showEmpty = walletReady && !loading && positions.length === 0

  const handleRetry = useCallback(() => refresh(), [refresh])

  if (loadError && positions.length === 0) {
    return (
      <PositionsErrorState
        message="Couldn't load your positions. Check your connection and try again."
        onRetry={handleRetry}
      />
    )
  }

  if (showSkeleton) {
    return (
      <View className="px-4 pt-2">
        <PortfolioSummarySkeleton />
        <PositionCardSkeleton />
        <View className="h-20" />
      </View>
    )
  }

  if (showEmpty) {
    return (
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={tokens.refreshTint} />}
      >
        <EmptyState />
      </ScrollView>
    )
  }

  return (
    <LegendList
      data={listData}
      renderItem={renderItem}
      keyExtractor={(item) => item.id}
      ListHeaderComponent={listHeader}
      ListFooterComponent={<View className="h-20" />}
      contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 8 }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={tokens.refreshTint} />}
      recycleItems
    />
  )
}
