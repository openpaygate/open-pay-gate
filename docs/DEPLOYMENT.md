# Production Deployment & Operations Guide

OpenPayGate compiles to a single static Go binary (`CGO_ENABLED=0`) with an embedded React SPA and pure-Go SQLite (WAL mode). It runs comfortably on a **1 vCPU / 1 GB RAM VPS**.

---

## 1. Quick Production Deploy (Docker Compose)

### Step 1: Prepare `.env`

```bash
cp .env.example .env
```

Edit `.env` and set the required production values:

```env
APP_BASE_URL=https://pay.yourdomain.com
APP_MASTER_KEY=<paste output of: openssl rand -hex 32>

# Keep true behind HTTPS reverse proxy
SESSION_COOKIE_SECURE=true
WEBHOOK_ALLOW_HTTP=false

# Recommended: configure dedicated RPCs + TronGrid API Key
TRON_RPC_URLS=https://api.trongrid.io
TRON_API_KEY=<your-trongrid-api-key>
BSC_RPC_URLS=https://your-bsc-rpc-primary,https://bsc-dataseed.binance.org
BASE_RPC_URLS=https://your-base-rpc-primary,https://mainnet.base.org
```

### Step 2: Start Container

On a 1C1G VPS, **avoid building from source on the server** — [docker-compose.yml](../docker-compose.yml) already uses the pre-built multi-arch image (`ghcr.io/openpaygate/open-pay-gate:latest`) by default:

```bash
docker compose up -d
docker compose logs -f
```

### Linux Bind-Mount Permissions Note

By default, `docker-compose.yml` uses a Docker named volume (`openpaygate_data:/data`), which automatically inherits `nonroot` (`65532:65532`) ownership from the image.

If you prefer a host bind mount (`./data:/data`), set ownership before starting:

```bash
mkdir -p ./data
sudo chown -R 65532:65532 ./data
```

---

## 2. Reverse Proxy (HTTPS + SSE Configuration)

OpenPayGate's hosted checkout page uses **Server-Sent Events (SSE)** at `/v1/checkout/{token}/events` for real-time payment confirmation updates. Your reverse proxy **must disable response buffering** for SSE.

### Option A: Caddy (Simplest — Automatic HTTPS)

```caddyfile
pay.yourdomain.com {
    # Keep Prometheus /metrics private
    @metrics path /metrics
    respond @metrics 403

    reverse_proxy 127.0.0.1:8080 {
        flush_interval -1
    }
}
```

### Option B: Nginx

```nginx
server {
    listen 443 ssl http2;
    server_name pay.yourdomain.com;

    # ssl_certificate / ssl_certificate_key ...

    # Keep Prometheus /metrics private
    location = /metrics {
        deny all;
    }

    # SSE endpoint: disable buffering and extend read timeout
    location ~ ^/v1/checkout/[^/]+/events$ {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_buffering off;
        proxy_cache off;
        chunked_transfer_encoding off;
        proxy_read_timeout 3600s;
    }

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

> **Security Tip**: In production behind Caddy/Nginx, bind Docker to loopback (`127.0.0.1:8080:8080` in `docker-compose.yml`) so clients cannot bypass your reverse proxy and spoof `X-Forwarded-For` headers to evade rate limits.

---

## 3. Production RPC Recommendations (Prevent Rate Limits)

Public RPC endpoints are fine for quick testing, but **will return HTTP `429 Too Many Requests` or drop `eth_getLogs` queries under production traffic**:

* **Tron**: Register a free API key at [TronGrid](https://www.trongrid.io/) and set `TRON_API_KEY`.
* **BSC / Base / Ethereum / Polygon / Arbitrum**: Configure comma-separated failover URLs (e.g. Alchemy, QuickNode, Infura, Ankr, or Chainstack) in `*_RPC_URLS`. OpenPayGate automatically fails over when a node degrades.
* **Disable unused chains**: Leave `*_RPC_URLS` empty for chains you do not accept to save bandwidth and RPC quota.
* Monitor scanner lag and health in **Admin Console → Overview** or via `GET /metrics`.

---

## 4. Backup, Upgrade & Recovery

### Safe SQLite WAL Backup

OpenPayGate runs SQLite in **WAL mode** (`openpaygate.db`, `-wal`, `-shm`). **Never** copy only `openpaygate.db` while the server is running.

Use `sqlite3 .backup` (hot online backup) or stop the container briefly:

```bash
# Hot backup without downtime (if sqlite3 is installed on host with bind mount)
sqlite3 ./data/openpaygate.db ".backup './backups/openpaygate-$(date +%F-%H%M).db'"

# Or with Docker named volume (brief stop)
docker compose stop
docker run --rm -v openpaygate_openpaygate_data:/data -v $(pwd)/backups:/backup alpine \
  tar czf /backup/openpaygate-$(date +%F-%H%M).tar.gz -C /data .
docker compose start
```

> **CRITICAL**: Back up your `.env` (specifically `APP_MASTER_KEY`) separately in a password manager. Without `APP_MASTER_KEY`, encrypted project API/Webhook/EasyPay secrets in SQLite cannot be decrypted.

### Upgrading

```bash
# 1. Back up database first (see above)
# 2. Pull new image and restart (migrations run automatically on startup)
docker compose pull
docker compose up -d
```

### Plain HTTP Local / IP Testing

If you are testing on `http://<VPS-IP>:8080/admin` before configuring HTTPS, set `SESSION_COOKIE_SECURE=false` in `.env`, otherwise browsers will refuse to send the admin session cookie over HTTP. Switch it back to `true` once HTTPS is enabled.
