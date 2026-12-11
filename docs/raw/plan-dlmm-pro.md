# Plan: DLMM Pro position tracking

**Goal.** A wallet with DLMM Pro positions sees them in the Yonks list, the summary, the out-of-range alerts and the Android widgets, next to its classic DLMM positions, with the same fields.

Status. Go given 2026-12-11 on the four defaults in the decisions section. Pro runs on its own. Nothing waits on the older fix plan in `plan-review-fixes.md`.

Evidence base. Plan written 2026-12-11 against `dev` at `74dd520`. REST shapes below come from live responses in `docs/raw/pro-pos.json` and `docs/raw/pro-pools.json` (wallet `8dBk…BuGc`, 4 open Pro positions). SDK facts come from a scratch install of `@meteora-ag/dlmm-pro-sdk@0.1.4` beside `@meteora-ag/dlmm@1.9.14`. Codebase facts come from a read-only sweep, file list in the PR sections.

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

| Today                                                  | After                                                                       |
| ------------------------------------------------------ | --------------------------------------------------------------------------- |
| A wallet with Pro positions sees only its classic ones | Pro positions appear in the same list, sorted by value with the rest        |
| Card copy says "bins" and "Active bin"                 | Pro cards say "ranges" and "Active tick". Classic copy unchanged            |
| Pool link opens the classic DLMM UI URL                | Pro cards link to the Pro pool page on `app.meteora.ag`                     |
| No PnL for Pro positions                               | uPnL, 24h fees/TVL and unclaimed fees show, from the same fields as classic |
| Widget bar chart assumes unit-spaced bins              | Pro ranges are drawn as one bar per range, marker at the active tick        |

## PRs in landing order

All branch from trunk (`dev`). Pro takes its value and fee numbers from the Pro API, which prices every position in USD itself. A Pro card never depends on an RPC token price, so nothing here waits on the older fix plan.

| PR                  | Branches from | Waits for | Review gated | Files it may touch                                                                                                                                                        |
| ------------------- | ------------- | --------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1 Neutral position | trunk         | none      | no           | `positionPipeline.ts`, `positionWidgetData.ts`, `mockPortfolio.ts`, `positionPipeline.test.ts`, `positionLiquidityWidget.test.tsx`                                        |
| P2 Pro transport    | trunk         | none      | no           | `dlmmProApi.ts` (new), `dlmmProApi.test.ts` (new), `src/__tests__/fixtures/dlmm-pro/*` (new)                                                                              |
| P3 Pro view model   | trunk         | P1, P2    | no           | `computePositionViewData.ts`, `computePositionViewData.test.ts`, `formatters.ts`                                                                                          |
| P4 Pro in pipeline  | trunk         | P3        | **yes**      | `positionPipeline.ts`, `positionPipeline.test.ts`, `mockPortfolio.ts`, `links.ts`, `PositionHeader.tsx`, `PositionCard.tsx`, `LiquidityBarChart.tsx`, `liquidityGraph.ts` |
| P5 Pro OHLCV        | trunk         | P4        | no           | `ohlcv.ts`, `usePoolOhlcv.ts`, `ohlcv.test.ts`                                                                                                                            |
| P6 Docs             | trunk         | P5        | no           | `docs/wiki/*`, `UBIQUITOUS_LANGUAGE.md`, `AGENTS.md`, `CHANGELOG.md`                                                                                                      |

Independent and parallel: P1 and P2. They share no file. P3 waits for both. P1 is the only PR that is pure subtraction.

Review gated: P4. It is the only PR that puts a new protocol on screen.

## PR-P1 · Neutral position

`ResolvedPosition` carries a raw `PositionInfo` and an `lbPositionIndex`. One production reader touches them, the fallback in `positionWidgetData.ts` line 26, and it only wants the position address. The id used for alert dedup is `${poolPublicKey}-${idx}`, which moves when the SDK reorders positions.

- [ ] **Depends on.** Nothing. Branch from `dev`.
- [ ] **Files.** `src/services/positionPipeline.ts`, `src/widgets/positionWidgetData.ts`, `src/services/mockPortfolio.ts`, `src/__tests__/services/positionPipeline.test.ts`, `src/__tests__/widgets/positionLiquidityWidget.test.tsx`.
- [ ] **Data shape.**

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

- [ ] **The one change.** No file outside `positionPipeline.ts` imports `@meteora-ag/dlmm`.
- [ ] **Result you see.** No visible change. `grep -rn "@meteora-ag/dlmm" src/` hits `positionPipeline.ts` and `computePositionViewData.ts` only.
- [ ] **Unit.** `positionPipeline.test.ts` asserts `id === positionAddress` for each resolved position and that two positions in one pool get distinct ids. `positionLiquidityWidget.test.tsx` drops its `PositionInfo` stub. All 255 tests pass.
- [ ] **Live.** Android dev client, wallet with 2 positions in one pool. Pass: both cards render, alert id in `alertStore` for the out-of-range one equals its Meteora position URL's last path segment.
- [ ] **Perf.** n/a. Field moves, no new work per render.

## PR-P2 · Pro transport

A typed fetch layer for the two wallet routes, in the shape `dlmmApi.ts` already uses. Pro returns `snake_case` and native numbers where classic returns `camelCase` and strings.

- [ ] **Depends on.** Nothing. Shares no file with P1.
- [ ] **Files.** `src/services/dlmmProApi.ts` (new), `src/__tests__/services/dlmmProApi.test.ts` (new), `src/__tests__/fixtures/dlmm-pro/positions.json`, `pools.json` (new, the two raw files from this plan's evidence).
- [ ] **Data shape.** Wire types first, then one normaliser into the existing `PositionPnLData` so P3 and P4 consume one PnL type for both protocols.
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
- [ ] **The one change.** Two functions that turn Pro JSON into typed values, and nothing else.
- [ ] **Result you see.** Nothing on screen. A node script against the live API prints typed positions for wallet `8dBk…BuGc`.
- [ ] **Unit.** Fixture-driven. `dlmmProApi.test.ts` parses `positions.json` and asserts `currentRanges[0].lowerTickId === -29024`, `pnl.pnlSol` is a finite number, `outOfRange === false`. A malformed body rejects. Money arrives as `number`, so the parse function rejects `NaN` and non-finite values at the boundary.
- [ ] **Live.** `bun run` a 10-line script under `scripts/` that prints pools and positions for that wallet. Pass: 4 pools, 4 positions, ranges match `pro-pos.json`.
- [ ] **Perf.** Two requests per wallet plus one per pool. Classic makes one RPC call plus one PnL call per pool. Pro is one more request per pool, same order. Baseline and probe land in P4.

## PR-P3 · Pro view model

`computePositionViewData` takes `PositionData` from the classic SDK and loops `lowerBinId..upperBinId` to build the shape. A Pro position has up to 45 disjoint ranges and no bins.

- [ ] **Depends on.** P1, P2.
- [ ] **Files.** `src/utils/positions/computePositionViewData.ts`, `src/__tests__/utils/computePositionViewData.test.ts`, `src/utils/positions/formatters.ts`.
- [ ] **Data shape.** One input, discriminated by protocol, one output.

  ```ts
  type ComputeViewInput =
    | { protocol: 'dlmm'; positionData: PositionData; activeId: number; ...existing }
    | {
        protocol: 'dlmm-pro'
        ranges: ProTickRange[]
        tickCurrentId: number
        valueUsd: number
        unrealizedFeesUsd: number
      }

  interface LiquidityShape {
    positionAddress: string
    pairAddress: string
    binRange: { minBinId: number; maxBinId: number; totalBins: number }   // for pro: min lower tick, max upper tick, ranges.length
    binDistribution: ChartBinData[]   // for pro: one entry per range, ascending by price, binId = lower tick
    tokenTotals: { tokenX: number; tokenY: number }   // for pro: the position's balance_token_x and balance_token_y
    currentActiveId: number           // for pro: tickCurrentId
    unit: 'bin' | 'tick'              // drives copy and the widget's bar spacing
  }
  ```

  `ChartBinData.price` for a Pro entry is the range's `minPrice`. A bar's height is that range's share of the position's liquidity. The API gives no per-range token amounts, so a range above the active tick is drawn as X and a range below it as Y. `inRange` is true when any range satisfies `lowerTickId <= tickCurrentId < upperTickId`, which must equal the API's `outOfRange`. The test asserts both agree.

  `totalValue` is the API's `unrealized_pnl.balances`. `unrealizedFeesValue` is the sum of `unclaimed_fee_token_x.usd` and `unclaimed_fee_token_y.usd`. Token info is read for symbols only.

- [ ] **The one change.** The view model is computed from ranges as well as bins.
- [ ] **Result you see.** Nothing on screen yet. Web mock shows nothing new.
- [ ] **Unit.** `computePositionViewData.test.ts` gains 4 cases on the Pro input. (1) One range containing the tick, `inRange` true, one bar. (2) Three disjoint ranges with the tick in the middle one, three bars sorted ascending by price, the two outer bars one-sided, `totalValue` equals `valueUsd` formatted. (3) `outOfRange` true and the tick outside every range give `inRange` false. (4) Both token infos null still gives the API's `totalValue`. Existing classic cases unchanged.
- [ ] **Live.** n/a. Pure function.
- [ ] **Perf.** n/a. At most 45 entries, under `MAX_CHART_BINS` 100, so `downsampleChartBins` never runs for Pro.

## PR-P4 · Pro in pipeline and on screen

- [ ] **Depends on.** P3.
- [ ] **Files.** `src/services/positionPipeline.ts`, `src/services/mockPortfolio.ts`, `src/utils/links.ts`, `src/components/positions/PositionHeader.tsx`, `src/components/positions/PositionCard.tsx`, `src/components/positions/LiquidityBarChart.tsx`, `src/widgets/liquidityGraph.ts`, `src/__tests__/services/positionPipeline.test.ts`, `src/__tests__/widgets/positionLiquidityWidget.test.tsx`.
- [ ] **Data shape.** `loadPortfolio` runs two sources and concatenates.
  ```ts
  const [classic, pro] = await Promise.allSettled([
    this.loadClassic(wallet), // the body that exists today
    this.loadPro(wallet), // fetchOpenProPools, then fetchOpenProPositions per pool, then tokens.getPrices on the mints
  ])
  ```
  A rejected source yields `[]`, the same degrade the PnL fetch already uses. Token info for Pro mints goes through the existing `dataServices.tokens.getPrices`, for symbols. Value and fees come from the API as set in P3, so a mint the RPC cannot price still shows the right value, with a shortened mint as its symbol.
- [ ] **The one change.** A wallet's Pro positions are on the list.
- [ ] **Result you see.** Wallet `8dBk…BuGc` connects. Four cards, one per pool, each with a `PRO` tag beside the pair name, value, uPnL, 24h fees/TVL. The chart shows one bar per range with the marker at the active tick. Copy reads "1 range", "Active tick". Tapping the pool name opens the Pro pool on `app.meteora.ag`. Summary total includes them.
- [ ] **Unit.** `positionPipeline.test.ts`. (1) Classic resolves, Pro rejects, result has classic positions and `hasPnLData` true. (2) Pro resolves, classic rejects, result has Pro positions. (3) Both resolve, the list is sorted by value across protocols. (4) `positionCount` counts both. (5) A Pro mint with no token info still yields a card with the API's value.
- [ ] **Live.** Android dev client. Connect that wallet. Pass: 4 Pro cards plus its classic cards, `PRO` tag visible, chart marker inside the bar. Then web mock, `bun run web`, `agent-browser screenshot`, `scripts/palette-check.py` clean, console has no errors. Mock gains one Pro position with three ranges, middle in range.
- [ ] **Perf.** Metric: time from wallet connect to first card, and request count. Probe: `console.time` around `loadPortfolio` and a count in `requestJson`. Baseline on trunk with this wallet: N classic requests. Number that fails: more than `pools + 2` requests for the Pro source, or first card more than 300 ms slower than trunk on the same network.
- [ ] **Widget.** `buildLiquidityGraph` in `liquidityGraph.ts` computes bar index from `(binId - minBinId) / totalBins`. With `unit: 'tick'` it indexes bars by position in the array, one bar per range, and places the marker at `(tickCurrentId - minTick) / (maxTick - minTick)`. Verified by the existing `positionLiquidityWidget.test.tsx` with a Pro shape fixture.

## PR-P5 · Pro OHLCV

- [ ] **Depends on.** P4.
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
3. **Pool link target.** `https://app.meteora.ag/dlmm-pro/pools/{address}`. The route is not verified. P4's live box checks it, and the link falls back to the classic pool page on a 404.
4. **Limit orders.** Pro has on-chain limit orders and the API serves `/wallets/{wallet}/limit_orders/*`. Out of scope.

## What stays unproven

- The `app.meteora.ag/dlmm-pro/...` URL. Not fetched.
- Pagination past 20 positions per pool. No wallet with that many was found.
- A Pro position with more than one range on a live wallet. All four sampled had one. The multi-range path is proven by unit test and web mock only.
- Rate limit on the Pro host. Not documented where I looked. The classic host is 30 RPS.
- SDK on device. Not needed for this plan. The two-Anchor problem is measured, its effect on Hermes is not.
