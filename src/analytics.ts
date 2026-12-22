import type { BookSnapshot, CrossExchangeSummary, ExchangeId } from './types.js';

export interface VenueSpreadStats {
  venueCount: number;
  medianMidPrice: number | null;
  minMidPrice: number | null;
  maxMidPrice: number | null;
  dispersionBps: number | null;
  meanSpreadBps: number | null;
  medianSpreadBps: number | null;
  tightestVenue: ExchangeId | null;
  widestVenue: ExchangeId | null;
  totalTopDepthBidUsd: number;
  totalTopDepthAskUsd: number;
  /** (bidDepth - askDepth) / (bidDepth + askDepth) in [-1, 1], or 0 when depth is zero. */
  depthImbalanceRatio: number;
}

export interface RankedVenue {
  rank: number;
  exchange: ExchangeId;
  symbol: string;
  spreadBps: number;
  spreadUsd: number;
  midPrice: number;
  midDeviationBps: number;
  totalTopDepthUsd: number;
  depthImbalanceRatio: number;
  latencyMs: number;
}

export interface PairwiseVenueDelta {
  buyExchange: ExchangeId;
  sellExchange: ExchangeId;
  buyAsk: number;
  sellBid: number;
  grossDeltaUsd: number;
  grossDeltaBps: number;
  estimatedFeeBps: number;
  netDeltaBps: number;
  crossed: boolean;
}

export interface CrossVenueQuoteOptions {
  /** Optional symmetric fee assumption per leg in basis points (default: 0). */
  feeBpsPerLeg?: number;
}

export interface CrossVenueQuoteAnalysis {
  venueCount: number;
  cheapestAskExchange: ExchangeId | null;
  cheapestAsk: number | null;
  highestBidExchange: ExchangeId | null;
  highestBid: number | null;
  grossDeltaUsd: number | null;
  grossDeltaBps: number | null;
  estimatedFeeBps: number;
  netDeltaBps: number | null;
  crossed: boolean;
  pairs: PairwiseVenueDelta[];
}

export interface ExchangeHistoryStats {
  exchange: ExchangeId;
  samples: number;
  totalSnapshots: number;
  availabilityRatio: number;
  minSpreadBps: number;
  maxSpreadBps: number;
  meanSpreadBps: number;
  meanLatencyMs: number;
}

export interface SpreadHistorySummary {
  totalSnapshots: number;
  exchanges: ExchangeHistoryStats[];
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function computeImbalance(bidUsd: number, askUsd: number): number {
  const total = bidUsd + askUsd;
  if (total <= 0) return 0;
  return (bidUsd - askUsd) / total;
}

/**
 * Computes aggregate spread, mid-price dispersion, and top-of-book depth
 * imbalance statistics across a set of venue snapshots.
 */
export function computeVenueSpreadStats(snapshots: readonly BookSnapshot[]): VenueSpreadStats {
  if (snapshots.length === 0) {
    return {
      venueCount: 0,
      medianMidPrice: null,
      minMidPrice: null,
      maxMidPrice: null,
      dispersionBps: null,
      meanSpreadBps: null,
      medianSpreadBps: null,
      tightestVenue: null,
      widestVenue: null,
      totalTopDepthBidUsd: 0,
      totalTopDepthAskUsd: 0,
      depthImbalanceRatio: 0,
    };
  }

  const mids = snapshots.map((s) => s.midPrice);
  const spreads = snapshots.map((s) => s.spreadBps);

  const medianMidPrice = median(mids);
  const medianSpreadBps = median(spreads);
  const minMidPrice = Math.min(...mids);
  const maxMidPrice = Math.max(...mids);
  const meanSpreadBps = spreads.reduce((acc, v) => acc + v, 0) / spreads.length;

  const dispersionBps =
    medianMidPrice !== null && medianMidPrice > 0
      ? ((maxMidPrice - minMidPrice) / medianMidPrice) * 10_000
      : 0;

  let tightest = snapshots[0];
  let widest = snapshots[0];
  let totalTopDepthBidUsd = 0;
  let totalTopDepthAskUsd = 0;

  for (const s of snapshots) {
    if (s.spreadBps < tightest.spreadBps) tightest = s;
    if (s.spreadBps > widest.spreadBps) widest = s;
    totalTopDepthBidUsd += s.topDepthBidUsd;
    totalTopDepthAskUsd += s.topDepthAskUsd;
  }

  return {
    venueCount: snapshots.length,
    medianMidPrice,
    minMidPrice,
    maxMidPrice,
    dispersionBps,
    meanSpreadBps,
    medianSpreadBps,
    tightestVenue: tightest.exchange,
    widestVenue: widest.exchange,
    totalTopDepthBidUsd,
    totalTopDepthAskUsd,
    depthImbalanceRatio: computeImbalance(totalTopDepthBidUsd, totalTopDepthAskUsd),
  };
}

/**
 * Ranks venues by tightest top-of-book spread in basis points, breaking ties
 * by higher combined top-level orderbook depth in USD.
 */
export function rankVenuesByLiquidity(snapshots: readonly BookSnapshot[]): RankedVenue[] {
  if (snapshots.length === 0) return [];

  const medianMid = median(snapshots.map((s) => s.midPrice)) ?? 0;

  const sorted = [...snapshots].sort((a, b) => {
    if (a.spreadBps !== b.spreadBps) {
      return a.spreadBps - b.spreadBps;
    }
    const depthA = a.topDepthBidUsd + a.topDepthAskUsd;
    const depthB = b.topDepthBidUsd + b.topDepthAskUsd;
    if (depthA !== depthB) {
      return depthB - depthA;
    }
    return a.latencyMs - b.latencyMs;
  });

  return sorted.map((s, index) => {
    const totalTopDepthUsd = s.topDepthBidUsd + s.topDepthAskUsd;
    const midDeviationBps = medianMid > 0 ? ((s.midPrice - medianMid) / medianMid) * 10_000 : 0;
    return {
      rank: index + 1,
      exchange: s.exchange,
      symbol: s.symbol,
      spreadBps: s.spreadBps,
      spreadUsd: s.spreadUsd,
      midPrice: s.midPrice,
      midDeviationBps,
      totalTopDepthUsd,
      depthImbalanceRatio: computeImbalance(s.topDepthBidUsd, s.topDepthAskUsd),
      latencyMs: s.latencyMs,
    };
  });
}

/**
 * Compares top-of-book bid and ask quotes across venues and computes pairwise
 * gross and fee-adjusted basis-point deltas.
 */
export function computeCrossVenueQuotes(
  snapshots: readonly BookSnapshot[],
  options: CrossVenueQuoteOptions = {},
): CrossVenueQuoteAnalysis {
  const feeBpsPerLeg = options.feeBpsPerLeg ?? 0;
  if (!Number.isFinite(feeBpsPerLeg) || feeBpsPerLeg < 0) {
    throw new RangeError(`feeBpsPerLeg must be a non-negative finite number, got ${String(feeBpsPerLeg)}`);
  }
  const estimatedFeeBps = feeBpsPerLeg * 2;

  if (snapshots.length === 0) {
    return {
      venueCount: 0,
      cheapestAskExchange: null,
      cheapestAsk: null,
      highestBidExchange: null,
      highestBid: null,
      grossDeltaUsd: null,
      grossDeltaBps: null,
      estimatedFeeBps,
      netDeltaBps: null,
      crossed: false,
      pairs: [],
    };
  }

  let cheapestAskSnap = snapshots[0];
  let highestBidSnap = snapshots[0];
  for (const s of snapshots) {
    if (s.bestAsk < cheapestAskSnap.bestAsk) cheapestAskSnap = s;
    if (s.bestBid > highestBidSnap.bestBid) highestBidSnap = s;
  }

  const grossDeltaUsd = highestBidSnap.bestBid - cheapestAskSnap.bestAsk;
  const grossDeltaBps =
    cheapestAskSnap.bestAsk > 0 ? (grossDeltaUsd / cheapestAskSnap.bestAsk) * 10_000 : 0;
  const netDeltaBps = grossDeltaBps - estimatedFeeBps;

  const pairs: PairwiseVenueDelta[] = [];
  for (let i = 0; i < snapshots.length; i += 1) {
    for (let j = 0; j < snapshots.length; j += 1) {
      if (i === j) continue;
      const buy = snapshots[i];
      const sell = snapshots[j];
      const pairDeltaUsd = sell.bestBid - buy.bestAsk;
      const pairDeltaBps = buy.bestAsk > 0 ? (pairDeltaUsd / buy.bestAsk) * 10_000 : 0;
      pairs.push({
        buyExchange: buy.exchange,
        sellExchange: sell.exchange,
        buyAsk: buy.bestAsk,
        sellBid: sell.bestBid,
        grossDeltaUsd: pairDeltaUsd,
        grossDeltaBps: pairDeltaBps,
        estimatedFeeBps,
        netDeltaBps: pairDeltaBps - estimatedFeeBps,
        crossed: pairDeltaUsd > 0,
      });
    }
  }

  pairs.sort((a, b) => b.netDeltaBps - a.netDeltaBps);

  return {
    venueCount: snapshots.length,
    cheapestAskExchange: cheapestAskSnap.exchange,
    cheapestAsk: cheapestAskSnap.bestAsk,
    highestBidExchange: highestBidSnap.exchange,
    highestBid: highestBidSnap.bestBid,
    grossDeltaUsd,
    grossDeltaBps,
    estimatedFeeBps,
    netDeltaBps,
    crossed: grossDeltaUsd > 0,
    pairs,
  };
}

/**
 * Aggregates a time series of CrossExchangeSummary results into per-exchange
 * spread, latency, and response availability metrics.
 */
export function summariseMultiSnapshotHistory(
  series: readonly CrossExchangeSummary[],
): SpreadHistorySummary {
  const totalSnapshots = series.length;
  if (totalSnapshots === 0) {
    return { totalSnapshots: 0, exchanges: [] };
  }

  const buckets = new Map<
    ExchangeId,
    { spreads: number[]; latencies: number[] }
  >();

  for (const summary of series) {
    for (const snap of summary.snapshots) {
      let bucket = buckets.get(snap.exchange);
      if (!bucket) {
        bucket = { spreads: [], latencies: [] };
        buckets.set(snap.exchange, bucket);
      }
      bucket.spreads.push(snap.spreadBps);
      bucket.latencies.push(snap.latencyMs);
    }
  }

  const exchanges: ExchangeHistoryStats[] = [];
  for (const [exchange, bucket] of buckets.entries()) {
    const samples = bucket.spreads.length;
    const minSpreadBps = Math.min(...bucket.spreads);
    const maxSpreadBps = Math.max(...bucket.spreads);
    const meanSpreadBps = bucket.spreads.reduce((a, b) => a + b, 0) / samples;
    const meanLatencyMs = bucket.latencies.reduce((a, b) => a + b, 0) / samples;
    exchanges.push({
      exchange,
      samples,
      totalSnapshots,
      availabilityRatio: samples / totalSnapshots,
      minSpreadBps,
      maxSpreadBps,
      meanSpreadBps,
      meanLatencyMs,
    });
  }

  exchanges.sort((a, b) => a.meanSpreadBps - b.meanSpreadBps);

  return { totalSnapshots, exchanges };
}
