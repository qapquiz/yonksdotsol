import { Ionicons } from '@expo/vector-icons'
import { memo } from 'react'
import { Linking, Pressable, Text, View } from 'react-native'
import type { Protocol } from '../../services/positionPipeline'
import type { TokenInfo } from '../../tokens'
import { usePixelFont } from '../../hooks/useFontConfig'
import { useThemeTokens } from '../../hooks/useThemeTokens'
import { meteoraPoolUrl } from '../../utils/links'
import { formatUPNLDisplay, formatUPNLDisplaySol } from '../../utils/positions/formatters'
import { useSettingsStore } from '../../stores/settingsStore'
import { TokenIcons } from './TokenIcons'

interface PositionHeaderProps {
  tokenXInfo: TokenInfo | null
  tokenYInfo: TokenInfo | null
  poolAddress: string
  /** Which protocol the position lives on; Pro cards read as Pro and carry no pool link */
  protocol: Protocol
  inRange: boolean
  totalValue: string
  upnlValue: number | null
  upnlPercentage: number | null
  /** Live SOL→USD price for the uPnL line when displayCurrency === 'USD' */
  solUsdPrice: number | null
}

function PositionHeaderComponent({
  tokenXInfo,
  tokenYInfo,
  poolAddress,
  protocol,
  inRange,
  totalValue,
  upnlValue,
  upnlPercentage,
  solUsdPrice,
}: PositionHeaderProps) {
  const pixelFont = usePixelFont()
  const tokens = useThemeTokens()
  const displayCurrency = useSettingsStore((s) => s.displayCurrency)
  const upnlColorClass = upnlValue !== null ? (upnlValue >= 0 ? 'text-app-primary' : 'text-app-negative') : ''

  const upnlForDisplay =
    upnlValue != null && upnlPercentage != null
      ? displayCurrency === 'USD' && solUsdPrice != null
        ? formatUPNLDisplay(upnlValue * solUsdPrice, upnlPercentage)
        : formatUPNLDisplaySol(upnlValue, upnlPercentage)
      : displayCurrency === 'USD'
        ? '+$0.00 (+0.00%)'
        : '+0.0000 SOL (+0.00%)'

  return (
    <View className="flex-row justify-between items-start mb-6">
      <View className="flex-row items-center gap-3 flex-1 min-w-0">
        <TokenIcons tokenXInfo={tokenXInfo} tokenYInfo={tokenYInfo} />
        <View className="flex-1 min-w-0 flex-row items-center gap-2">
          <Text className="text-app-text font-sans-bold text-lg flex-shrink" numberOfLines={1}>
            {tokenXInfo?.symbol} / {tokenYInfo?.symbol}
          </Text>
          {protocol === 'dlmm-pro' && (
            <View className="border border-app-primary/40 rounded-md px-1.5 py-0.5">
              <Text className="text-app-primary text-[10px] font-sans-bold">PRO</Text>
            </View>
          )}
        </View>
        {protocol === 'dlmm' && (
          <Pressable
            className="active:opacity-70"
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="View pool on Meteora"
            onPress={() => void Linking.openURL(meteoraPoolUrl(poolAddress))}
          >
            <Ionicons name="open-outline" size={14} color={tokens.textMuted} />
          </Pressable>
        )}
      </View>
      <View className="items-end gap-1 flex-shrink-0">
        <View className={`px-2 py-1 rounded-md ${inRange ? 'bg-app-primary-dim' : 'bg-app-secondary-dim'}`}>
          <Text
            className={`text-[10px] font-sans-bold ${inRange ? 'text-app-primary-dim-text' : 'text-app-secondary-dim-text'}`}
          >
            {inRange ? 'IN RANGE' : 'OUT OF RANGE'}
          </Text>
        </View>
        <Text className="text-app-text text-lg" style={{ fontFamily: pixelFont }}>
          {totalValue}
        </Text>
        <Text
          className={`text-xs ${upnlValue != null ? upnlColorClass : 'opacity-0'}`}
          style={{ fontFamily: pixelFont }}
        >
          {upnlForDisplay}
        </Text>
      </View>
    </View>
  )
}

export const PositionHeader = memo(PositionHeaderComponent)
