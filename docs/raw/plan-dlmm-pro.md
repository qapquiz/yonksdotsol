# Plan: DLMM Pro position tracking

**Goal.** A wallet with DLMM Pro positions sees them in the Yonks list, the summary, the out-of-range alerts and the Android widgets, next to its classic DLMM positions, with the same fields.

Status. Go given 2026-12-11 on the four defaults in the decisions section. Pro runs on its own. Nothing waits on the older fix plan in `plan-review-fixes.md`. P1 landed as #15 (`65c1240`), P2 as #16 (`da8c78b`) and P3 as #17 (`82b187b`), each on an independent PASS+NOTES.

Found while verifying P1, 2026-12-11. With the public RPC in your `.env`, `loadPortfolio` rejects for every wallet that holds positions. `getAsset` for wSOL returns `token_info` with `decimals`, `supply` and `token_program`, and no `price_info` (measured, curl). `fetchTokenFromRpc` copies that through, so `price_info` is `undefined`, and `calculateTokenPairUSD` throws on `price_info.price_per_token` (measured, real-data run). This is trunk behaviour and not P1's. Pro is not exposed to it, because Pro value and fees come from the Pro API. Classic is. P4 carries the fix.

Levers, kept outside the repo in `~/.local/share/yonks-live/`. `live-pipeline.sh` runs the real pipeline on the public RPC for one wallet. `web-parity.sh` boots the web mock from two checkouts, screenshots both and diffs pixels with `pixeldiff.py`.

Evidence base. Plan written 2026-12-11 against `dev` at `74dd520`. REST shapes below come from live responses in `docs/raw/pro-pos.json` and `docs/raw/pro-pools.json` (wallet `8dBk…BuGc`, 4 open Pro positions). SDK facts come from a scratch install of `@meteora-ag/dlmm-pro-sdk@0.1.4` beside `@meteora-ag/dlmm@1.9.14`. Codebase facts come from a read-only sweep, file list in the PR sections.

## Waiting on you

#18 is P4a and #19 is P4b. Each carries an independent PASS+NOTES at its head, and each changes what you see, so neither merges before you look. Merge #18 first. #19 is stacked on it and moves to `dev` on its own when the #18 branch is deleted. After both land, P5 and P6 follow.

Found while trying Surfpool, 2026-12-11. `surfpool start --network mainnet --no-deploy --ci` gives a cached local fork of mainnet. Through it the real load resolves the same 8 positions, in 1032 ms cold and 382 ms warm. It does not answer `getAsset`, so it gives no token names or prices. It is the right RPC for repeatable tests of the position load, and `live-pipeline.sh` takes its URL as the fourth argument.

Trying it exposed an older bug. The token fetcher read a token's symbol from `token_info.symbol`. The RPC puts it in `content.metadata.symbol`, and `token_info` holds only decimals, supply and token program. So every symbol came back empty on every RPC. The P4a guard would then have rejected every token, on paid RPCs too. #18 fixes the read, gives a missing symbol and a missing price separate errors, and tests on the real response body.

Open, and not in this plan. Names and prices for cards do not have to come from the RPC at all. The classic PnL response carries `tokenXPrice` and `tokenYPrice`, and the Pro pool route carries token symbols and decimals. One small PR could take both from Meteora's HTTP API, which would make cards complete on the fork, on the public RPC, and on any other RPC.

## Settled by running

| Fork                                                | Answer                                                                                                                                                                                                                 | Evidence                                                               |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Is there a DLMM Pro data API                        | Yes. `https://dlmm-pro.datapi.meteora.ag`, 2,466 pools                                                                                                                                                                 | `GET /pools?page_size=1` 200, `/stats/protocol_metrics` 200            |
| Does it list a wallet's positions with ranges       | Yes. `GET /wallets/{user}/positions/pools?status=open`, then `…/positions/pools/{pool}?status=open`. Per range `lower_tick_id`, `upper_tick_id`, `liquidity`. `status` is required, `open` or `closed` only            | `pro-pools.json`, `pro-pos.json`                                       |
| Does it return PnL                                  | Yes. Per position `pnl_usd`, `pnl_sol`, `pnl_pct_change`, `pnl_sol_pct_change`, `unrealized_pnl.unclaimed_fee_token_x/y`, `all_time_deposits`, `fee_per_tvl_24h`. Same contract as classic `GET /positions/{pool}/pnl` | `pro-pos.json`                                                         |
| Does it return the active tick for the chart marker | Yes. Pool-level route carries `pool.tick_current_id` and `pool.pool_price`                                                                                                                                             | `pro-pools.json`                                                       |
| OHLCV for Pro pools                                 | Same path and candle shape as classic, numbers not strings. 5m, 30m, 1h, 24h all 200                                                                                                                                   | curl, 4 timeframes                                                     |
| Is the SDK needed on the read path                  | No. REST covers discovery, ranges, fees, PnL, price                                                                                                                                                                    | row 2 and 3                                                            |
| Can the SDK be installed anyway                     | Not today. It needs `@coral-xyz/anchor ^0.32.1`, classic pins `0.31.0` exact. A scratch install yields two Anchor copies. `polyfill.js` is proven on 0.31 only                                                         | scratch `node_modules`, two `anchor/package.json` at 0.31.0 and 0.32.1 |
| SDK dist Node usage, for later                      | Zero `require('node:*')`, zero `process.` in `dist/`. One `web3.js@1.99.0`. Clean if it is ever added                                                                                                                  | grep on scratch `dist/`                                                |

Decision. REST is the only read path for DLMM Pro. No new dependency. The SDK stays out until a PR needs an on-chain read that REST lacks, and that PR owns the Anchor proof on device first.

## What changes for the user

| Today                                                  | After                                                                                      |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| A wallet with Pro positions sees only its classic ones | Pro positions appear after the classic ones in the same list. The list is not sorted today |
| Card copy says "bins" and "Active bin"                 | Pro cards say "ranges" and "Active tick". Classic copy unchanged                           |
| Pool link opens the classic DLMM UI URL                | Pro cards carry no pool link, because no public page renders a Pro pool today              |
| No PnL for Pro positions                               | uPnL, 24h fees/TVL and unclaimed fees show, from the same fields as classic                |
| Widget bar chart assumes unit-spaced bins              | Pro ranges are drawn as one bar per range, marker at the active tick                       |

## PRs in landing order

All branch from trunk (`dev`). Pro takes its value and fee numbers from the Pro API, which prices every position in USD itself. A Pro card never depends on an RPC token price, so nothing here waits on the older fix plan.

| PR                  | Branches from | Waits for | Review gated | Files it may touch                                                                                                                                                        |
| ------------------- | ------------- | --------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1 Neutral position | trunk         | none      | no           | `positionPipeline.ts`, `positionWidgetData.ts`, `mockPortfolio.ts`, `positionPipeline.test.ts`, `positionLiquidityWidget.test.tsx`                                        |
| P2 Pro transport    | trunk         | none      | no           | `dlmmProApi.ts` (new), `dlmmProApi.test.ts` (new), `src/__tests__/fixtures/dlmm-pro/*` (new)                                                                              |
| P3 Pro view model   | trunk         | P1, P2    | no           | `computePositionViewData.ts`, `computePositionViewData.test.ts`, `formatters.ts`                                                                                          |
| P4a Pro in pipeline | trunk         | P3        | **yes**      | `positionPipeline.ts`, `positionPipeline.test.ts`, `mockPortfolio.ts`, `links.ts`, `PositionHeader.tsx`, `PositionCard.tsx`, `LiquidityBarChart.tsx`, `liquidityGraph.ts` |
| P4b Pro card        | trunk         | P4a       | **yes**      | `PositionHeader.tsx`, `PositionCard.tsx`, `LiquidityBarChart.tsx`, `liquidityGraph.ts`, `computePositionViewData.ts`, `positionLiquidityWidget.test.tsx`                  |
| P5 Pro OHLCV        | trunk         | P4b       | no           | `ohlcv.ts`, `usePoolOhlcv.ts`, `ohlcv.test.ts`                                                                                                                            |
| P6 Docs             | trunk         | P5        | no           | `docs/wiki/*`, `UBIQUITOUS_LANGUAGE.md`, `AGENTS.md`, `CHANGELOG.md`                                                                                                      |

Independent and parallel: P1 and P2. They share no file. P3 waits for both. P1 is the only PR that is pure subtraction.

Review gated: P4a and P4b. They put a new protocol on screen, and they change what an unpriced classic card shows.

## PR-P1 · Neutral position

`ResolvedPosition` carries a raw `PositionInfo` and an `lbPositionIndex`. One production reader touches them, the fallback in `positionWidgetData.ts` line 26, and it only wants the position address. The id used for alert dedup is `${poolPublicKey}-${idx}`, which moves when the SDK reorders positions.

- [x] **Depends on.** Nothing. Branch from `dev`.
- [x] **Files.** `src/services/positionPipeline.ts`, `src/widgets/positionWidgetData.ts`, `src/services/mockPortfolio.ts`, `src/__tests__/services/positionPipeline.test.ts`, `src/__tests__/widgets/positionLiquidityWidget.test.tsx`.
- [x] **Data shape.**

  ```ts
  type Protocol = 'dlmm' | 'dlmm-pro'

  interface ResolvedPosition {
    id: string // the position address, stable across runs
    protocol: Protocol
    positionAddress: string
    poolAddress: string
    tokenXMint: string
    tokenYMint: string
    tokenXInfo: TokenInfo | null
    tokenYInfo: TokenInfo | null
    vm: PositionViewModel
  }
  ```

  `position` and `lbPositionIndex` are deleted. `id` becomes `positionAddress`. In classic, `positionAddress` is `lbPosition.publicKey.toBase58()`, the value the fallback already computes.

- [x] **The one change.** No file outside `positionPipeline.ts` imports `@meteora-ag/dlmm`.
- [x] **Result you see.** No visible change. Outside tests, `grep -rn "@meteora-ag/dlmm" src/` hits `positionPipeline.ts` and `computePositionViewData.ts` only. Tests name the module because `vi.mock` needs the specifier.
- [x] **Unit.** `positionPipeline.test.ts` asserts `id === positionAddress` for each resolved position and that two positions in one pool get distinct ids. `positionLiquidityWidget.test.tsx` drops its `PositionInfo` stub. All 255 tests pass.
- [x] **Live.** Run on two surfaces, because the emulator has no wallet app. Real data. The pipeline on the public RPC loaded 4 classic positions for wallet `8dBk…BuGc` in 944 ms. Every id was an on-chain position address, and every position joined to the PnL the classic API reports for that address. Surface. Web mock, parent against head at 412×900. 0 pixels differ of 370,800, with identical text and console. Not run. Android dev client with a connected wallet.
- [x] **Perf.** n/a. Field moves, no new work per render.

## PR-P2 · Pro transport

A typed fetch layer for the two wallet routes, in the shape `dlmmApi.ts` already uses. Pro returns `snake_case` and native numbers where classic returns `camelCase` and strings.

- [x] **Depends on.** Nothing. Shares no file with P1.
- [x] **Files.** `src/services/dlmmProApi.ts` (new), `src/__tests__/services/dlmmProApi.test.ts` (new), `src/__tests__/fixtures/dlmm-pro/positions.json`, `pools.json` (new, the two raw files from this plan's evidence).
- [x] **Data shape.** Wire types first, then one normaliser into the existing `PositionPnLData` so P3 and P4 consume one PnL type for both protocols.
  ```ts
  interface ProTickRange { lowerTickId: number; upperTickId: number; minPrice: number; maxPrice: number; liquidity: number }
  interface ProPosition {
    positionAddress: string; nftMint: string; poolAddress: string; owner: string
    tokenX: string; tokenY: string
    currentRanges: ProTickRange[]
    outOfRange: boolean
    liquidity: number            // sum of currentRanges.liquidity
    pnl: PositionPnLData         // normalised: pnlSol, pnlSolPctChange, feePerTvl24h, isOutOfRange, minPrice, maxPrice
    unrealized: { balanceTokenX: TokenAmount; balanceTokenY: TokenAmount; unclaimedFeeTokenX: TokenAmount; unclaimedFeeTokenY: TokenAmount }
  }
  interface ProPool {
    poolAddress: string; tokenX: string; tokenY: string
    tickCurrentId: number; poolPrice: number; tickSpacing: number
    positionsOpen: number; positionsOutOfRange: number
  }
  fetchOpenProPools(wallet): Promise<ProPool[]>           // GET /wallets/{user}/positions/pools?status=open
  fetchOpenProPositions(wallet, pool): Promise<ProPosition[]> // GET /wallets/{user}/positions/pools/{pool}?status=open
  ```
  Pro pages with `current_page` and `pages` and sends no `hasNext` field. A page is the last one when `current_page === pages`. Page size 20 is the server default. The pool route returned `pages: 1` for 4 pools.
- [x] **The one change.** Two functions that turn Pro JSON into typed values, and nothing else.
- [x] **Result you see.** Nothing on screen. A node script against the live API prints typed positions for wallet `8dBk…BuGc`.
- [x] **Unit.** Fixture-driven. `dlmmProApi.test.ts` parses `positions.json` and asserts `currentRanges[0].lowerTickId === -29024`, `pnl.pnlSol` is a finite number, `outOfRange === false`. A malformed body rejects. Money arrives as `number`, so the parse function rejects `NaN` and non-finite values at the boundary.
- [x] **Live.** A `bun -e` call for that wallet returned 4 pools in 218 ms and 1 position in 148 ms. An independent verifier matched the typed values to a back-to-back wire sample on #16.
- [ ] **Perf.** Two requests per wallet plus one per pool. Classic makes one RPC call plus one PnL call per pool. Pro is one more request per pool, same order. Baseline and probe land in P4.

## PR-P3 · Pro view model

`computePositionViewData` takes `PositionData` from the classic SDK and loops `lowerBinId..upperBinId` to build the shape. A Pro position has up to 45 disjoint ranges and no bins.

- [ ] **Depends on.** P1, P2. Both landed.
- [ ] **Files.** `src/utils/positions/computePositionViewData.ts`, `src/__tests__/utils/computePositionViewData.test.ts`, `src/services/positionPipeline.ts`, `src/services/mockPortfolio.ts`, `src/__tests__/widgets/positionLiquidityWidget.test.tsx`, `src/utils/positions/formatters.ts`.
- [ ] **Data shape.** One input, discriminated by protocol, one output.

  ```ts
  interface PositionContext {
    positionAddress: string
    poolAddress: string
    tokenXInfo: TokenInfo | null
    tokenYInfo: TokenInfo | null
  }

  type ComputeViewInput = PositionContext &
    (
      | { protocol: 'dlmm'; positionData: PositionData | undefined; activeId: number; pnlData: PositionPnLData | null }
      | {
          protocol: 'dlmm-pro'
          ranges: ProTickRange[]
          tickCurrentId: number
          poolPrice: number
          pnlData: PositionPnLData
        }
    )
  ```

  `LiquidityShape` gains `unit: 'bin' | 'tick'`. Classic sets `'bin'`, and so do the mock and the widget test, which also build the shape.

  Pro rules, in order:
  - `inRange` is true when some range satisfies `lowerTickId <= tickCurrentId < upperTickId`.
  - `totalValue` is `formatUSD` of `unrealized_pnl.balances`. `unrealizedFeesValue` is the sum of the two unclaimed fee `usd` values. `claimedFeesValue` is `all_time_fees.total.usd`.
  - Fee displays use the API amounts with token decimals and symbols, and fall back to `'-'` without both token infos. Token info is read for symbols and decimals only.
  - `liquidityShape` is always built. It has one bar per range, sorted ascending by `minPrice`, with `binId` the lower tick. A range at or above the tick is all X, and a range at or below it is all Y. A one-sided range's height is `valueUsd * liquidity / totalLiquidity`. The ranges that contain the tick share the position's real `balance_token_x` and `balance_token_y` USD, split by liquidity.
  - A zero total liquidity gives zero-height bars and no NaN.
  - `pnlSol`, `pnlSolPctChange` and `feesTvl24h` are unchanged.

- [ ] **The one change.** The view model is computed from ranges as well as bins.
- [ ] **Result you see.** Nothing on screen yet. Web mock shows nothing new.
- [ ] **Unit.** `computePositionViewData.test.ts` gains 5 cases on the Pro input. (1) The fixture position with the tick inside its range, `inRange` true, one bar whose X and Y equal the fixture's balance split. (2) Three disjoint ranges with the tick in the middle one, three bars sorted ascending by price, and the outer bars one-sided. (3) The tick outside every range, `inRange` false and equal to `!isOutOfRange`. (4) Both token infos null, with the API numbers still in `totalValue`, `unrealizedFeesValue` and `liquidityShape`. (5) Zero liquidity, with no NaN. Existing classic cases unchanged.
- [ ] **Live.** One `bun -e` run feeds live Pro positions and pools through the function, and prints `totalValue`, `inRange`, bar count and `currentActiveId` for each.
- [ ] **Perf.** n/a. At most 45 entries, under `MAX_CHART_BINS` 100, so `downsampleChartBins` never runs for Pro.

## PR-P4a · Pro in the pipeline

The pipeline half. A wallet's Pro positions reach the list, classic survives the public RPC, and a failed half is named.

- [ ] **Depends on.** P3. Landed.
- [ ] **Files.** `positionPipeline.ts`, `positionPipeline.test.ts`, `src/tokens/index.ts`, `tokens/index.test.ts`, `computePositionViewData.ts` and its test for the classic dashes, `usePositionsPage.ts`, `usePositionsPage.test.ts` (new), `PositionsList.tsx`, `app/index.tsx`, `mockPortfolio.ts`.
- [ ] **Data shape.** `PortfolioResult.failedSources: Protocol[]`. `loadPortfolio` runs the classic source and the Pro source under `Promise.allSettled`. A rejected source yields no positions and adds its protocol to `failedSources`. Classic is listed first, then Pro. Pro pools and positions are cached under keys that end in the wallet address. The summary aggregates both PnLs.
- [ ] **Classic tolerance.** Three changes. (1) A token with no `symbol` or no finite `price_info.price_per_token` rejects at the boundary, so the position has null token info instead of a crash. (2) With null token info a classic card shows `—` for value and price, and not `$0.00`. (3) `tokenDataReady` is true once a load settles, because positions arrive with their token info attached.
- [ ] **The one change.** A wallet's Pro positions are on the list, and classic ones stay on it on the public RPC.
- [ ] **Result you see.** Wallet `8dBk…BuGc`. Eight cards, four classic with `—` for value on the public RPC, and four Pro with value, uPnL and fees from the Pro API. When one half fails, one line under the out-of-range line says which, with Retry.
- [ ] **Unit.** Pipeline. (1) Pro rejects, classic is listed, `failedSources` is `['dlmm-pro']`. (2) Classic rejects, Pro is listed with API values. (3) Both resolve, classic first, and counts and summary cover both. (4) A Pro mint with no token info keeps the API value. (5) A classic token that rejects yields `—` and no rejected load. (6) `invalidateWallet` clears the Pro keys. Tokens. No `price_info` rejects, and no `symbol` rejects. Hook. A settled load with no token infos sets `tokenDataReady`.
- [ ] **Live.** Real wallet through `live-pipeline.sh`, parent against head. Parent rejects on the public RPC. Head resolves 8 rows, 4 per protocol, each id equal to its position address. Web mock through `web-parity.sh`. 4 cards against 3, with no console error.
- [ ] **Perf.** Metric: `loadPortfolio` elapsed for that wallet, and request count. Probe: the elapsed line that `live-pipeline.sh` prints. Baseline: parent, measured first. Fails if head is more than 300 ms slower than parent, or if the Pro source makes more than `pools + 2` requests. The two sources run in parallel.

## PR-P4b · Pro card

The look. A Pro card says what it is, and says tick rather than bin.

- [ ] **Depends on.** P4a.
- [ ] **Files.** `PositionHeader.tsx`, `PositionCard.tsx`, `LiquidityBarChart.tsx`, `liquidityGraph.ts`, `computePositionViewData.ts` for one optional field, `positionLiquidityWidget.test.tsx`.
- [ ] **Data shape.** `ChartBinData` gains `upperId`, an optional exclusive upper tick that the Pro shape builder sets. A bar is active when `lowerId <= tick < upperId`.
- [ ] **The one change.** A Pro card reads as Pro. A `PRO` tag sits beside the pair name. The chart legend says "Active tick". The widget draws one bar per range by index, puts the marker at the tick's fraction between the lowest and the highest tick, and highlights the bar that contains the tick.
- [ ] **No link.** Pro cards carry no external link, per decision 3.
- [ ] **Result you see.** Web mock. The fourth card has the `PRO` tag and "Active tick". Its chart has three bars, with the marker in the middle one.
- [ ] **Unit.** Widget graph. Three disjoint ranges with the tick in the middle give three bars, and the middle one is primary. A tick in a gap gives no primary bar and a clamped marker. Classic shape output is unchanged.
- [ ] **Live.** Web mock at 412×2600, head capture from `web-parity.sh`, then `scripts/palette-check.py` clean and no console error. A phone-height capture shows one card only, because the list virtualizes.
- [ ] **Perf.** n/a. One comparison per bar.

## PR-P5 · Pro OHLCV

- [ ] **Depends on.** P4b.
- [ ] **Files.** `src/services/ohlcv.ts`, `src/hooks/usePoolOhlcv.ts`, `src/__tests__/services/ohlcv.test.ts`.
- [ ] **Data shape.** `fetchOhlcv(pool, timeframe, protocol)`. Base URL is chosen by `protocol`. Response shape is identical. Numbers arrive as `number`, the existing `Number()` coercion is a no-op on them.
- [ ] **The one change.** The price chart on a Pro card renders real candles.
- [ ] **Result you see.** Open a Pro card, the chart shows candles for that pool.
- [ ] **Unit.** `ohlcv.test.ts` asserts the Pro URL is used for `protocol: 'dlmm-pro'` and candles parse.
- [ ] **Live.** Android, tap a Pro card. Pass: candles render, timeframe switch works.
- [ ] **Perf.** n/a. Same request count as classic.

## PR-P6 · Docs

- [ ] **Depends on.** P5.
- [ ] **Files.** `docs/wiki/PositionInfo.md`, `docs/wiki/Position Architecture.md`, `docs/wiki/index.md`, `UBIQUITOUS_LANGUAGE.md`, `AGENTS.md`, `CHANGELOG.md`.
- [ ] **The one change.** The wiki and the language doc describe both protocols.
- [ ] **Terms to add.** Range (Pro), tick (Pro), position NFT, protocol. "Bin" and "tick" are not synonyms, bin is classic only.
- [ ] **Result you see.** `AGENTS.md` domain table has a Protocol row.
- [ ] **Unit.** n/a.
- [ ] **Live.** n/a.
- [ ] **Perf.** n/a.

## Decisions

Decided 2026-12-11, all four on the default.

1. **`PRO` tag.** A small text tag beside the pair name in `app-primary`, in the one sorted list. A separate section was rejected.
2. **Classic copy.** Pro cards say "range" and "Active tick". Classic cards keep "bin".
3. **Pool link.** The default was refuted on 2026-12-11. `app.meteora.ag/dlmm-pro/pools/{address}` is a 404. `app.meteora.ag/pools/{address}` stays a skeleton and logs `error fetching ammImpl`. `dlmm-pro.meteora.ag` is a 404. Pro cards carry no link until Meteora publishes a page.
4. **Limit orders.** Pro has on-chain limit orders and the API serves `/wallets/{wallet}/limit_orders/*`. Out of scope.

## What stays unproven

- Pagination past 20 positions per pool. No wallet with that many was found.
- A Pro position with more than one range on a live wallet. All four sampled had one. The multi-range path is proven by unit test and web mock only.
- Rate limit on the Pro host. Not documented where I looked. The classic host is 30 RPS.
- SDK on device. Not needed for this plan. The two-Anchor problem is measured, its effect on Hermes is not.
