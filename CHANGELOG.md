# Changelog

All notable changes to this project are documented in this file.

## Unreleased

- Add `--pairs` and `fetchSpreadWatchlist` to monitor up to 20 pairs across all 10 active Siebly SDKs, with mixed quote assets, bounded concurrency, and sorting.
- Add `--csv` and `formatSpreadsCsv`, plus `--output` to append snapshots to CSV or JSONL files, including in watch mode.
- Preserve base assets such as FDUSD, TUSD, USDT, and PERP instead of stripping their endings as quote suffixes.
- Show readable exchange error messages and report missing KuCoin orderbooks clearly.

## 0.2.0 - 2026-12-22

- Add zero-network `crypto-spread-monitor/analytics` subpath (also re-exported from the root entrypoint) with `computeVenueSpreadStats`, `rankVenuesByLiquidity`, `computeCrossVenueQuotes`, and `summariseMultiSnapshotHistory`.
- Add deterministic `node:test` unit suite (`npm test`) wired into `prepublishOnly` and Node 20/22 CI.
- Extend `npm run smoke` to validate live mainnet analytics calculations across Hyperliquid, OKX, and Kraken.

## 0.1.1 - 2026-12-21

- Reuse Siebly SDK response types directly in each exchange adapter instead of re-declaring orderbook shapes.
- Reuse SDK clients lazily across requests through an internal client cache, with a new `resetExchangeClients()` export.
- Add per-exchange `timeoutMs` and `AbortSignal` support to `fetchCrossExchangeSpreads` and `fetchExchangeBook`.
- Add strict input validation and case-insensitive exchange deduplication in `src/validation.ts`.
- Record per-exchange request latency in each snapshot as `latencyMs`.
- Harden CLI argument parsing: add `-v`/`--version` and `--timeout`, support `--flag=value`, reject unknown flags, missing values, and invalid values with exit code 2, and guard the entrypoint with `realpathSync` so importing the CLI module never runs it.
- Exit with code 1 when every selected exchange fails.
- Add a live mainnet smoke check (`npm run smoke`) covering Hyperliquid, OKX, and Kraken.
- Add `SECURITY.md`, `CONTRIBUTING.md`, and this changelog, and expand the README to cover all 10 active Siebly SDKs.
- Include `README.md`, `LICENSE`, `CHANGELOG.md`, `SECURITY.md`, and `CONTRIBUTING.md` in the npm package, and run typecheck and build before publishing.
- Declare Node.js 20 or newer as the supported runtime.

## 0.1.0 - 2026-12-20

- Initial release: cross-exchange orderbook spread and depth monitor across Hyperliquid and 9 major exchanges.
