# Plan: fix the review findings at `acf64d3`

**Goal.** Close the ten findings from the review and the four rules the statechart broke, in PRs small enough that each one proves itself. The operator audits the evidence box by box. Nothing here runs until you say go.

Evidence base. Review at this head, four gates green (`tsgo`, lint, `oxfmt`, 255 tests). TLA+ model at `/tmp/statechart-positions/PositionsPage.tla`, 61 states, 4 of 4 rules broken, all four bug paths replayed against the real hook. Two RPC measurements today. Public mainnet `getAssetBatch` returns partial nulls, `getAsset` returns no `price_info` and no `token_info.symbol`. Your `.env` is the public RPC, so you are hitting finding 1 on your own device.

## Status

PR-0 landed first as the repo cleanup branch `chore/repo-cleanup` (nine commits). It also absorbed most of PR-J. Remaining from J after the cleanup: the `setRangeState` try/catch, wrapping `response.json()` in `requestJson`, routing `env.rpcUrl || ''` through the connection guard, and the three `eslint-disable` derivations, which belong with PR-D. The plan below is otherwise unchanged.

## What changes for the user

| Today                                                                                                      | After                                                                            |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Public RPC, positions load, every token fetch "succeeds" empty, skeleton forever, no retry                 | List renders with whatever the RPC knows. Unresolvable tokens show a retry card. |
| Switch wallets mid-load, the old wallet's positions appear under the new one, and hide the new one's error | Stale settles land nowhere. The new wallet's screen is only ever its own.        |
| One unpriced mint rejects the whole portfolio into the error state                                         | That card shows "—" for value. The rest of the portfolio loads.                  |
| One pool's PnL fetch fails, the summary silently shrinks                                                   | Summary stays, with "3 of 5 pools updated".                                      |
| Portfolio widget, one failed fetch, good cached data replaced by an error card for up to 30 min            | Last good frame stays, with "Could not update. Tap Refresh to retry."            |
| Disconnect, `disconnect()` rejects, stored address survives, widget keeps fetching                         | Stored state clears first. `handleDisconnect` never rejects.                     |

## PRs in landing order

| PR                        | Branches from | Waits for   | Review gated | Files it may touch                                                                                                                                                  |
| ------------------------- | ------------- | ----------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 Subtract                | trunk         | none        | no           | `env.ts`, `widgetBackgroundSync.ts`, `CacheManager.ts`, `ohlcv.ts`, `dlmmApi.ts`, `vitest.config.ts`, `setup.ts`, `.env.example`, `AGENTS.md`                       |
| A Race guard              | trunk         | 0           | no           | `usePositionsPage.ts`, `usePositionsPage.test.ts`, `docs/model/PositionsPage.tla` (new)                                                                             |
| B Token gap fill          | trunk         | 0           | no           | `data.ts`, `data.test.ts`, `dataFetching.test.ts`                                                                                                                   |
| C Token parse             | trunk         | B           | **yes**      | `tokens/index.ts`, `computePositionViewData.ts`, `PositionHeader.tsx`, `solPrice.ts`, `mockPortfolio.ts`, `dataFetching.test.ts`, `computePositionViewData.test.ts` |
| D Token tri-state         | trunk         | B, C        | **yes**      | `positionPipeline.ts`, `usePositionsPage.ts`, `PositionsList.tsx`, `PositionCard.tsx`, `PositionsErrorState.tsx`, `app/index.tsx`, tests                            |
| E PnL partial + no $200   | trunk         | D           | **yes**      | `positionPipeline.ts`, `pnlAggregation.ts`, `usePositionsPage.ts`, `PortfolioSummary.tsx`, `mockPortfolio.ts`, tests                                                |
| F Disconnect              | trunk         | 0           | no           | `useWalletLifecycle.ts`, `useWalletLifecycle.test.ts` (new)                                                                                                         |
| G Widget stale frame      | trunk         | 0           | **yes**      | `syncPortfolioWidget.ts`, `portfolioWidgetSync.test.ts`                                                                                                             |
| H Widget alert + navigate | trunk         | 0           | no           | `widgetBackgroundSync.ts`, `syncPositionWidgets.tsx`, tests                                                                                                         |
| J Hygiene tail            | trunk         | A through H | no           | `CHANGELOG.md`, `package.json`, `app.json`, test mirrors, `docs/wiki`, `alertStore.ts`, `usePoolOhlcv.ts`                                                           |

Independent and parallel from trunk: 0, then A, B, F, G, H all at once. C after B. D after B and C. E after D. J last.

Review gated set, four PRs that change what the user sees in a new way: C, D, E, G. Each waits for your review before merge.

## Decisions only you can make

1. **PR-E marker copy.** Proposed "3 of 5 pools updated" under the hero. Say if you want different words or placement.
2. **PR-E `positionCount`.** Proposed: counts every position including pools whose PnL failed, so the marker explains the gap. Alternative: count only resolved pools.
3. **PR-A model in repo.** Proposed: commit the TLA+ spec and config under `docs/model/` so the fix is auditable and the re-run is a box. Say no and it stays in `/tmp`.
4. **PR-J comment sweep.** Comment Sicko listed 250 deletable lines across 46 files. Proposed: do it in J as its own commit so blame stays clean on the fix commits. Say no and the per-PR `no-comments` pass covers only files each PR touches.

## PR-0 · Subtract. Landed in `chore/repo-cleanup`.

Done: dev reconciled with main and the Yonks identity kept, `pnpm-workspace.yaml` and `.opencode/` removed, the unreachable unregister and two commented-out blocks and the redundant `mountedRef` deleted, the lint warning and the duplicated API host fixed, `coverage/` and `ios/` ignored, `services` and `tokens` measured by coverage, three test files renamed to mirror their modules, changelog through 5.2.0, two AGENTS.md contradictions fixed, 245 comment lines removed, four unused devDependencies dropped.

## PR-A · Race guard

The wallet-change effect and `refresh` apply `loadPortfolio(...).then(applyPortfolioResult)` with no check that the wallet is still current. Four broken rules and three extra doors share this one cause.

- [ ] **Depends on.** PR-0.
- [ ] **Files.** `src/hooks/usePositionsPage.ts`, `src/__tests__/hooks/usePositionsPage.test.ts`, `docs/model/PositionsPage.tla` and `.cfg` (new, if you approve decision 3)
- [ ] **Data shape.** One integer. `const genRef = useRef(0)`. The wallet-change effect does `genRef.current++` at the top of every run and captures `const gen = genRef.current` before calling `loadPortfolio`. Every `.then` and `.catch` in that effect and in `refresh` starts with `if (gen !== genRef.current) return`. The disconnect branch runs inside the same effect so it increments too.
- [ ] **The one change.** A settle from a superseded load lands nowhere.
- [ ] **Result you see.** Switch wallets mid-load and the old wallet's positions never appear. The new wallet's failure shows the retry UI. Disconnect during a load and the late settle changes nothing.
- [ ] **Unit.** The four repros from the review and the statechart replay become tests. Each drives the hook through `renderHook` with deferred `loadPortfolio` promises and asserts observable state. (1a) A resolves after switch to B, `positions` is `[]`. (1b) then B rejects, `loadError` true and `positions` is `[]`. (2) A rejects after switch to B, `loadError` false. (disconnect) A resolves after disconnect, `positions` is `[]`.
- [ ] **Model.** Add `gen` to `PositionsPage.tla`. `Connect`, `Disconnect` increment it. Each `SettleX(w)` carries the `gen` it was started with and is enabled only when it equals the current `gen`. Re-run `statechart`. Pass: `NoWrongWallet`, `NoForeignError`, `ErrorWhenFailed` move to "Rules that hold". Only `NoSkeletonWhenSettled` still breaks, until PR-D.
- [ ] **Live.** Android dev client. Devtools network throttle to Slow 3G. Connect wallet A. Inside the load window, disconnect and connect B. Pass: B's screen shows only B's pool addresses, verified against the header and the first card's Meteora link. Then repeat with B's RPC failing. Pass: the retry UI appears, no A data anywhere.
- [ ] **Perf.** n/a: one integer compare per settle. No render or network path changes.

## PR-B · Token gap fill

`data.ts` treats a batch that returned fewer mints than it sent as success, caches it for 60s, and never runs the per-mint fallback because nothing threw. On the public RPC the batch returns null for wSOL while single `getAsset` resolves it.

- [ ] **Depends on.** PR-0.
- [ ] **Files.** `src/services/data.ts`, `src/__tests__/services/data.test.ts`, `src/__tests__/utils/dataFetching.test.ts`
- [ ] **Data shape.** Extract the per-mint `allSettled` loop currently inside the `catch` into a local `fetchEach(mints: string[]): Promise<Map<string, TokenInfo>>`. After the batch resolves, compute `gaps = missing.filter((m) => !fetched.has(m))`. If `gaps.length > 0`, `const filled = await fetchEach(gaps)` and merge. The `catch` keeps calling `fetchEach(missing)`.
- [ ] **The one change.** Every mint the batch did not return goes through the single-call path.
- [ ] **Result you see.** On the public RPC the list renders with the icons the single index knows. The permanent list skeleton is gone as long as one mint resolves.
- [ ] **Unit.** Mock `fetch`. (a) Batch returns `[null, assetB, null]`, single returns assets for A and C. Pass: `getPrices` returns 3, `getAsset` called exactly 2×, `getAssetBatch` 1×. (b) Batch returns `[null, null]`. Pass: `getAsset` called 2×. This is the old REPRO 2, now green. (c) Batch throws. Pass: existing test unchanged. (d) Batch returns everything. Pass: zero `getAsset` calls.
- [ ] **Live.** Android dev client with `EXPO_PUBLIC_RPC_URL` set to the public RPC and a wallet holding a SOL pair. Pass: the list renders, the summary is visible, at least one card shows a token icon. Before: skeleton forever (REPRO 2).
- [ ] **Perf.** Metric: token RPC calls per portfolio load. Probe: count `fetch` calls to the RPC by method in a unit run with N mints. Baseline on trunk: 1 batch call. After: 1 batch call plus G single calls where G is the batch's gap count. On a DAS RPC G is 0. Fail if G exceeds the gap count or any single call repeats a mint the batch returned.

## PR-C · Token parse

`fetchTokenFromRpc` casts the response `as TokenInfo`. The public RPC returns `token_info` without `price_info` and without `symbol`. The type says both exist. `computePositionViewData.ts:87` and `:190` dereference them inside `loadPortfolio`, so one unpriced mint rejects the whole portfolio.

- [ ] **Depends on.** PR-B (so each diff reads alone).
- [ ] **Files.** `src/tokens/index.ts`, `src/utils/positions/computePositionViewData.ts`, `src/components/positions/PositionHeader.tsx`, `src/services/solPrice.ts`, `src/services/mockPortfolio.ts`, `src/__tests__/utils/dataFetching.test.ts`, `src/__tests__/utils/computePositionViewData.test.ts`
- [ ] **Data shape.** `TokenInfo.price_info: { price_per_token: number | null; currency: string | null } | null`. Parse, do not cast: `symbol = token_info.symbol ?? content.metadata.symbol ?? ''`. `price_info = token_info.price_info ?? null`, and `price_per_token` set to null when absent or not finite. `PositionViewModel.totalValue`, `currentPrice`, `unrealizedFeesValue`, `claimedFeesValue` become `string | null`, null when either price is null. `PositionHeader` renders null as "—". `solPrice.ts` keeps its `?.`, now type-justified. Mock fixtures gain one token with `price_info: null`.
- [ ] **The one change.** The type tells the truth and the parse site is the only place that knows the wire shape.
- [ ] **Result you see.** A position in an unpriced pair shows "—" where the value was, with icons and fees intact. The portfolio loads.
- [ ] **Unit.** Fixture: the real public-RPC JSON for BONK and wSOL captured today (keep it in the test). Pass: `symbol` is `'Bonk'` and `'Wrapped SOL'`-equivalent from metadata, `price_info` is null. VM with one null price. Pass: `totalValue` null, no throw, `inRange` still computed. VM with both prices. Pass: unchanged values from the existing hand-derived tests.
- [ ] **Live.** Android dev client, public RPC, same wallet as PR-B. Pass: every card renders, "—" appears where the RPC has no price, no error state.
- [ ] **Perf.** n/a: same calls, one `??` per field.
- [ ] **Review.** Gated. The "—" value is a new visual state.

## PR-D · Token readiness tri-state

`tokenDataReady: boolean` conflates "fetch in progress" with "fetch failed". `PositionsList.tsx:97` and `PositionCard.tsx:37` render the failure as a skeleton with no exit. This is the statechart's `NoSkeletonWhenSettled`.

- [ ] **Depends on.** PR-B, PR-C.
- [ ] **Files.** `src/services/positionPipeline.ts`, `src/hooks/usePositionsPage.ts`, `src/components/positions/PositionsList.tsx`, `PositionCard.tsx`, `PositionsErrorState.tsx`, `src/app/index.tsx`, `src/__tests__/hooks/usePositionsPage.test.ts`, `positionPipeline.test.ts`
- [ ] **Data shape.** `export type LoadStatus = 'loading' | 'ready' | 'failed'`. `PortfolioResult.tokens: LoadStatus`, `failed` when mints were requested and zero resolved, `ready` otherwise. `PositionsPageResult.tokenStatus: LoadStatus` replaces `tokenDataReady`. `app/index.tsx` calls `markInteractive` on `ready` or `failed`. `PositionsList`: `failed` with zero positions renders the existing error state. `ready` or `failed` with positions renders the list. `PositionCard` with both tokens null renders a compact retry card, reusing `PositionsErrorState` with a `compact` prop. Delete `tokenDataReady` and its `eslint-disable` in one wave. Derive the "wallet ready with no address" state during render instead of setting it in an effect.
- [ ] **The one change.** Failure is a state with a way out, not a skeleton.
- [ ] **Result you see.** A token fetch that fails for every mint shows the retry UI. A single card whose tokens both failed shows a retry card. Nothing spins forever.
- [ ] **Unit.** The statechart path 1 repro. Pass: `tokenStatus` is `failed`, `loading` false, the list renders the retry card and `refresh` is wired to it. Pipeline: all mints unresolved. Pass: `tokens: 'failed'`. Some resolved. Pass: `'ready'`.
- [ ] **Model.** Update `Screen` in `PositionsPage.tla` to the tri-state. Re-run. Pass: `NoSkeletonWhenSettled` moves to "Rules that hold". All four rules hold.
- [ ] **Live.** Android dev client. Point `EXPO_PUBLIC_RPC_URL` at a host that answers `getAsset` with a JSON-RPC error (any non-DAS RPC). Pass: the retry card appears, tapping it hits the network again (verify in devtools), not the 60s batch cache, because per-mint failures are never cached.
- [ ] **Perf.** n/a: one string field instead of one boolean.
- [ ] **Review.** Gated. New card state.

## PR-E · PnL partial, and no $200

`computeSummary` aggregates whichever pools' PnL succeeded, sets `hasPnLData: true`, and `positionCount` counts every position. `PortfolioSummary` renders one confident number. `pnlAggregation.ts:48` and `:93` fall back to `balances / 200` when `balancesSol` is null, in two copies.

- [ ] **Depends on.** PR-D.
- [ ] **Files.** `src/services/positionPipeline.ts`, `src/utils/positions/pnlAggregation.ts`, `src/hooks/usePositionsPage.ts`, `src/components/positions/PortfolioSummary.tsx`, `src/services/mockPortfolio.ts`, `src/__tests__/services/positionPipeline.test.ts`, `src/__tests__/utils/pnlAggregation.test.ts`
- [ ] **Data shape.** `PortfolioResult.pnl: { status: 'ready' | 'partial' | 'failed'; poolsResolved: number; poolsTotal: number }` replaces `hasPnLData`. `summary` is non-null when status is not `failed`. `PortfolioSummary` shows the skeleton only while loading, and a muted line "N of M pools updated" when partial. `computePoolPnLSummary(positions, solUsdPrice: number | null)`: when `balancesSol` is null, use `balances / solUsdPrice` when the price is non-null, otherwise contribute 0 to value and return `valueUnknown: number` counting such positions. Delete both `/ 200` lines and the duplicated `posValueSol` block (extract one helper). The pipeline calls `getCurrentSolUsdPrice()` once and exposes `solUsdPrice` on `PortfolioResult`. The hook reads it from there and stops fetching it separately. Both calls hit the same 60s cache, so no extra network.
- [ ] **The one change.** The summary says what it does not know.
- [ ] **Result you see.** One pool's PnL failing leaves the summary on screen with "4 of 5 pools updated". No hardcoded exchange rate anywhere.
- [ ] **Unit.** Pipeline, two pools, one PnL rejecting. Pass: `pnl.status` `partial`, `poolsResolved` 1, `poolsTotal` 2, `summary` non-null. All rejecting. Pass: `failed`, `summary` null. `pnlAggregation`: `balancesSol` null, `balances` 100, `solUsdPrice` 250. Pass: value 0.4 SOL. `solUsdPrice` null. Pass: value 0, `valueUnknown` 1. Existing net-cost-basis tests unchanged.
- [ ] **Live.** Web preview in mock mode with a partial fixture. Pass: screenshot shows the marker under the hero, `scripts/palette-check.py` passes. Android: load with network, then airplane mode, pull to refresh. Pass: summary keeps its numbers with "Updating…", no skeleton.
- [ ] **Perf.** n/a: one cached lookup.
- [ ] **Review.** Gated. New copy and placement. See decisions 1 and 2.

## PR-F · Disconnect clears stored state first

`useWalletLifecycle.ts:87-96` awaits `disconnect()` before clearing the stored wallet address and range state, with no try. `app/index.tsx:89` passes it straight to `onPress`.

- [ ] **Depends on.** PR-0.
- [ ] **Files.** `src/hooks/useWalletLifecycle.ts`, `src/__tests__/hooks/useWalletLifecycle.test.ts` (new)
- [ ] **The one change.** Read the stored address, clear stored address and range state, then `await disconnect()` inside try/catch with `console.error`. The handler never rejects.
- [ ] **Result you see.** After a disconnect that fails at the provider, the widget stops showing the disconnected wallet on its next sync.
- [ ] **Unit.** Mock `disconnect` to reject. Pass: `getStoredWalletAddress()` undefined, `clearRangeState` called once with the old address, the returned promise resolves.
- [ ] **Live.** Android, connect, add the Portfolio widget, let it load, disconnect. Pass: within one sync the widget shows the signed-out frame.
- [ ] **Perf.** n/a.

## PR-G · Portfolio widget keeps the last good frame

`syncPortfolioWidget.ts:95-99` draws the error card on any fetch failure even though `saveSummary` at `:89` left a valid summary for this wallet in the cache. The sibling Position widget does this right at `syncPositionWidgets.ts:143-152`.

- [ ] **Depends on.** PR-0.
- [ ] **Files.** `src/widgets/syncPortfolioWidget.ts`, `src/__tests__/widgets/portfolioWidgetSync.test.ts`
- [ ] **The one change.** In the catch, read the cached summary. If it exists and belongs to this wallet, `render(buildRefreshingWidget(cached))` with the footer "Could not update. Tap Refresh to retry." (same string as the sibling). Otherwise the error card as today.
- [ ] **Result you see.** A transient failure no longer wipes good numbers off the home screen.
- [ ] **Unit.** Fetch rejects with a cached summary for this wallet. Pass: rendered tree contains the cached values and the footer, not "Failed to load". No cache. Pass: error card. Cached summary for another wallet. Pass: error card.
- [ ] **Live.** Android, Portfolio widget on the home screen, good load, then airplane mode, then foreground the app. Pass: widget shows the previous numbers and the footer. Wait 30 min in airplane mode. Pass: still the previous numbers.
- [ ] **Perf.** n/a.
- [ ] **Review.** Gated. New widget footer.

## PR-H · Widget alert check runs regardless. Navigate guarded.

`widgetBackgroundSync.ts:26-27` returns `Failed` before the alert block when either widget sync fails. `syncPositionWidgets.tsx:160-179` is the only entry in the layer with no try/catch.

- [ ] **Depends on.** PR-0.
- [ ] **Files.** `src/tasks/widgetBackgroundSync.ts`, `src/widgets/syncPositionWidgets.tsx`, `src/__tests__/widgets/portfolioWidgetSync.test.tsx`
- [ ] **The one change.** Run the alert block after the sync regardless of its result, then return `Failed` only if the sync failed. Wrap the body of `navigatePositionWidget` in try/catch, log, return.
- [ ] **Result you see.** Out-of-range alerts still fire when the Portfolio widget's fetch hiccuped. A tap on Prev/Next never throws inside the headless task.
- [ ] **Unit.** Sync returns `'failed'`. Pass: the alert detect function was still called. `requestWidgetUpdateById` throws inside navigate. Pass: the call resolves, no unhandled rejection.
- [ ] **Live.** Android, Portfolio widget only, Positions widget removed, airplane mode, force the task with `adb shell cmd jobscheduler run -f dev.nullphase.yonks <jobId>` or wait for the tick. Pass: `adb logcat` shows the alert-check log line after the fetch-failure line.
- [ ] **Perf.** n/a.

## PR-J · Hygiene tail

Lands last. Only the items that change runtime behaviour remain, so they stay out of the no-behavior cleanup.

- [ ] **Depends on.** A through H merged.
- [ ] **Files.** `src/stores/alertStore.ts`, `src/services/dlmmApi.ts`, `src/tokens/index.ts`, `src/config/connection.ts`
- [ ] **The one change.** `setRangeState` parses inside try like its two siblings. `requestJson` wraps `response.json()` so a non-JSON body is a `DlmmApiError`. `env.rpcUrl || ''` routes through `getSharedConnection`'s guard so a missing URL fails once with the clear message.
- [ ] **Result you see.** Same app. A corrupt alert store no longer throws the background task. An HTML error page from the API is a typed error, not a SyntaxError.
- [ ] **Unit.** Suite green. One test per change.
- [ ] **Live.** n/a.
- [ ] **Perf.** n/a.

## What stays unproven after all boxes

- Partial PnL on a real device. Needs one Meteora path to fail while another succeeds. The mock fixture covers the render, the pipeline test covers the state, the device does not.
- Disconnect followed by a late settle, live. Timing-dependent. The unit repro and the model cover it.
- The tri-state shape in D and E. I did not run `architect` because the statechart already fixed the required states. Say the word and it runs before D starts.

## Principles that shaped this plan

- **Sequence Work into Verifiable Units.** Ten PRs, each ending in a box. The failing test is written before each fix. PR-0 subtracts before PR-C through E reshape.
- **Subtract Before You Add.** Dead code, the zod corpse and the coverage gap leave in PR-0 so the tri-state lands on a smaller base.
- **Foundational Thinking.** Data shape named per PR before any logic. PR-B's shape changed because a run showed the batch is partial, not empty.
- **Model the Domain.** Two booleans become one `LoadStatus`. The `$200` fallback becomes a passed-in price.
- **Redesign From First Principles.** PR-C redesigns `TokenInfo` as if "the RPC may have no price" had been a day-one fact, and propagates to every consumer in one PR.
- **Migrate Callers Then Delete.** `tokenDataReady` and `hasPnLData` are deleted in the same PR that introduces their replacements.
- **Boundary Discipline.** PR-C parses at `tokens/index.ts` instead of adding null checks to consumers. PR-J routes the RPC URL through the one guard.
- **Laziness Protocol.** PR-A is four lines. PR-B reuses the existing per-mint loop. No new layers. `architect` skipped where the model already fixed the shape.
- **Experience First.** A retry beats a skeleton. A "4 of 5 pools" line beats a confidently wrong number. A stale widget frame with a footnote beats an error card.
- **Prove It Works.** Two RPC measurements today changed PR-B's and PR-C's shape. Every live box names the device, the scenario and the pass predicate.
