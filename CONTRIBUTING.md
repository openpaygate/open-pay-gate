# Contributing to OpenPayGate

Thank you for considering contributing to **OpenPayGate**! We welcome bug reports, documentation improvements, SDK examples, new chain/token integrations, and core engineering PRs.

## Code of Conduct

Be respectful, constructive, and collaborative. Focus technical discussions on code quality, security, and merchant usability.

## Local Development Setup

### Prerequisites

- **Go 1.23+**
- **Node.js 20+** (for the embedded React/Vite frontend in `web/`)
- **Docker & Docker Compose** (optional, required for the local Foundry Anvil EVM sandbox)

### Running Locally

```bash
# 1. Clone the repository
git clone https://github.com/openpaygate/openpaygate.git
cd openpaygate

# 2. Build the embedded frontend SPA (outputs to web/dist)
cd web && npm install && npm run build && cd ..

# 3. Run all Go unit & E2E tests (including Reorg and Outbox tests)
go test -v ./...

# 4. Build and run the static binary
CGO_ENABLED=0 go build -o openpaygate ./cmd/server
cp .env.example .env
./openpaygate serve
```

### Testing End-to-End with the Local Anvil Sandbox

For checkout, scanner, MetaMask connect, or reorg rollback changes, spin up the local Foundry Anvil environment:

```bash
docker compose -f docker-compose.test.yml up dev
```

- Admin & Checkout: `http://localhost:8080`
- Local Anvil RPC: `http://localhost:8545` (Chain ID `8453`)
- Visual Web Faucet & Reorg Simulator: `http://localhost:8546`

## Pull Request Guidelines

1. **Keep PRs focused**: One feature, fix, or refactor per PR makes review faster and safer.
2. **Respect package boundaries**: Follow the unidirectional architecture (`internal/domain` has no upward dependencies).
3. **Add tests**: Every bug fix or settlement/security change should include unit or integration tests.
4. **Verify before opening**:
   - `go test ./...` passes cleanly.
   - `go vet ./...` reports no issues.
   - If you touched `web/`, `cd web && npm run build` succeeds without TypeScript errors.
5. **Security issues**: Never open a public PR or issue for an unpatched security vulnerability — see [SECURITY.md](./SECURITY.md).

## License

By contributing to OpenPayGate, you agree that your contributions will be licensed under the project's **AGPL-3.0** license (see [LICENSE](./LICENSE)).
