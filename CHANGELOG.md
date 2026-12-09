# Changelog

All notable changes to **OpenPayGate** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-09

Initial public release of OpenPayGate — a self-hosted, 100% non-custodial multi-chain stablecoin (USDT / USDC) payment gateway.

### Added

- **Multi-Chain Stablecoin Support (7 Chains, 12 Token Contracts)**:
  - Tron (`TRC-20` USDT)
  - Solana (`SPL` USDC, USDT)
  - BNB Smart Chain (`BEP-20` USDT, USDC)
  - Base (`ERC-20` USDC)
  - Ethereum (`ERC-20` USDT, USDC)
  - Polygon PoS (`ERC-20` USDC, USDT0)
  - Arbitrum One (`ERC-20` USDC, USDT0)
- **100% Non-Custodial Settlement Engine**:
  - Watch-only merchant wallet addresses — zero private keys stored.
  - Collision-safe randomized decimal amount fingerprinting backed by a SQLite partial unique index (`idx_orders_active_fingerprint`).
  - Built-in chain reorganization (Reorg) rollback guard, configurable late-payment grace period, and 1-click Orphan Transaction Ledger binding.
- **Single Static Binary & Low-Footprint Storage**:
  - Pure-Go (`CGO_ENABLED=0`) static binary with `modernc.org/sqlite` (WAL mode, split R/W pools) and embedded Vite React SPA (`embed.FS`).
  - Pre-built multi-arch Docker images (`linux/amd64`, `linux/arm64`) plus optional 1-command automatic HTTPS Caddy profile (`--profile caddy`).
- **Checkout & Admin Console**:
  - Bilingual (EN / ZH-CN) hosted checkout with real-time SSE status updates, QR codes, and direct MetaMask / OKX / TronLink wallet connect.
  - Admin Console with first-time setup wizard, TOTP 2FA, CSRF-protected HttpOnly sessions, live chain scanner health dashboard, and AES-256-GCM encrypted secrets.
- **Developer Integrations**:
  - HMAC-SHA256 authenticated REST API (`/v1/*`) and Transactional Outbox webhooks with exponential backoff and anti-DNS-rebinding SSRF protection.
  - Native EasyPay compatibility layer (`/easypay/submit.php` & `/easypay/mapi.php`) with isolated rotatable MD5 secret for Dujiaoka, V2Board, and XBoard.
  - Zero-dependency SDK examples for Node.js, Python, Go, and PHP.
- **Local Foundry Anvil Sandbox**:
  - `docker-compose.test.yml` with local Anvil EVM node (`:8545`), mainnet-address MockERC20 injection, and visual Web Faucet (`:8546`) with 1-click reorg simulation.
