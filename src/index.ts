export { fetchCrossExchangeSpreads } from './spreads.js';
export {
  fetchSpreadWatchlist,
  formatWatchlist,
  normaliseWatchlist,
  type FetchWatchlistOptions,
  type SpreadWatchlist,
  type WatchlistEntry,
  type WatchlistPair,
  type WatchlistSort,
} from './watchlist.js';
export { formatSpreadsCsv } from './csv.js';
export { fetchExchangeBook, resetExchangeClients } from './exchanges.js';
export { formatTable } from './format.js';
export {
  computeCrossVenueQuotes,
  computeVenueSpreadStats,
  rankVenuesByLiquidity,
  summariseMultiSnapshotHistory,
  type CrossVenueQuoteAnalysis,
  type CrossVenueQuoteOptions,
  type ExchangeHistoryStats,
  type PairwiseVenueDelta,
  type RankedVenue,
  type SpreadHistorySummary,
  type VenueSpreadStats,
} from './analytics.js';
export {
  ALL_EXCHANGES,
  type BookSnapshot,
  type CrossExchangeSummary,
  type ExchangeError,
  type ExchangeId,
  type FetchRequestOptions,
  type FetchSpreadOptions,
  type PriceLevel,
} from './types.js';
export {
  DEFAULT_DEPTH,
  DEFAULT_TIMEOUT_MS,
  MAX_DEPTH,
  MAX_TIMEOUT_MS,
  MIN_TIMEOUT_MS,
  ValidationError,
  isExchangeId,
  normaliseBase,
  normaliseQuote,
  parseExchangeList,
  validateDepth,
  validateExchanges,
  validateTimeoutMs,
} from './validation.js';
