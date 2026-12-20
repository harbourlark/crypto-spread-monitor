export const ALL_EXCHANGES = [
  'hyperliquid',
  'binance',
  'bybit',
  'okx',
  'bitget',
  'kucoin',
  'gateio',
  'coinbase',
  'kraken',
  'htx',
] as const;

export type ExchangeId = (typeof ALL_EXCHANGES)[number];

export interface PriceLevel {
  price: number;
  size: number;
}

export interface BookSnapshot {
  exchange: ExchangeId;
  symbol: string;
  timestamp: number;
  bestBid: number;
  bestAsk: number;
  midPrice: number;
  spreadUsd: number;
  spreadBps: number;
  topDepthBidUsd: number;
  topDepthAskUsd: number;
  levels: number;
}

export interface ExchangeError {
  exchange: ExchangeId;
  error: string;
}

export interface CrossExchangeSummary {
  base: string;
  quote: string;
  fetchedAt: string;
  snapshots: BookSnapshot[];
  errors: ExchangeError[];
  cheapestAsk?: BookSnapshot;
  highestBid?: BookSnapshot;
  crossSpreadUsd?: number;
  crossSpreadBps?: number;
}

export interface FetchSpreadOptions {
  base: string;
  quote?: string;
  depth?: number;
  exchanges?: ExchangeId[];
}
