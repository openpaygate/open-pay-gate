# OpenPayGate Live Demo Deployment

Self-contained public sandbox stack powered by Foundry Anvil (Base Chain ID `8453`), static Go Faucet, and OpenPayGate (`DEMO_MODE=true`).

Two deployment modes are provided:
- **`docker-compose.tunnel.yml` (Recommended for 1C1G VPS / co-hosting with `x-ui`)**: Uses Cloudflare Tunnel (`cloudflared`), exposes **zero** host ports (`80/443` untouched), hides VPS IP, provides Cloudflare DDoS/WAF protection, and pulls pre-built GHCR images with **zero local compilation**.
- **`docker-compose.yml`**: Direct Caddy automatic HTTPS on ports `80/443` (for dedicated VPS).

---

## Mode A: Cloudflare Tunnel on 1C1G VPS (Zero Port Conflict)

### 1. Add 2 GB Swap (1C1G safety net)
```bash
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

### 2. Create a Cloudflare Tunnel
1. Open **Cloudflare Zero Trust → Networks → Tunnels → Create a tunnel** (Cloudflared).
2. Copy the **Tunnel Token** (`eyJh...`).
3. Add a **Public Hostname**:
   - Subdomain/Domain: `demo-openpaygate.web3libs.cn.eu.org` (can be switched to a custom domain anytime in 10s)
   - Service Type: `HTTP`
   - URL: `openpaygate:8080`

### 3. Configure `.env` and Start (Zero Local Build)
```bash
cd deploy/demo
cp .env.example .env
sed -i "s/REPLACE_WITH_64_HEX_CHARS/$(openssl rand -hex 32)/" .env
nano .env # set DEMO_DOMAIN and CLOUDFLARE_TUNNEL_TOKEN

docker compose -f docker-compose.tunnel.yml pull
docker compose -f docker-compose.tunnel.yml up -d
```

### 4. Schedule 6-Hour Cold Reset (`crontab -e`)
```cron
0 */6 * * * COMPOSE_FILE=docker-compose.tunnel.yml /path/to/open-pay-gate/deploy/demo/reset-demo.sh >> /var/log/openpaygate-demo-reset.log 2>&1
```

---

## Mode B: Direct Caddy HTTPS (`docker-compose.yml`)

1. Point `DEMO_DOMAIN` via an `A` record (DNS-only / grey cloud) to your VPS public IP and allow only `80/443`.
2. Configure `.env` and run:
   ```bash
   cd deploy/demo
   cp .env.example .env
   sed -i "s/REPLACE_WITH_64_HEX_CHARS/$(openssl rand -hex 32)/" .env
   nano .env # set DEMO_DOMAIN
   docker compose up -d --build
   ```
3. Add 6-hour cold reset to `crontab -e`:
   ```cron
   0 */6 * * * COMPOSE_FILE=docker-compose.yml /path/to/open-pay-gate/deploy/demo/reset-demo.sh >> /var/log/openpaygate-demo-reset.log 2>&1
   ```
