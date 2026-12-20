import { RestClient as HyperliquidClient } from '@siebly/hyperliquid-api';
import { MainClient as BinanceClient } from 'binance';
import { RestClientV5 as BybitClient } from 'bybit-api';
import { RestClient as OkxClient } from 'okx-api';
import { RestClientV2 as BitgetClient } from 'bitget-api';
import { SpotClient as KucoinSpotClient } from 'kucoin-api';
import { RestClient as GateClient } from 'gateio-api';
import { CBAdvancedTradeClient as CoinbaseClient } from 'coinbase-api';
import { SpotClient as KrakenSpotClient } from '@siebly/kraken-api';
import { SpotClient as HtxSpotClient } from '@siebly/htx-api';

import {
  ALL_EXCHANGES,
  type BookSnapshot,
  type CrossExchangeSummary,
  type ExchangeError,
  type ExchangeId,
  type FetchSpreadOptions,
  type PriceLevel,
} from './types.js';

function buildSnapshot(
  exchange: ExchangeId,
  symbol: string,
  bids: PriceLevel[],
  asks: PriceLevel[],
  depth: number,
): BookSnapshot {
  const topBids = bids.filter((l) => l.price > 0 && l.size > 0).slice(0, depth);
  const topAsks = asks.filter((l) => l.price > 0 && l.size > 0).slice(0, depth);

  if (topBids.length === 0 || topAsks.length === 0) {
    throw new Error(`Empty orderbook for ${symbol}`);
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
    symbol,
    timestamp: Date.now(),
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

async function fetchHyperliquid(base: string, depth: number): Promise<BookSnapshot> {
  const client = new HyperliquidClient();
  const book = await client.getOrderBook({ coin: base });
  if (!book) {
    throw new Error(`No orderbook returned for ${base}`);
  }
  const bids: PriceLevel[] = book.levels[0].map((l) => ({ price: Number(l.px), size: Number(l.sz) }));
  const asks: PriceLevel[] = book.levels[1].map((l) => ({ price: Number(l.px), size: Number(l.sz) }));
  return buildSnapshot('hyperliquid', `${base}-PERP`, bids, asks, depth);
}

async function fetchBinance(base: string, quote: string, depth: number): Promise<BookSnapshot> {
  const client = new BinanceClient();
  const symbol = `${base}${quote}`;
  const book = await client.getOrderBook({ symbol, limit: Math.max(depth, 5) });
  const bids: PriceLevel[] = book.bids.map(([px, sz]) => ({ price: Number(px), size: Number(sz) }));
  const asks: PriceLevel[] = book.asks.map(([px, sz]) => ({ price: Number(px), size: Number(sz) }));
  return buildSnapshot('binance', symbol, bids, asks, depth);
}

async function fetchBybit(base: string, quote: string, depth: number): Promise<BookSnapshot> {
  const client = new BybitClient();
  const symbol = `${base}${quote}`;
  const res = await client.getOrderbook({ category: 'spot', symbol, limit: Math.max(depth, 5) });
  const bids: PriceLevel[] = res.result.b.map(([px, sz]) => ({ price: Number(px), size: Number(sz) }));
  const asks: PriceLevel[] = res.result.a.map(([px, sz]) => ({ price: Number(px), size: Number(sz) }));
  return buildSnapshot('bybit', symbol, bids, asks, depth);
}

async function fetchOkx(base: string, quote: string, depth: number): Promise<BookSnapshot> {
  const client = new OkxClient();
  const instId = `${base}-${quote}`;
  const rows = await client.getOrderBook({ instId, sz: String(Math.max(depth, 5)) });
  const book = rows[0];
  if (!book) {
    throw new Error(`No orderbook returned for ${instId}`);
  }
  const bids: PriceLevel[] = book.bids.map((l) => ({ price: Number(l[0]), size: Number(l[1]) }));
  const asks: PriceLevel[] = book.asks.map((l) => ({ price: Number(l[0]), size: Number(l[1]) }));
  return buildSnapshot('okx', instId, bids, asks, depth);
}

async function fetchBitget(base: string, quote: string, depth: number): Promise<BookSnapshot> {
  const client = new BitgetClient();
  const symbol = `${base}${quote}`;
  const res = await client.getSpotOrderBookDepth({ symbol, limit: String(Math.max(depth, 5)) });
  const bids: PriceLevel[] = res.data.bids.map(([px, sz]) => ({ price: Number(px), size: Number(sz) }));
  const asks: PriceLevel[] = res.data.asks.map(([px, sz]) => ({ price: Number(px), size: Number(sz) }));
  return buildSnapshot('bitget', symbol, bids, asks, depth);
}

async function fetchKucoin(base: string, quote: string, depth: number): Promise<BookSnapshot> {
  const client = new KucoinSpotClient();
  const symbol = `${base}-${quote}`;
  const res = await client.getOrderBookLevel20({ symbol });
  const bids: PriceLevel[] = res.data.bids.map(([px, sz]) => ({ price: Number(px), size: Number(sz) }));
  const asks: PriceLevel[] = res.data.asks.map(([px, sz]) => ({ price: Number(px), size: Number(sz) }));
  return buildSnapshot('kucoin', symbol, bids, asks, depth);
}

async function fetchGateio(base: string, quote: string, depth: number): Promise<BookSnapshot> {
  const client = new GateClient();
  const pair = `${base}_${quote}`;
  const book = await client.getSpotOrderBook({ currency_pair: pair, limit: Math.max(depth, 5) });
  const bids: PriceLevel[] = book.bids.map(([px, sz]) => ({ price: Number(px), size: Number(sz) }));
  const asks: PriceLevel[] = book.asks.map(([px, sz]) => ({ price: Number(px), size: Number(sz) }));
  return buildSnapshot('gateio', pair, bids, asks, depth);
}

async function fetchCoinbase(base: string, quote: string, depth: number): Promise<BookSnapshot> {
  const client = new CoinbaseClient();
  const cbQuote = quote === 'USDT' ? 'USD' : quote;
  const productId = `${base}-${cbQuote}`;
  const res = await client.getPublicProductBook({ product_id: productId, limit: Math.max(depth, 5) });
  const bids: PriceLevel[] = res.pricebook.bids.map((l) => ({ price: Number(l.price), size: Number(l.size) }));
  const asks: PriceLevel[] = res.pricebook.asks.map((l) => ({ price: Number(l.price), size: Number(l.size) }));
  return buildSnapshot('coinbase', productId, bids, asks, depth);
}

async function fetchKraken(base: string, quote: string, depth: number): Promise<BookSnapshot> {
  const client = new KrakenSpotClient();
  const krakenQuote = quote === 'USDT' ? 'USD' : quote;
  const pair = `${base}${krakenQuote}`;
  const res = await client.getOrderBook({ pair, count: Math.max(depth, 5) });
  const bookKey = Object.keys(res.result)[0];
  if (!bookKey) {
    throw new Error(`No orderbook key returned for ${pair}`);
  }
  const book = res.result[bookKey];
  const bids: PriceLevel[] = book.bids.map((l) => ({ price: Number(l[0]), size: Number(l[1]) }));
  const asks: PriceLevel[] = book.asks.map((l) => ({ price: Number(l[0]), size: Number(l[1]) }));
  return buildSnapshot('kraken', bookKey, bids, asks, depth);
}

async function fetchHtx(base: string, quote: string, depth: number): Promise<BookSnapshot> {
  const client = new HtxSpotClient();
  const symbol = `${base}${quote}`.toLowerCase();
  const res = await client.getMarketDepth({ symbol, type: 'step0', depth: 5 });
  const bids: PriceLevel[] = res.tick.bids.map(([px, sz]) => ({ price: Number(px), size: Number(sz) }));
  const asks: PriceLevel[] = res.tick.asks.map(([px, sz]) => ({ price: Number(px), size: Number(sz) }));
  return buildSnapshot('htx', symbol.toUpperCase(), bids, asks, depth);
}

export async function fetchExchangeBook(
  exchange: ExchangeId,
  base: string,
  quote: string,
  depth: number,
): Promise<BookSnapshot> {
  const b = base.toUpperCase();
  const q = quote.toUpperCase();
  switch (exchange) {
    case 'hyperliquid':
      return fetchHyperliquid(b, depth);
    case 'binance':
      return fetchBinance(b, q, depth);
    case 'bybit':
      return fetchBybit(b, q, depth);
    case 'okx':
      return fetchOkx(b, q, depth);
    case 'bitget':
      return fetchBitget(b, q, depth);
    case 'kucoin':
      return fetchKucoin(b, q, depth);
    case 'gateio':
      return fetchGateio(b, q, depth);
    case 'coinbase':
      return fetchCoinbase(b, q, depth);
    case 'kraken':
      return fetchKraken(b, q, depth);
    case 'htx':
      return fetchHtx(b, q, depth);
  }
}

export async function fetchCrossExchangeSpreads(options: FetchSpreadOptions): Promise<CrossExchangeSummary> {
  const base = options.base.toUpperCase();
  const quote = (options.quote ?? 'USDT').toUpperCase();
  const depth = options.depth ?? 5;
  const exchanges = options.exchanges && options.exchanges.length > 0 ? options.exchanges : [...ALL_EXCHANGES];

  const settled = await Promise.allSettled(
    exchanges.map((ex) => fetchExchangeBook(ex, base, quote, depth)),
  );

  const snapshots: BookSnapshot[] = [];
  const errors: ExchangeError[] = [];

  settled.forEach((outcome, i) => {
    const exchange = exchanges[i];
    if (outcome.status === 'fulfilled') {
      snapshots.push(outcome.value);
    } else {
      const msg = outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
      errors.push({ exchange, error: msg });
    }
  });

  snapshots.sort((a, b) => a.spreadBps - b.spreadBps);

  let cheapestAsk: BookSnapshot | undefined;
  let highestBid: BookSnapshot | undefined;
  for (const s of snapshots) {
    if (!cheapestAsk || s.bestAsk < cheapestAsk.bestAsk) cheapestAsk = s;
    if (!highestBid || s.bestBid > highestBid.bestBid) highestBid = s;
  }

  let crossSpreadUsd: number | undefined;
  let crossSpreadBps: number | undefined;
  if (cheapestAsk && highestBid) {
    crossSpreadUsd = highestBid.bestBid - cheapestAsk.bestAsk;
    crossSpreadBps = cheapestAsk.bestAsk > 0 ? (crossSpreadUsd / cheapestAsk.bestAsk) * 10_000 : 0;
  }

  return {
    base,
    quote,
    fetchedAt: new Date().toISOString(),
    snapshots,
    errors,
    cheapestAsk,
    highestBid,
    crossSpreadUsd,
    crossSpreadBps,
  };
}
