import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { RestClient as Hyperliquid } from '@siebly/hyperliquid-api';
import { MainClient as Binance } from 'binance';
import { RestClientV5 as Bybit } from 'bybit-api';
import { RestClient as Okx } from 'okx-api';
import { RestClientV2 as Bitget } from 'bitget-api';
import { SpotClient as Kucoin } from 'kucoin-api';
import { RestClient as Gate } from 'gateio-api';
import { CBAdvancedTradeClient as Coinbase } from 'coinbase-api';
import { SpotClient as Kraken } from '@siebly/kraken-api';
import { SpotClient as Htx } from '@siebly/htx-api';

import {
  ALL_EXCHANGES,
  ValidationError,
  fetchCrossExchangeSpreads,
  fetchSpreadWatchlist,
  formatSpreadsCsv,
  formatWatchlist,
  normaliseBase,
  normaliseWatchlist,
  resetExchangeClients,
} from '../dist/index.js';
import { parseArgs, runCli } from '../dist/cli.js';
import { openRecording } from '../dist/record.js';

const adapters = [
  [Hyperliquid, 'getOrderBook', 'coin', (s, b) => ({ levels: [[{ px: b.bid, sz: '2' }], [{ px: b.ask, sz: '3' }]] })],
  [Binance, 'getOrderBook', 'symbol', (s, b) => ({ bids: [[b.bid, '2']], asks: [[b.ask, '3']] })],
  [Bybit, 'getOrderbook', 'symbol', (s, b) => ({ retCode: 0, result: { b: [[b.bid, '2']], a: [[b.ask, '3']] } })],
  [Okx, 'getOrderBook', 'instId', (s, b) => [{ bids: [[b.bid, '2', '0', '1']], asks: [[b.ask, '3', '0', '1']] }]],
  [Bitget, 'getSpotOrderBookDepth', 'symbol', (s, b) => ({ data: { bids: [[b.bid, '2']], asks: [[b.ask, '3']] } })],
  [Kucoin, 'getOrderBookLevel20', 'symbol', (s, b) => ({ data: { bids: [[b.bid, '2']], asks: [[b.ask, '3']] } })],
  [Gate, 'getSpotOrderBook', 'currency_pair', (s, b) => ({ bids: [[b.bid, '2']], asks: [[b.ask, '3']] })],
  [Coinbase, 'getPublicProductBook', 'product_id', (s, b) => ({ pricebook: { bids: [{ price: b.bid, size: '2' }], asks: [{ price: b.ask, size: '3' }] } })],
  [Kraken, 'getOrderBook', 'pair', (s, b) => ({ result: { [s]: { bids: [[b.bid, '2', 0]], asks: [[b.ask, '3', 0]] } } })],
  [Htx, 'getMarketDepth', 'symbol', (s, b) => ({ tick: { bids: [[b.bid, '2']], asks: [[b.ask, '3']] } })],
];

let calls;
let overrides;

beforeEach(() => {
  resetExchangeClients();
  calls = [];
  overrides = new Map();
  adapters.forEach(([Client, method, key, response], index) => {
    const exchange = ALL_EXCHANGES[index];
    mock.method(Client.prototype, method, async (params) => {
      const symbol = params[key];
      calls.push({ exchange, symbol });
      const override = overrides.get(exchange);
      if (override) await override(symbol);
      const wide = symbol.toUpperCase().startsWith('ETH');
      return response(symbol, wide
        ? { bid: '98', ask: '102' }
        : index === 0
          ? { bid: '99', ask: '101' }
          : { bid: '99.9', ask: '100.1' });
    });
  });
});

afterEach(() => {
  mock.restoreAll();
  resetExchangeClients();
});

describe('spread watchlist', () => {
  it('fetches mixed quote pairs through all 10 Siebly SDKs and deduplicates entries', async () => {
    const result = await fetchSpreadWatchlist({
      pairs: ['btc', 'ETH/USDC', 'BTC-USDT', 'FDUSD', 'SOL_EUR'],
    });

    assert.deepEqual(result.pairs.map((p) => p.pair), ['BTC/USDT', 'ETH/USDC', 'FDUSD/USDT', 'SOL/EUR']);
    assert.equal(calls.length, 40);
    for (const pair of result.pairs) {
      assert.equal(pair.errors.length, 0);
      assert.deepEqual(pair.snapshots.map((s) => s.exchange).sort(), [...ALL_EXCHANGES].sort());
      assert.equal(pair.stats.venueCount, 10);
    }
    const expected = {
      hyperliquid: ['BTC', 'ETH', 'FDUSD', 'SOL'],
      binance: ['BTCUSDT', 'ETHUSDC', 'FDUSDUSDT', 'SOLEUR'],
      bybit: ['BTCUSDT', 'ETHUSDC', 'FDUSDUSDT', 'SOLEUR'],
      okx: ['BTC-USDT', 'ETH-USDC', 'FDUSD-USDT', 'SOL-EUR'],
      bitget: ['BTCUSDT', 'ETHUSDC', 'FDUSDUSDT', 'SOLEUR'],
      kucoin: ['BTC-USDT', 'ETH-USDC', 'FDUSD-USDT', 'SOL-EUR'],
      gateio: ['BTC_USDT', 'ETH_USDC', 'FDUSD_USDT', 'SOL_EUR'],
      coinbase: ['BTC-USD', 'ETH-USDC', 'FDUSD-USD', 'SOL-EUR'],
      kraken: ['BTCUSD', 'ETHUSDC', 'FDUSDUSD', 'SOLEUR'],
      htx: ['btcusdt', 'ethusdc', 'fdusdusdt', 'soleur'],
    };
    for (const exchange of ALL_EXCHANGES) {
      assert.deepEqual(calls.filter((c) => c.exchange === exchange).map((c) => c.symbol), expected[exchange]);
    }
  });

  it('preserves stablecoin and PERP base assets while supporting existing trading pair formats', async () => {
    for (const asset of ['FDUSD', 'TUSD', 'PYUSD', 'USDT', 'PERP']) {
      assert.equal(normaliseBase(asset), asset);
      assert.equal(normaliseBase(asset.toLowerCase() + 'USDT'), asset);
    }
    assert.equal(normaliseBase('btc-usdt'), 'BTC');
    assert.equal(normaliseBase('ETH/PERP'), 'ETH');
    assert.equal(normaliseBase('SOLUSDC'), 'SOL');

    const single = await fetchCrossExchangeSpreads({ base: parseArgs(['--base', 'FDUSDUSDT']).base, exchanges: ['binance'] });
    assert.equal(single.snapshots[0].symbol, 'FDUSDUSDT');

    const explicit = await fetchSpreadWatchlist({ pairs: ['XYZUSD/USDT'], exchanges: ['binance'] });
    assert.equal(explicit.pairs[0].snapshots[0].symbol, 'XYZUSDUSDT');
    assert.deepEqual(normaliseWatchlist(['BTC', 'ETH-PERP'], 'USDC'), [
      { base: 'BTC', quote: 'USDC' },
      { base: 'ETH', quote: 'USDC' },
    ]);
  });

  it('rejects invalid watchlists before sending any exchange request', async () => {
    const invalid = [
      { pairs: [] },
      { pairs: ['BTC', 'ETH/'] },
      { pairs: ['BTC/BTC'] },
      { pairs: ['BTC/USD/EUR'] },
      { pairs: Array.from({ length: 21 }, (_, i) => 'COIN' + i) },
      { pairs: ['BTC'], concurrency: 0 },
      { pairs: ['BTC'], concurrency: 6 },
      { pairs: ['BTC'], sort: 'unknown' },
      { pairs: ['BTC'], exchanges: ['unknown'] },
      { pairs: ['BTC'], depth: 0 },
    ];
    for (const options of invalid) {
      await assert.rejects(fetchSpreadWatchlist(options), ValidationError);
    }
    assert.equal(calls.length, 0);
  });

  it('limits concurrent pairs to two by default and preserves input order', async () => {
    let active = 0;
    let peak = 0;
    overrides.set('binance', async (symbol) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, symbol.startsWith('BTC') ? 20 : 2));
      active -= 1;
    });
    const result = await fetchSpreadWatchlist({
      pairs: ['BTC', 'ETH', 'SOL', 'XRP', 'ADA'],
      exchanges: ['binance'],
    });
    assert.equal(peak, 2);
    assert.deepEqual(result.pairs.map((p) => p.base), ['BTC', 'ETH', 'SOL', 'XRP', 'ADA']);
  });

  it('sorts by dispersion or tightest spread and puts unavailable pairs last', async () => {
    overrides.set('binance', async (symbol) => {
      if (symbol.startsWith('SOL')) throw { code: '40034', body: { msg: 'Unknown symbol' } };
    });
    overrides.set('okx', async (symbol) => {
      if (symbol.startsWith('SOL')) throw { code: '51001', msg: 'Instrument ID does not exist.' };
    });
    const options = { pairs: ['SOL', 'ETH', 'BTC'], exchanges: ['binance', 'okx', 'hyperliquid'] };
    overrides.set('hyperliquid', async (symbol) => {
      if (symbol === 'SOL') throw new Error('Unknown market');
    });

    const bySpread = await fetchSpreadWatchlist({ ...options, sort: 'spread' });
    assert.deepEqual(bySpread.pairs.map((p) => p.base), ['BTC', 'ETH', 'SOL']);

    // Make ETH quotes differ between venues to create price dispersion.
    const original = Okx.prototype.getOrderBook;
    mock.method(Okx.prototype, 'getOrderBook', async (params) => {
      if (params.instId.startsWith('ETH')) {
        return [{ bids: [['109', '1', '0', '1']], asks: [['111', '1', '0', '1']] }];
      }
      return original(params);
    });
    const byDispersion = await fetchSpreadWatchlist({ ...options, sort: 'dispersion' });
    assert.deepEqual(byDispersion.pairs.map((p) => p.base), ['ETH', 'BTC', 'SOL']);
    const table = formatWatchlist(byDispersion);
    assert.match(table, /SOL\/USDT\s+0\/3\s+n\/a/);
    assert.match(table, /SOL\/USDT okx: Instrument ID does not exist/);
  });

  it('reports readable SDK errors for unavailable markets without exposing request details', async () => {
    const cases = {
      okx: { code: '51001', msg: 'Instrument ID does not exist.' },
      bitget: { code: 400, message: 'Bad Request', body: { msg: 'Parameter does not exist' }, requestOptions: { apiKey: 'private-value' } },
      htx: { code: 200, message: 'OK', body: { 'err-msg': 'invalid symbol' } },
      coinbase: { code: 404, message: 'Not Found', body: { error_details: 'valid product_id is required', message: 'valid product_id is required' } },
      kraken: { code: 200, body: { error: ['EQuery:Unknown asset pair'] } },
    };
    for (const [exchange, error] of Object.entries(cases)) {
      overrides.set(exchange, async () => { throw error; });
    }
    mock.method(Kucoin.prototype, 'getOrderBookLevel20', async () => ({ code: '200000', data: null }));

    const result = await fetchSpreadWatchlist({
      pairs: ['BTC'],
      exchanges: ['okx', 'bitget', 'htx', 'coinbase', 'kraken', 'kucoin', 'binance'],
    });
    assert.deepEqual(result.pairs[0].errors, [
      { exchange: 'okx', error: 'Instrument ID does not exist.' },
      { exchange: 'bitget', error: 'Parameter does not exist' },
      { exchange: 'htx', error: 'invalid symbol' },
      { exchange: 'coinbase', error: 'valid product_id is required' },
      { exchange: 'kraken', error: 'EQuery:Unknown asset pair' },
      { exchange: 'kucoin', error: 'No orderbook returned for BTC-USDT on KuCoin' },
    ]);
    assert.equal(result.pairs[0].snapshots[0].exchange, 'binance');
    assert.doesNotMatch(formatSpreadsCsv(result.pairs), /private-value|\[object Object\]/);
  });

  it('keeps completed pairs and skips queued pairs when aborted', async () => {
    const controller = new AbortController();
    overrides.set('binance', async (symbol) => {
      if (symbol.startsWith('ETH')) {
        controller.abort();
        await new Promise(() => {});
      }
    });
    const result = await fetchSpreadWatchlist({
      pairs: ['BTC', 'ETH', 'SOL', 'XRP'],
      exchanges: ['binance'],
      concurrency: 1,
      signal: controller.signal,
    });
    assert.equal(result.pairs[0].snapshots.length, 1);
    for (const pair of result.pairs.slice(1)) {
      assert.equal(pair.snapshots.length, 0);
      assert.match(pair.errors[0].error, /aborted/);
    }
    assert.deepEqual(calls.map((c) => c.symbol), ['BTCUSDT', 'ETHUSDT']);

    calls.length = 0;
    const aborted = await fetchSpreadWatchlist({ pairs: ['BTC'], signal: controller.signal });
    assert.equal(aborted.pairs[0].errors.length, 10);
    assert.equal(calls.length, 0);
  });
});

describe('CSV and recording CLI', () => {
  let dir;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'spread-monitor-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  function capture() {
    const output = [];
    mock.method(console, 'log', (value) => { output.push(String(value)); });
    return output;
  }

  it('prints CSV and appends repeated watchlist and single-pair results to one file', async () => {
    overrides.set('okx', async () => { throw new Error('Market "unavailable",\ntry again'); });
    const output = capture();
    const path = join(dir, 'spreads.csv');

    assert.equal(await runCli(['--pairs', 'BTC,ETH', '--exchanges', 'binance,okx', '--csv', '--output', path]), 0);
    const first = readFileSync(path, 'utf8');
    assert.equal(first, output[0] + '\n');
    assert.match(first, /"Market ""unavailable"",\ntry again"/);

    assert.equal(await runCli(['--base', 'SOL', '--exchanges', 'binance', '--json', '--output', path]), 0);
    const second = readFileSync(path, 'utf8');
    assert.ok(second.startsWith(first));
    assert.equal(second.split('\n').filter((line) => line.startsWith('fetchedAt,')).length, 1);
    assert.equal(second.split('\n').filter((line) => /^20.*SOL/.test(line)).length, 1);
    assert.equal(JSON.parse(output[1]).base, 'SOL');
  });

  it('records one JSONL entry per pair and returns 1 when no market is available', async () => {
    const output = capture();
    const path = join(dir, 'spreads.jsonl');
    assert.equal(await runCli(['--pairs=BTC,ETH/USDC', '--exchanges=hyperliquid,binance', '--json', '--output', path]), 0);
    const lines = readFileSync(path, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    assert.equal(lines.length, 2);
    assert.equal(lines[1].quote, 'USDC');
    assert.deepEqual(lines, JSON.parse(output[0]).pairs);

    overrides.set('binance', async () => { throw new Error('=1+1'); });
    assert.equal(await runCli(['--pairs', 'BTC', '--exchanges', 'binance', '--csv', '--output', path]), 1);
    assert.equal(readFileSync(path, 'utf8').trim().split('\n').length, 3);
    assert.match(output[1], /'=1\+1/);
  });

  it('rejects incompatible recording files before fetching market data', async () => {
    const path = join(dir, 'other.csv');
    writeFileSync(path, 'name,value\nhello,1\n');
    await assert.rejects(runCli(['--pairs', 'BTC', '--output', path]), /header does not match/);
    assert.equal(readFileSync(path, 'utf8'), 'name,value\nhello,1\n');

    const partial = join(dir, 'partial.jsonl');
    writeFileSync(partial, '{}');
    assert.throws(() => openRecording(partial), /does not end with a newline/);

    overrides.clear();
    assert.equal(calls.length, 0);
    const invalid = join(dir, 'invalid.csv');
    await assert.rejects(runCli(['--pairs', 'BTC,', '--output', invalid]), ValidationError);
    assert.equal(existsSync(invalid), false);
  });

  it('rejects conflicting CLI options', () => {
    const invalid = [
      ['--pairs', 'BTC', '--base', 'ETH'],
      ['--json', '--csv'],
      ['--sort', 'spread'],
      ['--concurrency', '2'],
      ['--output', 'spreads.txt'],
      ['--pairs', 'BTC', '--concurrency', '9'],
    ];
    for (const args of invalid) assert.throws(() => parseArgs(args));
    assert.deepEqual(parseArgs(['--pairs', 'BTC,ETH', '--sort', 'dispersion']).pairs, ['BTC', 'ETH']);
  });
});
