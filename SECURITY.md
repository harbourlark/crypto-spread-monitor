# Security Policy

## Scope

`crypto-spread-monitor` queries public L2 orderbook endpoints only and never requires exchange API keys, secrets, or wallet private keys.

If you fork or extend this project to use authenticated endpoints through any of the underlying Siebly SDKs, always:

- Restrict API keys with strict IP whitelists.
- Grant only the minimum permissions required for the capabilities you need (for example, read-only where order placement is not needed).
- Keep credentials in environment variables or a dedicated secret manager, and never commit them to source control.

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |

## Reporting a vulnerability

Please open a private security advisory on the GitHub repository. Do not include live secrets, API keys, or credentials in any report.
