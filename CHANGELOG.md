# Changelog

All notable changes to **Yonks** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [5.2.0] - 2026-10-13

### Added

- Each position card links to its pool on Meteora.
- `verify-yonks` skill for headless UI checks of the web preview.

### Changed

- Token prices load in one `getAssetBatch` request, on-chain positions are cached for 60s, and per-pool PnL loads in parallel.

### Fixed

- Every network call has a hard 15s deadline on Hermes.
- Per-mint fallback when the batch token request fails.
- A failed load shows a retry state instead of a permanent skeleton.
- Losses keep their minus sign in formatted output.

## [5.1.19] - 2026-09-21

### Changed

- Foreground refresh and a shared portfolio-result handler in `usePositionsPage`.

## [5.1.18] - 2026-09-21

### Added

- Last-updated time under the portfolio summary.

## [5.1.17] - 2026-09-16

### Fixed

- Liquidity graph stays visible on short widgets.

## [5.1.16] - 2026-09-16

### Added

- Price chart timeframe selector.
- OpenWiki evidence index and a scheduled workflow to regenerate it.

### Changed

- Android CI no longer installs the deprecated SDK tools package.

## [5.1.15] - 2026-09-13

### Fixed

- Reverts the 5.1.14 widget resize. Behaviour matches 5.1.13.

## [5.1.14] - 2026-09-13

### Added

- Positions widget resizes within a fixed 4-column band, with tests for compact and micro content tiers. Reverted in 5.1.15.

## [5.1.13] - 2026-09-12

### Changed

- Config fixes reported by `expo doctor`.

## [5.1.12] - 2026-09-10

### Changed

- Dashed active-bin marker in liquidity charts.

## [5.1.11] - 2026-09-09

### Fixed

- String-valued API uPnL is normalised before display.

## [5.1.10] - 2026-09-09

### Fixed

- uPnL fetching restored on the widget, graph height reduced.

## [5.1.9] - 2026-09-09

### Added

- Position liquidity home-screen widget with wallet-safe sync.

## [5.1.8] - 2026-09-09

### Fixed

- Liquidity shape is downsampled by peak bin per bucket, not by sum.

## [5.1.7] - 2026-09-08

### Added

- Active-bin highlight slides between bins.
- Silent 60s auto-refresh.

## [5.1.6] - 2026-09-08

### Fixed

- Widget "deposited" is derived as net cost basis, deposits minus withdrawals, not gross deposits.

## [5.1.5] - 2026-09-08

### Changed

- Liquidity bar chart is capped at 100 SVG rects.

## [5.1.4] - 2026-09-08

### Fixed

- Cache invalidation now detaches pending requests so late responses cannot
  restore stale data, overwrite explicit writes, or disrupt newer requests.
- Successful null cache results are retained for their TTL, and entries expire
  at the exact deadline, including a zero TTL.
- Position PnL now loads all pages before caching and aggregation, including
  positions that were previously omitted after the first page.
- Widget summaries reject incomplete results when the pagination limit is
  reached, using the existing error path instead of displaying partial rollups.

### Changed

- Shared cache freshness and API pagination rules simplify future data queries.
- Price chart renders OHLC candlesticks instead of a close-price polyline. Up candles use `app-primary`, down candles `app-negative`.
- `devMock` builds synthesize deterministic candles per mock pool (`src/services/mockOhlcv.ts`), so the price chart renders without RPC.
- The chart's measuring `View` mounts unconditionally. RN Web never fires `onLayout` for a `View` that gains the prop after mount.
- Pipeline tests exercise the real API client with fixture HTTP responses;
  the suite now contains 181 passing tests.
- Added the [codebase improvement report](docs/wiki/guides/Codebase%20Improvement%20Report%202026-09-08.md)
  with the before/after comparison, validation, and remaining limitations.

## [5.1.0] - 2026-09-03

### Added

- **EAS Observe telemetry** — startup metrics (cold/warm launch, TTR,
  TTI) and per-route navigation timings from Android builds, plus the
  launch-window network rollup and unhandled JS errors recorded as
  `exception` events. TTI fires when the positions skeleton resolves;
  the `expo-router` integration tags events with route patterns.
  Native only — web resolves a no-op seam (`src/observe/`), so no
  observe code ships to the browser.
- **User-defined Observe events** — `wallet.connect` (success +
  duration), `wallet.disconnect`, and `positions.refreshed` (duration
  - position count) for product-moment analytics.
- **Positions error boundary** — render-phase errors in the positions
  list are recorded with their component stack and replaced by a
  retryable error state (`PositionsErrorState`).
- **Vitest alias for `expo-observe`** — resolves to the web no-op stub
  so instrumented hooks stay importable in the Node test environment.

## [5.0.4] - 2026-09-03

### Added

- **Segmented control motion** — the selected state is now a sliding
  indicator pill (stiff, nearly critically damped spring — fast
  arrival, one whisper of overshoot) with a 130 ms label-color
  crossfade, on both the chart-mode (Liquidity/Price) and currency
  (SOL/USD) toggles. Honors the OS reduce-motion setting; works in
  both fill and inline variants; no new dependencies.

## [5.0.3] - 2026-09-03

### Added

- **Design-system codification** — shape tiers (control / card / tile /
  track / chip / micro) and a single state-layer press rule
  (`active:opacity-80`) documented in DESIGN.md; applied to the three
  pressables that lacked feedback.
- **agent-browser web observation loop** — headless UI verification
  from the Pi without Playwright (drives the real dev server; theme
  and wallet states via snapshot + clicks). Token-vs-pixels audit
  survives as `scripts/palette-check.py` (pure pillow, auto theme
  detection). Playwright dependency and its 984 MB browser cache
  dropped.

### Fixed

- **Light theme AA contrast** — primary `#6b8f71→#5a7a60`, secondary
  `#c07a3e→#a5652f`, muted `#999999→#737373`; new paired on-dim text
  tokens (`-dim-text`) so badge and segment text stops borrowing
  full-strength accents.
- **Light dev-mode banner failed AA** (3.73:1 after the copper
  darkening) — hardcoded hex replaced by `app-on-secondary`; white on
  copper is 4.66:1. DESIGN.md's hardcoded-hex exception retired.
- **Dark theme missing `--color-app-primary-dim-text`** — IN RANGE
  badges and selected segments fell back to inherited color; now
  resolve to sage `#8FA893` (5.09:1).
- FontPicker checkmark uses `app-on-primary` instead of borrowing the
  screen background color.

## [5.0.2] - 2026-09-02

### Added

- **Web mock preview** — run the full app UI in a browser from the Pi
  (`bun run web`) using dev-mock data, for layout iteration without an
  emulator. Web auto-enables mock mode; native-only seams (polyfills,
  wallet adapter, widget sync) are stubbed via `.web.*` platform files.
- Vendored Expo agent skills (`.agents/skills`, `.pi/skills` symlinks,
  `skills-lock.json`).

### Changed

- **Bumped Expo SDK 57 patch to 57.0.18** (from 57.0.2) — fixes the
  Hermes V1 memory regression affecting `react-native-reanimated` /
  `react-native-worklets`; includes react-native 0.86.3 and
  SDK-aligned package bumps.

### Fixed

- Solana `Connection` is now created lazily — a missing
  `EXPO_PUBLIC_RPC_URL` fails only when fetching, with an actionable
  error, instead of crashing the position pipeline at render.

## [5.0.0] - 2026-07-03

First **stable** release. This version promotes the accumulated work from the
4.x beta line to a stable `5.0.0`, built on Expo SDK 57 (React Native 0.86).

### Added

- **Home-screen widget** — a "Yonks Portfolio" Android widget summarizing
  portfolio PnL, themed into the design system with optimistic refresh feedback.
- **Design system** — unified color/typography/spacing tokens and a new "Readout"
  hero on the portfolio screen.
- **In-card price chart** — display-only OHLCV sparkline on each position card.
- **Out-of-range alerts** — push notifications when a position leaves the active
  bin range, with a per-wallet transition detector, a settings bottom-sheet, and
  an alerts on/off preference.
- **SOL/USD display toggle** — switch portfolio and per-position figures between
  SOL and USD (`displayCurrency` setting).
- **24H fees/TVL** — replaced the 24h APR metric with explicit 24H fees and TVL,
  shown in its own summary band.
- **Pull-to-refresh** on the empty state, with the summary moved to the list
  header.
- **Dev mock mode** for position/UI testing without a live wallet.
- `.env.example` to streamline onboarding.
- Terms of use.

### Changed

- **Upgraded to Expo SDK 57 / React Native 0.86** (React 19).
- **Migrated list rendering** from `@shopify/flash-list` to `@legendapp/list`.
- **Switched code formatter** from Prettier to **oxfmt**.
- **Settled on bun** as the package manager (`bun.lock`).
- Reconciled the ubiquitous language with the codebase; renamed `walletResolved`
  to `walletReady`.
- Bumped CI actions to Node 24-compatible majors.

### Fixed

- Fee overflow in the position card (and aligned the skeleton to the card layout).
- Deposited value was reported gross instead of net (now subtracts withdrawals).
- 24H fees/TVL values were 100× too high.
- Out-of-range alert state is now cleared on wallet disconnect.
- Raised the Gradle heap to stop `compileReleaseArtProfile` OOM on release builds.
- Pinned `@solana/web3.js` to v1 to match Anchor/Meteora DLMM, resolving a
  `Connection` type mismatch.
- Corrected Markdown heading hierarchy and casing in the terms of use.

### Removed

- Dead formatter helpers and their tests, plus the unused `hasAnyPnLData` helper.
- Orphaned historical-price fetcher modules and the unused historical
  `PriceService`.
- Unused OHLCV/PYTH cache TTL constants.

[5.0.0]: https://github.com/qapquiz/yonksdotsol/releases/tag/v5.0.0
