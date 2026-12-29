import { ALL_EXCHANGES, type ExchangeId } from './types.js';

export const DEFAULT_DEPTH = 5;
export const MAX_DEPTH = 100;
export const DEFAULT_TIMEOUT_MS = 8_000;
export const MIN_TIMEOUT_MS = 250;
export const MAX_TIMEOUT_MS = 60_000;

/** Thrown when user-supplied input fails validation. */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

const ASSET_PATTERN = /^[A-Z0-9]{2,15}$/;
const EXCHANGE_SET: ReadonlySet<string> = new Set<string>(ALL_EXCHANGES);

export function isExchangeId(value: string): value is ExchangeId {
  return EXCHANGE_SET.has(value);
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new ValidationError(`Invalid ${label}: expected a string, received ${typeof value}.`);
  }
  return value;
}

/** Assets whose own ticker ends in a quote suffix and must be kept intact. */
const STANDALONE_BASE_ASSETS: ReadonlySet<string> = new Set([
  'BFUSD', 'BUSD', 'CRVUSD', 'DUSD', 'FDUSD', 'FEUSD', 'GUSD', 'HUSD',
  'LUSD', 'PERP', 'PYUSD', 'RLUSD', 'RWUSD', 'SUSD', 'TUSD', 'USD',
  'USDC', 'USDT', 'XUSD',
]);

/**
 * Normalises a base asset such as "btc", "BTC-USDT", or "ETH/PERP" to "BTC" or "ETH".
 */
export function normaliseBase(value: unknown): string {
  const raw = requireString(value, 'base asset').trim().toUpperCase();
  const separated = /^([A-Z0-9]+)[-/_](USDT|USDC|USD|PERP)$/.exec(raw);
  const cleaned = separated
    ? separated[1]
    : STANDALONE_BASE_ASSETS.has(raw)
      ? raw
      : raw.replace(/(USDT|USDC|USD|PERP)$/, '');
  if (!ASSET_PATTERN.test(cleaned)) {
    throw new ValidationError(
      `Invalid base asset "${String(value)}". Expected a ticker such as BTC, ETH, or SOL.`,
    );
  }
  return cleaned;
}

export function normaliseQuote(value: unknown): string {
  if (value === undefined) return 'USDT';
  const quote = requireString(value, 'quote asset').trim().toUpperCase();
  if (!ASSET_PATTERN.test(quote)) {
    throw new ValidationError(
      `Invalid quote asset "${String(value)}". Expected a ticker such as USDT, USDC, or USD.`,
    );
  }
  return quote;
}

export function validateDepth(value?: unknown): number {
  if (value === undefined) return DEFAULT_DEPTH;
  const depth = typeof value === 'string' ? Number(value) : value;
  if (typeof depth !== 'number' || !Number.isInteger(depth) || depth < 1 || depth > MAX_DEPTH) {
    throw new ValidationError(
      `Invalid depth "${String(value)}". Must be a whole number between 1 and ${MAX_DEPTH}.`,
    );
  }
  return depth;
}

export function validateTimeoutMs(value?: unknown): number {
  if (value === undefined) return DEFAULT_TIMEOUT_MS;
  const timeout = typeof value === 'string' ? Number(value) : value;
  if (
    typeof timeout !== 'number' ||
    !Number.isFinite(timeout) ||
    timeout < MIN_TIMEOUT_MS ||
    timeout > MAX_TIMEOUT_MS
  ) {
    throw new ValidationError(
      `Invalid timeout "${String(value)}". Must be between ${MIN_TIMEOUT_MS} and ${MAX_TIMEOUT_MS} milliseconds.`,
    );
  }
  return Math.floor(timeout);
}

/**
 * Validates exchange identifiers (case-insensitive) and removes duplicates while
 * keeping the first-seen order. An empty or missing list selects all 10 exchanges.
 */
export function validateExchanges(exchanges?: readonly unknown[]): ExchangeId[] {
  if (exchanges === undefined) return [...ALL_EXCHANGES];
  if (!Array.isArray(exchanges)) {
    throw new ValidationError('Invalid exchanges: expected an array of exchange identifiers.');
  }
  if (exchanges.length === 0) return [...ALL_EXCHANGES];

  const seen = new Set<ExchangeId>();
  const unknown: string[] = [];
  for (const entry of exchanges) {
    const id = typeof entry === 'string' ? entry.trim().toLowerCase() : String(entry);
    if (isExchangeId(id)) {
      seen.add(id);
    } else {
      unknown.push(String(entry));
    }
  }
  if (unknown.length > 0) {
    throw new ValidationError(
      `Unknown exchange(s): ${unknown.join(', ')}. Supported: ${ALL_EXCHANGES.join(', ')}.`,
    );
  }
  return [...seen];
}

/** Parses a comma-separated exchange list, accepting "all" for every exchange. */
export function parseExchangeList(value: string): ExchangeId[] {
  const raw = value.trim().toLowerCase();
  if (raw === 'all') return [...ALL_EXCHANGES];
  const parts = raw.split(',').map((s) => s.trim());
  if (parts.some((p) => p.length === 0)) {
    throw new ValidationError(
      `Invalid exchange list "${value}". Use a comma-separated list such as hyperliquid,okx,kraken.`,
    );
  }
  return validateExchanges(parts);
}

function isAbortSignal(value: object): value is AbortSignal {
  return (
    'aborted' in value &&
    typeof value.aborted === 'boolean' &&
    'addEventListener' in value &&
    typeof value.addEventListener === 'function'
  );
}

export function validateSignal(signal?: unknown): AbortSignal | undefined {
  if (signal === undefined) return undefined;
  if (typeof signal !== 'object' || signal === null || !isAbortSignal(signal)) {
    throw new ValidationError('Invalid signal: expected an AbortSignal.');
  }
  return signal;
}
