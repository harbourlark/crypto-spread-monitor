import { RestClient as HyperliquidClient, type OrderBookLevel as HyperliquidLevel } from '@siebly/hyperliquid-api';
import { MainClient as BinanceClient, type OrderBookRow as BinanceRow } from 'binance';
import { RestClientV5 as BybitClient, type OrderbookLevelV5 as BybitLevel } from 'bybit-api';
import { RestClient as OkxClient, type OrderBook as OkxOrderBook } from 'okx-api';
import { RestClientV2 as BitgetClient, type SpotOrderBookDepthV2 as BitgetDepth } from 'bitget-api';
import { SpotClient as KucoinSpotClient, type OrderBookLevel as KucoinBook } from 'kucoin-api';
import { RestClient as GateClient, type SpotOrderBook as GateSpotBook } from 'gateio-api';
import { CBAdvancedTradeClient as CoinbaseClient } from 'coinbase-api';
import { SpotClient as KrakenSpotClient, type SpotOrderBookEntry as KrakenEntry } from '@siebly/kraken-api';
import { SpotClient as HtxSpotClient, type SpotDepth as HtxDepth } from '@siebly/htx-api';

import type {
  BookSnapshot,
  ExchangeId,
  FetchRequestOptions,
  PriceLevel,
} from './types.js';
import { normaliseBase, normaliseQuote, validateDepth } from './validation.js';

interface ClientCache {
  hyperliquid?: HyperliquidClient;
  binance?: BinanceClient;
  bybit?: BybitClient;
  okx?: OkxClient;
  bitget?: BitgetClient;
  kucoin?: KucoinSpotClient;
  gateio?: GateClient;
  coinbase?: CoinbaseClient;
  kraken?: KrakenSpotClient;
  htx?: HtxSpotClient;
}

/** Lazily created SDK clients, reused across calls (useful for --watch and library loops). */
const clients: ClientCache = {};

/** Drops all cached SDK clients so the next request creates fresh ones. */
export function resetExchangeClients(): void {
  delete clients.hyperliquid;
  delete clients.binance;
  delete clients.bybit;
  delete clients.okx;
  delete clients.bitget;
  delete clients.kucoin;
  delete clients.gateio;
  delete clients.coinbase;
  delete clients.kraken;
  delete clients.htx;
}

/** The pricebook type is not re-exported by coinbase-api, so derive it from the public client method. */
type CoinbasePricebook = Awaited<ReturnType<CoinbaseClient['getPublicProductBook']>>['pricebook'];

type TupleLevel = readonly [string | number, string | number, ...(string | number)[]];

function fromTuples(rows: readonly TupleLevel[]): PriceLevel[] {
  return rows.map((row) => ({ price: Number(row[0]), size: Number(row[1]) }));
}

function fromHyperliquid(rows: readonly HyperliquidLevel[]): PriceLevel[] {
  return rows.map((l) => ({ price: Number(l.px), size: Number(l.sz) }));
}

function fromCoinbase(rows: CoinbasePricebook['bids']): PriceLevel[] {
  return rows.map((l) => ({ price: Number(l.price), size: Number(l.size) }));
}

interface RawBook {
  symbol: string;
  bids: PriceLevel[];
  asks: PriceLevel[];
}

function buildSnapshot(exchange: ExchangeId, book: RawBook, depth: number, latencyMs: number): BookSnapshot {
  const topBids = book.bids
    .filter((l) => Number.isFinite(l.price) && Number.isFinite(l.size) && l.price > 0 && l.size > 0)
    .slice(0, depth);
  const topAsks = book.asks
    .filter((l) => Number.isFinite(l.price) && Number.isFinite(l.size) && l.price > 0 && l.size > 0)
    .slice(0, depth);

  if (topBids.length === 0 || topAsks.length === 0) {
    throw new Error(`Empty orderbook for ${book.symbol} on ${exchange}`);
  }

  const bestBid = topBids[0].price;
  const bestAsk = topAsks[0].price;
  const midPrice = (bestBid + bestAsk) / 2;
  const spreadUsd = bestAsk - bestBid;
  const spreadBps = midPrice > 0 ? (spreadUsd / midPrice) * 10_000 : 0;
  const topDepthBidUsd = topBids.reduce((sum, l) => sum + l.price * l.size, 0);
  const topDepthAskUsd = topAsks.reduce((sum, l) => sum + l.price * l.size, 0);

  return {
    exchange,
    symbol: book.symbol,
    timestamp: Date.now(),
    latencyMs,
    bestBid,
    bestAsk,
    midPrice,
    spreadUsd,
    spreadBps,
    topDepthBidUsd,
    topDepthAskUsd,
    levels: Math.min(topBids.length, topAsks.length),
  };
}

async function fetchHyperliquid(base: string): Promise<RawBook> {
  const client = (clients.hyperliquid ??= new HyperliquidClient());
  const book = await client.getOrderBook({ coin: base });
  if (!book) {
    throw new Error(`No orderbook returned for ${base} on Hyperliquid`);
  }
  const [bids, asks] = book.levels;
  return { symbol: `${base}-PERP`, bids: fromHyperliquid(bids), asks: fromHyperliquid(asks) };
}

async function fetchBinance(base: string, quote: string, depth: number): Promise<RawBook> {
  const client = (clients.binance ??= new BinanceClient());
  const symbol = `${base}${quote}`;
  const book = await client.getOrderBook({ symbol, limit: Math.max(depth, 5) });
  const bids: BinanceRow[] = book.bids;
  const asks: BinanceRow[] = book.asks;
  return { symbol, bids: fromTuples(bids), asks: fromTuples(asks) };
}

async function fetchBybit(base: string, quote: string, depth: number): Promise<RawBook> {
  const client = (clients.bybit ??= new BybitClient());
  const symbol = `${base}${quote}`;
  const res = await client.getOrderbook({ category: 'spot', symbol, limit: Math.max(depth, 5) });
  if (res.retCode !== 0) {
    throw new Error(`Bybit error ${res.retCode}: ${res.retMsg}`);
  }
  const bids: BybitLevel[] = res.result.b;
  const asks: BybitLevel[] = res.result.a;
  return { symbol, bids: fromTuples(bids), asks: fromTuples(asks) };
}

async function fetchOkx(base: string, quote: string, depth: number): Promise<RawBook> {
  const client = (clients.okx ??= new OkxClient());
  const instId = `${base}-${quote}`;
  const rows: OkxOrderBook[] = await client.getOrderBook({ instId, sz: String(Math.max(depth, 5)) });
  const book = rows[0];
  if (!book) {
    throw new Error(`No orderbook returned for ${instId} on OKX`);
  }
  return { symbol: instId, bids: fromTuples(book.bids), asks: fromTuples(book.asks) };
}

async function fetchBitget(base: string, quote: string, depth: number): Promise<RawBook> {
  const client = (clients.bitget ??= new BitgetClient());
  const symbol = `${base}${quote}`;
  const res = await client.getSpotOrderBookDepth({ symbol, limit: String(Math.max(depth, 5)) });
  const book: BitgetDepth = res.data;
  return { symbol, bids: fromTuples(book.bids), asks: fromTuples(book.asks) };
}

async function fetchKucoin(base: string, quote: string): Promise<RawBook> {
  const client = (clients.kucoin ??= new KucoinSpotClient());
  const symbol = `${base}-${quote}`;
  const res = await client.getOrderBookLevel20({ symbol });
  const book: KucoinBook | null = res.data;
  if (!book) {
    throw new Error(`No orderbook returned for ${symbol} on KuCoin`);
  }
  return { symbol, bids: fromTuples(book.bids), asks: fromTuples(book.asks) };
}

async function fetchGateio(base: string, quote: string, depth: number): Promise<RawBook> {
  const client = (clients.gateio ??= new GateClient());
  const pair = `${base}_${quote}`;
  const book: GateSpotBook = await client.getSpotOrderBook({ currency_pair: pair, limit: Math.max(depth, 5) });
  return { symbol: pair, bids: fromTuples(book.bids), asks: fromTuples(book.asks) };
}

async function fetchCoinbase(base: string, quote: string, depth: number): Promise<RawBook> {
  const client = (clients.coinbase ??= new CoinbaseClient());
  const productId = `${base}-${quote === 'USDT' ? 'USD' : quote}`;
  const res = await client.getPublicProductBook({ product_id: productId, limit: Math.max(depth, 5) });
  const book = res.pricebook;
  return { symbol: productId, bids: fromCoinbase(book.bids), asks: fromCoinbase(book.asks) };
}

async function fetchKraken(base: string, quote: string, depth: number): Promise<RawBook> {
  const client = (clients.kraken ??= new KrakenSpotClient());
  const pair = `${base}${quote === 'USDT' ? 'USD' : quote}`;
  const res = await client.getOrderBook({ pair, count: Math.max(depth, 5) });
  const bookKey = Object.keys(res.result)[0];
  if (!bookKey) {
    throw new Error(`No orderbook returned for ${pair} on Kraken`);
  }
  const book = res.result[bookKey];
  const bids: KrakenEntry[] = book.bids;
  const asks: KrakenEntry[] = book.asks;
  return { symbol: bookKey, bids: fromTuples(bids), asks: fromTuples(asks) };
}

async function fetchHtx(base: string, quote: string): Promise<RawBook> {
  const client = (clients.htx ??= new HtxSpotClient());
  const symbol = `${base}${quote}`.toLowerCase();
  const res = await client.getMarketDepth({ symbol, type: 'step0', depth: 20 });
  const book: HtxDepth | undefined = res.tick;
  if (!book) {
    throw new Error(`No orderbook returned for ${symbol} on HTX`);
  }
  return { symbol: symbol.toUpperCase(), bids: fromTuples(book.bids), asks: fromTuples(book.asks) };
}

function fetchRawBook(exchange: ExchangeId, base: string, quote: string, depth: number): Promise<RawBook> {
  switch (exchange) {
    case 'hyperliquid':
      return fetchHyperliquid(base);
    case 'binance':
      return fetchBinance(base, quote, depth);
    case 'bybit':
      return fetchBybit(base, quote, depth);
    case 'okx':
      return fetchOkx(base, quote, depth);
    case 'bitget':
      return fetchBitget(base, quote, depth);
    case 'kucoin':
      return fetchKucoin(base, quote);
    case 'gateio':
      return fetchGateio(base, quote, depth);
    case 'coinbase':
      return fetchCoinbase(base, quote, depth);
    case 'kraken':
      return fetchKraken(base, quote, depth);
    case 'htx':
      return fetchHtx(base, quote);
    default: {
      const exhaustive: never = exchange;
      return Promise.reject(new Error(`Unsupported exchange: ${String(exhaustive)}`));
    }
  }
}

/**
 * Races a request against a timeout and an optional AbortSignal.
 * The underlying SDK request keeps running until it settles, but its result is ignored.
 */
export function withTimeoutAndAbort<T>(
  request: Promise<T>,
  timeoutMs: number,
  label: string,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) {
    request.catch(() => undefined);
    return Promise.reject(new Error(`${label} aborted`));
  }
  return new Promise<T>((resolve, reject) => {
    const cleanup = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = (): void => {
      cleanup();
      reject(new Error(`${label} aborted`));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    signal?.addEventListener('abort', onAbort, { once: true });

    request.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (err: unknown) => {
        cleanup();
        reject(err);
      },
    );
  });
}

/**
 * Fetches and normalises the top of book for one exchange.
 * Inputs are validated; pass `timeoutMs` and `signal` to bound the request.
 */
export async function fetchExchangeBook(
  exchange: ExchangeId,
  base: string,
  quote: string,
  depth: number,
  options: FetchRequestOptions = {},
): Promise<BookSnapshot> {
  return fetchNormalisedBook(exchange, normaliseBase(base), quote, depth, options);
}

/** Fetches a pair whose base asset has already been parsed explicitly. */
export async function fetchNormalisedBook(
  exchange: ExchangeId,
  b: string,
  quote: string,
  depth: number,
  options: FetchRequestOptions = {},
): Promise<BookSnapshot> {
  const q = normaliseQuote(quote);
  const d = validateDepth(depth);
  const started = performance.now();
  const request = fetchRawBook(exchange, b, q, d);
  const book =
    options.timeoutMs === undefined && options.signal === undefined
      ? await request
      : await withTimeoutAndAbort(request, options.timeoutMs ?? 8_000, `${exchange} orderbook request`, options.signal);
  return buildSnapshot(exchange, book, d, Math.round(performance.now() - started));
}
