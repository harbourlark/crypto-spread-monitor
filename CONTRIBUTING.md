# Contributing

Contributions are welcome.

## Local workflow

1. Install dependencies: `npm install`
2. Run type checks: `npm run typecheck`
3. Build output: `npm run build`
4. Run the live mainnet smoke check: `npm run smoke`
5. Try the CLI: `node dist/cli.js --base BTC --exchanges hyperliquid,okx,kraken`

## Guidelines

- Keep TypeScript strict and idiomatic, and reuse the types exported by each Siebly SDK.
- Keep all 10 active exchange adapters (`hyperliquid`, `binance`, `bybit`, `okx`, `bitget`, `kucoin`, `gateio`, `coinbase`, `kraken`, `htx`) working when changing shared interfaces.
- Do not hardcode exchange REST or WebSocket URLs; let the underlying SDKs manage transport and endpoints.
- Validate user input in `src/validation.ts` and keep CLI usage errors mapped to exit code 2.
- Use UK English in documentation and messages.
