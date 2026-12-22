import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeCrossVenueQuotes,
  computeVenueSpreadStats,
  rankVenuesByLiquidity,
  summariseMultiSnapshotHistory,
} from '../dist/analytics.js';

const SAMPLE_SNAPSHOTS = [
  {
    exchange: 'hyperliquid',
    symbol: 'BTC-PERP',
    timestamp: 1_700_000_000_000,
    latencyMs: 42,
    bestBid: 99_995,
    bestAsk: 100_005,
    midPrice: 100_000,
    spreadUsd: 10,
    spreadBps: 1.0,
    topDepthBidUsd: 250_000,
    topDepthAskUsd: 150_000,
    levels: 5,
  },
  {
    exchange: 'binance',
    symbol: 'BTCUSDT',
    timestamp: 1_700_000_000_000,
    latencyMs: 55,
    bestBid: 100_010,
    bestAsk: 100_020,
    midPrice: 100_015,
    spreadUsd: 10,
    spreadBps: 1.0,
    topDepthBidUsd: 400_000,
    topDepthAskUsd: 400_000,
    levels: 5,
  },
  {
    exchange: 'kraken',
    symbol: 'XBTUSD',
    timestamp: 1_700_000_000_000,
    latencyMs: 70,
    bestBid: 99_980,
    bestAsk: 100_040,
    midPrice: 100_010,
    spreadUsd: 60,
    spreadBps: 6.0,
    topDepthBidUsd: 50_000,
    topDepthAskUsd: 150_000,
    levels: 5,
  },
];

describe('crypto-spread-monitor/analytics', () => {
  it('handles empty snapshot arrays cleanly', () => {
    const stats = computeVenueSpreadStats([]);
    assert.equal(stats.venueCount, 0);
    assert.equal(stats.medianMidPrice, null);
    assert.equal(stats.dispersionBps, null);
    assert.equal(stats.tightestVenue, null);
    assert.equal(stats.depthImbalanceRatio, 0);
    assert.deepEqual(rankVenuesByLiquidity([]), []);

    const quotes = computeCrossVenueQuotes([]);
    assert.equal(quotes.venueCount, 0);
    assert.equal(quotes.crossed, false);
    assert.deepEqual(quotes.pairs, []);
  });

  it('computes aggregate spread stats, dispersion, and depth imbalance', () => {
    const stats = computeVenueSpreadStats(SAMPLE_SNAPSHOTS);
    assert.equal(stats.venueCount, 3);
    assert.equal(stats.medianMidPrice, 100_010);
    assert.equal(stats.minMidPrice, 100_000);
    assert.equal(stats.maxMidPrice, 100_015);
    assert.ok(Math.abs(stats.dispersionBps - (15 / 100_010) * 10_000) < 1e-9);
    assert.ok(Math.abs(stats.meanSpreadBps - 8 / 3) < 1e-9);
    assert.equal(stats.medianSpreadBps, 1.0);
    assert.equal(stats.tightestVenue, 'hyperliquid');
    assert.equal(stats.widestVenue, 'kraken');
    assert.equal(stats.totalTopDepthBidUsd, 700_000);
    assert.equal(stats.totalTopDepthAskUsd, 700_000);
    assert.equal(stats.depthImbalanceRatio, 0);
  });

  it('ranks venues by tightest spread and breaks ties by higher combined top depth', () => {
    const ranked = rankVenuesByLiquidity(SAMPLE_SNAPSHOTS);
    assert.equal(ranked.length, 3);
    assert.equal(ranked[0].exchange, 'binance');
    assert.equal(ranked[0].rank, 1);
    assert.equal(ranked[0].totalTopDepthUsd, 800_000);
    assert.equal(ranked[1].exchange, 'hyperliquid');
    assert.equal(ranked[1].rank, 2);
    assert.ok(Math.abs(ranked[1].depthImbalanceRatio - 0.25) < 1e-9);
    assert.equal(ranked[2].exchange, 'kraken');
    assert.equal(ranked[2].rank, 3);
    assert.ok(Math.abs(ranked[2].depthImbalanceRatio - -0.5) < 1e-9);
  });

  it('detects crossed top-of-book quotes and orders pairwise deltas by netDeltaBps', () => {
    const quotes = computeCrossVenueQuotes(SAMPLE_SNAPSHOTS, { feeBpsPerLeg: 0.2 });
    assert.equal(quotes.venueCount, 3);
    assert.equal(quotes.cheapestAskExchange, 'hyperliquid');
    assert.equal(quotes.highestBidExchange, 'binance');
    assert.equal(quotes.grossDeltaUsd, 5);
    assert.equal(quotes.crossed, true);
    assert.ok(Math.abs(quotes.estimatedFeeBps - 0.4) < 1e-9);
    assert.equal(quotes.pairs.length, 6);
    assert.equal(quotes.pairs[0].buyExchange, 'hyperliquid');
    assert.equal(quotes.pairs[0].sellExchange, 'binance');
    assert.equal(quotes.pairs[0].crossed, true);
    assert.ok(quotes.pairs[0].netDeltaBps > 0);
    assert.ok(quotes.pairs[0].netDeltaBps >= quotes.pairs[1].netDeltaBps);
  });

  it('rejects negative or non-finite feeBpsPerLeg values', () => {
    assert.throws(() => computeCrossVenueQuotes(SAMPLE_SNAPSHOTS, { feeBpsPerLeg: -1 }), RangeError);
    assert.throws(() => computeCrossVenueQuotes(SAMPLE_SNAPSHOTS, { feeBpsPerLeg: Number.NaN }), RangeError);
  });

  it('summarises multi-snapshot history and availability ratios', () => {
    const history = summariseMultiSnapshotHistory([
      {
        base: 'BTC',
        quote: 'USDT',
        fetchedAt: '2026-12-22T03:00:00.000Z',
        snapshots: [SAMPLE_SNAPSHOTS[0], SAMPLE_SNAPSHOTS[2]],
        errors: [{ exchange: 'binance', error: 'timeout' }],
      },
      {
        base: 'BTC',
        quote: 'USDT',
        fetchedAt: '2026-12-22T03:00:05.000Z',
        snapshots: [
          { ...SAMPLE_SNAPSHOTS[0], spreadBps: 2.0, latencyMs: 58 },
          SAMPLE_SNAPSHOTS[1],
        ],
        errors: [{ exchange: 'kraken', error: 'timeout' }],
      },
    ]);

    assert.equal(history.totalSnapshots, 2);
    assert.equal(history.exchanges.length, 3);
    const hl = history.exchanges.find((e) => e.exchange === 'hyperliquid');
    assert.ok(hl);
    assert.equal(hl.samples, 2);
    assert.equal(hl.availabilityRatio, 1);
    assert.equal(hl.minSpreadBps, 1.0);
    assert.equal(hl.maxSpreadBps, 2.0);
    assert.equal(hl.meanSpreadBps, 1.5);
    assert.equal(hl.meanLatencyMs, 50);

    const binance = history.exchanges.find((e) => e.exchange === 'binance');
    assert.ok(binance);
    assert.equal(binance.availabilityRatio, 0.5);
  });

  it('returns empty history summary for empty input', () => {
    assert.deepEqual(summariseMultiSnapshotHistory([]), { totalSnapshots: 0, exchanges: [] });
  });

  it('computes even-length medians accurately', () => {
    const stats = computeVenueSpreadStats([SAMPLE_SNAPSHOTS[0], SAMPLE_SNAPSHOTS[1]]);
    assert.equal(stats.medianMidPrice, 100_007.5);
    assert.equal(stats.medianSpreadBps, 1.0);
  });
});
