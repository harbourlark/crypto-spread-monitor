import {
  computeCrossVenueQuotes,
  computeVenueSpreadStats,
  fetchCrossExchangeSpreads,
  rankVenuesByLiquidity,
  summariseMultiSnapshotHistory,
  normaliseBase,
  normaliseQuote,
  parseExchangeList,
  validateDepth,
  validateExchanges,
  validateTimeoutMs,
} from './index.js';

const REQUIRED_EXCHANGES = ['hyperliquid', 'okx', 'kraken'] as const;

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Smoke assertion failed: ${message}`);
  }
}

function assertThrows(fn: () => unknown, label: string): void {
  let threw = false;
  try {
    fn();
  } catch {
    threw = true;
  }
  assert(threw, `expected ${label} to throw`);
}

function checkValidation(): void {
  assert(normaliseBase('btc-usdt') === 'BTC', 'normaliseBase("btc-usdt") === "BTC"');
  assert(normaliseBase(' eth ') === 'ETH', 'normaliseBase(" eth ") === "ETH"');
  assert(normaliseQuote(undefined) === 'USDT', 'default quote is USDT');
  assert(validateDepth(undefined) === 5, 'default depth is 5');
  assert(validateTimeoutMs(undefined) === 8_000, 'default timeout is 8000');
  assertThrows(() => normaliseBase('bad!symbol'), 'invalid base');
  assertThrows(() => normaliseBase(''), 'empty base');
  assertThrows(() => validateDepth(0), 'zero depth');
  assertThrows(() => validateDepth(2.5), 'fractional depth');
  assertThrows(() => validateTimeoutMs(10), 'too-low timeout');
  assertThrows(() => validateExchanges(['hyperliquid', 'not-an-exchange']), 'unknown exchange');
  assertThrows(() => parseExchangeList('okx,,kraken'), 'empty list entry');
  const deduped = validateExchanges(['OKX', 'okx', ' kraken ', 'hyperliquid']);
  assert(deduped.join(',') === 'okx,kraken,hyperliquid', `exchange dedupe, got ${deduped.join(',')}`);
  console.log('PASS input validation and exchange deduplication');
}

async function checkLiveSpreads(): Promise<void> {
  const summary = await fetchCrossExchangeSpreads({
    base: 'BTC',
    quote: 'USDT',
    depth: 5,
    exchanges: [...REQUIRED_EXCHANGES, 'okx'],
    timeoutMs: 10_000,
  });

  assert(
    summary.snapshots.length + summary.errors.length === REQUIRED_EXCHANGES.length,
    `expected ${REQUIRED_EXCHANGES.length} unique exchanges after dedupe`,
  );
  for (const err of summary.errors) {
    console.error(`FAIL ${err.exchange}: ${err.error}`);
  }
  assert(summary.errors.length === 0, 'all required exchanges responded');

  for (const exchange of REQUIRED_EXCHANGES) {
    const s = summary.snapshots.find((snap) => snap.exchange === exchange);
    assert(s !== undefined, `${exchange} snapshot present`);
    assert(s.bestBid > 0 && s.bestAsk > 0, `${exchange} best bid/ask > 0`);
    assert(s.bestAsk >= s.bestBid, `${exchange} best ask >= best bid`);
    assert(Number.isFinite(s.spreadBps) && s.spreadBps >= 0, `${exchange} spread bps is finite and >= 0`);
    const expectedBps = ((s.bestAsk - s.bestBid) / ((s.bestAsk + s.bestBid) / 2)) * 10_000;
    assert(Math.abs(expectedBps - s.spreadBps) < 1e-9, `${exchange} spread bps matches best bid/ask`);
    assert(s.levels > 0, `${exchange} levels > 0`);
    console.log(
      `PASS ${exchange} (${s.symbol}): bid=${s.bestBid} ask=${s.bestAsk} mid=${s.midPrice.toFixed(2)} spread=${s.spreadBps.toFixed(3)}bps latency=${s.latencyMs}ms`,
    );
  }

  assert(summary.cheapestAsk !== undefined && summary.highestBid !== undefined, 'cross-venue best prices present');
  assert(
    summary.crossSpreadUsd !== undefined && Number.isFinite(summary.crossSpreadUsd),
    'cross-venue spread is finite',
  );
  const expectedCross = summary.highestBid.bestBid - summary.cheapestAsk.bestAsk;
  assert(Math.abs(expectedCross - summary.crossSpreadUsd) < 1e-9, 'cross-venue spread matches highest bid minus cheapest ask');
  console.log(
    `PASS cross-venue: cheapest ask ${summary.cheapestAsk.exchange} @ ${summary.cheapestAsk.bestAsk}, highest bid ${summary.highestBid.exchange} @ ${summary.highestBid.bestBid}, delta ${summary.crossSpreadUsd.toFixed(2)} (${summary.crossSpreadBps?.toFixed(3)} bps)`,
  );

  const stats = computeVenueSpreadStats(summary.snapshots);
  assert(stats.venueCount === REQUIRED_EXCHANGES.length, 'analytics venueCount matches live snapshots');
  assert(stats.medianMidPrice !== null && stats.medianMidPrice > 0, 'analytics medianMidPrice > 0');
  assert(stats.tightestVenue !== null && stats.widestVenue !== null, 'analytics tightest/widest venues present');

  const ranked = rankVenuesByLiquidity(summary.snapshots);
  assert(ranked.length === REQUIRED_EXCHANGES.length && ranked[0]?.rank === 1, 'liquidity ranking produced all venues');

  const quotes = computeCrossVenueQuotes(summary.snapshots, { feeBpsPerLeg: 2 });
  assert(quotes.pairs.length === REQUIRED_EXCHANGES.length * (REQUIRED_EXCHANGES.length - 1), 'pairwise quote count matches n*(n-1)');
  assert(quotes.estimatedFeeBps === 4, 'estimatedFeeBps equals 2 * feeBpsPerLeg');

  const history = summariseMultiSnapshotHistory([summary]);
  assert(history.totalSnapshots === 1 && history.exchanges.length === REQUIRED_EXCHANGES.length, 'history summary covers all live exchanges');
  console.log(
    `PASS analytics: medianMid=${stats.medianMidPrice.toFixed(2)} dispersion=${stats.dispersionBps?.toFixed(3)}bps tightest=${stats.tightestVenue} pairs=${quotes.pairs.length}`,
  );
}

async function checkTimeoutAndAbort(): Promise<void> {
  const controller = new AbortController();
  controller.abort();
  const aborted = await fetchCrossExchangeSpreads({
    base: 'BTC',
    exchanges: ['hyperliquid'],
    signal: controller.signal,
  });
  assert(
    aborted.snapshots.length === 0 && aborted.errors[0]?.error.includes('aborted') === true,
    'pre-aborted signal reports an aborted error',
  );
  console.log('PASS AbortSignal cancels pending exchange requests');
}

async function main(): Promise<void> {
  console.log('crypto-spread-monitor live mainnet smoke check');
  checkValidation();
  await checkLiveSpreads();
  await checkTimeoutAndAbort();
  console.log('Smoke check passed');
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
