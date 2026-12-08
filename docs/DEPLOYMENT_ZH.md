# 生产部署与运维手册（简体中文）

OpenPayGate 编译为纯 Go 静态单二进制（`CGO_ENABLED=0`），内置 React SPA 前端与纯 Go SQLite（WAL 模式），可在 **1C1G VPS** 上流畅运行。

---

## 1. 一键 Docker Compose 部署（默认预构建镜像，免本机编译）

### 第一步：准备 `.env`

```bash
cp .env.example .env
```

编辑 `.env`，设置核心生产参数（可用内置命令生成随机 32 字节主密钥，无需额外安装 `openssl`）：

```bash
# 生成 APP_MASTER_KEY
docker compose run --rm openpaygate gen-key
```

在 `.env` 中填入：

```env
APP_BASE_URL=https://pay.yourdomain.com
APP_DOMAIN=pay.yourdomain.com
APP_MASTER_KEY=<粘贴上面生成的 64 位十六进制密钥>

# 生产环境配合 HTTPS 保持为 true / false
SESSION_COOKIE_SECURE=true
WEBHOOK_ALLOW_HTTP=false

# 汇率控制（可选：针对国内 CNY 收款覆盖 OTC 汇率差）
# 方式 A：对实时外汇牌价上浮 2%（200 bps）
RATE_MARKUP_BPS=200
# 方式 B：直接锁定固定汇率（1 USDT = 7.30 CNY），优先级高于实时牌价
# RATE_FIXED_OVERRIDES=CNY=7.30

# 生产强烈建议配置 TronGrid API Key 与独立 RPC 节点
TRON_RPC_URLS=https://api.trongrid.io
TRON_API_KEY=<你的-trongrid-api-key>
BSC_RPC_URLS=https://你的主节点,https://bsc-dataseed.binance.org
BASE_RPC_URLS=https://你的主节点,https://mainnet.base.org
```

### 第二步：启动服务

* **推荐（一键自带 Caddy 自动申请 HTTPS 证书 + 关闭 SSE 缓冲）**：
  先将域名 `pay.yourdomain.com` 的 A 记录解析到你的 VPS IP，然后执行：
  ```bash
  docker compose --profile caddy up -d
  ```
* **如果你已有 Nginx / 宝塔 / 1Panel**：
  ```bash
  docker compose up -d
  ```
  然后参考下方 Nginx 配置反代 `127.0.0.1:8080`（务必关闭 `/v1/checkout/*/events` 的 `proxy_buffering`）。

---

## 2. 已有 Nginx / 宝塔 / 1Panel 反向代理配置

收银台使用 **SSE（Server-Sent Events）** 实时推送链上入账状态，反向代理**必须关闭 SSE 路径的响应缓冲**：

```nginx
server {
    listen 443 ssl http2;
    server_name pay.yourdomain.com;

    # 禁止公网访问 Prometheus 指标接口
    location = /metrics {
        deny all;
    }

    # SSE 实时推送接口：必须关闭 proxy_buffering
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
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

---

## 3. 安全运维：2FA、忘记密码与密钥轮换

* **开启 2FA 双重验证**：登录后台 → 左侧 **安全与 2FA**，使用 Google Authenticator / 1Password 扫描二维码开启 TOTP 验证。
* **忘记管理员密码或丢失 2FA 设备**：在服务器终端执行 CLI 重置命令（会自动吊销旧登录会话）：
  ```bash
  docker compose exec openpaygate /openpaygate reset-password --username admin --password "YourNewStrongPassword123!" --disable-totp
  ```
* **项目密钥丢失或泄露**：在后台 **商户项目** 页面点击 **轮换密钥**，即可一键生成新的 API Secret / Webhook Secret / EasyPay Secret。

---

## 4. 数据备份与平滑升级

OpenPayGate 使用 SQLite **WAL 模式**，切勿在运行中直接只拷贝 `openpaygate.db` 单文件。

```bash
# 安全停机打包命名卷（几秒内完成）
docker compose stop openpaygate
docker run --rm -v openpaygate_openpaygate_data:/data -v $(pwd)/backups:/backup alpine \
  tar czf /backup/openpaygate-$(date +%F-%H%M).tar.gz -C /data .
docker compose start openpaygate
```

> **重要**：请将 `.env`（尤其是 `APP_MASTER_KEY`）单独备份到密码管理器。没有主密钥将无法解密数据库中的项目密钥。

### 升级版本

```bash
docker compose pull
docker compose up -d
```

启动时会自动执行数据库迁移，无需手工干预。
