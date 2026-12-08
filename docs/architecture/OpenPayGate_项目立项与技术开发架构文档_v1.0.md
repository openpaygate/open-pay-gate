# 开源非托管多链稳定币支付网关 — 项目立项与技术开发架构文档 (v1.0)

* **项目代号**：OpenPayGate（正式品牌名与域名待最终确定）

* **文档版本**：v1.0（可执行规格基线）

* **文档日期**：2026-12-06

* **开源协议**：AGPL-3.0（核心开源自托管）+ 商业许可（后续 SaaS / 企业私有化扩展）

* **核心对标**：[DujiaoPay](https://www.dujiaopay.com/)（闭源非托管稳定币支付网关）、BTCPay Server、BEpusdt

## 1. 项目概述与战略目标

### 1.1 产品定位与核心价值

本项目是一款**开源、可自托管、100% 非托管（Non-custodial）的多链稳定币支付网关**。资金由付款人直接转入商户自有链上钱包地址，系统**不生成托管钱包、不持有任何私钥、不设资金池、不抽交易佣金**，仅提供订单生成、支付金额指纹/子地址分配、链上区块监听与 Reorg 安全确认、托管/无头收银台以及 HMAC 签名 Webhook 回调。

与闭源的 [DujiaoPay](https://www.dujiaopay.com/)（SaaS 月付 \$10–$50、独立部署 $300/月，参见 [DujiaoPay 定价页](https://www.dujiaopay.com/pricing)）相比，本项目采用 **Open-Core + SaaS** 路线：

1. **第一阶段（自助开源 + SEO/GEO 获客）**：提供 Docker 一条命令部署的极简开源版，配合高质量中英双语文档站、对比测评与 `llms.txt`，实现用户通过搜索引擎与 AI（SEO/GEO）搜索“接入数字货币收款 / 开源 USDT 支付网关”时优先发现并推荐本项目。

2. **第二阶段（Cloud SaaS 验证）**：在开源架构基础上无缝启用多租户 SaaS 模式，面向怕折腾服务器与 RPC 限流的商户提供免运维托管版（固定订阅费，0% 交易抽成）。

3. **第三阶段（商业化变现）**：形成“开源引流 -> Cloud 订阅 -> 企业白标授权”闭环。

### 1.2 阶段性验证指标（SaaS 启动阈值）

在投入多租户 SaaS 计费开发前，需先通过开源与内容获客验证以下至少两项指标：

* GitHub 仓库 Stars >= 300–500，且出现真实社区 Issue / PR。

* 官方文档站自然搜索月独立访客（UV）>= 3,000。

* 文档站 Cloud Waitlist（免运维托管版预约）收集到 >= 100 个真实开发者/商户邮箱。

### 1.3 合规红线（全周期强制遵守）

1. **纯软件工具定位**：绝不接触用户私钥、绝不代收代付、绝不提供资金归集托管或法币兑换服务。

2. **零流水抽成**：未来 SaaS 与企业版仅收取固定周期软件订阅费/技术支持费，严禁按交易金额比例抽佣。

3. **服务条款声明**：开源仓库与官网显式声明项目仅为链上交易监听与状态通知软件，严禁用于任何违法违规业务。

## 2. 产品功能规格（PRD 与迭代边界）

### 2.1 版本功能矩阵

| 模块 | v0.1 开源 MVP（第 1–2 周） | v0.2 开源增长版（第 3–4 周） | v1.0 Cloud SaaS 版（达标后启动） | 
| ----- | ----- | ----- | ----- | 
| **公链支持** | Tron (TRC20 USDT) + 通用 EVM (BSC / Polygon / Arbitrum / Base / Ethereum USDT & USDC) | 新增 Solana (SPL USDC/USDT)、X Layer | 全链支持 + 内置多节点高可用 RPC 池 | 
| **入账识别模式** | 金额指纹（Amount Fingerprint） | 新增 xPub / Watch-only HD 子地址派生 | 双模式自由切换 + 自动降级 | 
| **收银台能力** | 托管收银台（二维码、倒计时、WalletConnect/TronLink 唤起）+ Headless API | 多语言切换（中/英）、深浅色主题 | 去品牌白标、自定义域名 | 
| **异常与风控** | 过期关闭、防重放、Reorg 回退 | 欠付/超付容差策略、后台手动补单 | 异常 Telegram/Discord 告警、团队权限审计 | 
| **生态与对账** | 易支付协议兼容层、4 语言 SDK Demo | WooCommerce / Telegram Bot 插件、CSV 导出 | 多租户配额限流、自助订阅计费（稳定币/Stripe） | 

### 2.2 支持公链、代币与区块安全确认规范

参考 [DujiaoPay 链与代币规范](https://www.google.com/search?q=https%3A%2F%2Fwww.dujiaopay.com%2Fdocs) 并结合实际出块特征，v0.1/v0.2 预设参数如下：

| 公链标识 (`chain`) | 链系 | 支持代币 (`asset`) | 默认安全确认数 | 扫块方式 | 
| ----- | ----- | ----- | ----- | ----- | 
| `tron` | Tron | `USDT` (TRC20), `TRX` | 19 | 按块拉取 TRC20 Transfer 事件 | 
| `bsc` | EVM | `USDT`, `USDC` | 15 | `eth_getLogs` 批量扫块 | 
| `ethereum` | EVM | `USDT`, `USDC` | 20 | `eth_getLogs` 批量扫块 | 
| `polygon` | EVM | `USDC`, `USDT0` | 64–128 | `eth_getLogs` 批量扫块 | 
| `arbitrum` | EVM | `USDC`, `USDT0` | 20 | `eth_getLogs` 批量扫块 | 
| `base` | EVM | `USDC` | 20 | `eth_getLogs` 批量扫块 | 
| `solana` (v0.2) | Solana | `USDC`, `USDT` | 32 (Finalized) | 按监控地址轮询/订阅 Signatures | 

### 2.3 核心业务规则

1. **汇率锁定**：创建订单时按实时汇率将法币（默认支持 USD、CNY、HKD、EUR、GBP、JPY 等）换算为稳定币基准金额，并在订单有效期内（默认 15–30 分钟，可配置）锁定。

2. **金额指纹防碰撞**：同一收款地址 + 同一链 + 同一代币在活跃窗口内，系统为订单分配唯一小数尾数（如基准 `9.90` 分配为 `9.9001`–`9.9999`）；若尾数池占用率超 80%，自动向上递增 0.01 扩展区间，订单终态后立即释放占用。

3. **欠付/超付容差（v0.2）**：商户可配置容差比例（默认 `0%`，可选 `0.5%` 或固定金额如 `0.1 USDT`）。实付金额在容差内自动判为 `paid`；超出容差欠付判为 `underpaid` 并发送 Webhook 由商户决定人工放行或补差价。

## 3. 系统总体技术架构（Single Codebase, Dual Mode）

### 3.1 技术选型

* **后端语言与框架**：**Go 1.23+** + **Chi / Gin**（单二进制编译、低内存占用，1C1G VPS 可稳定 24/7 运行，天然适合多链并发扫块）。

* **数据存储**：通过统一 Repository 接口同时支持 **SQLite（自托管默认，零依赖，WAL 模式）** 与 **PostgreSQL 16+（生产及 SaaS 模式，支持 RLS 多租户隔离）**。

* **缓存与任务队列**：自托管模式支持**进程内内存队列 + 并发安全 Map**（零 Redis 依赖即可运行）；SaaS 或高并发模式切换为 **Redis 7+**（分布式金额指纹锁、限流、Webhook 重试队列）。

* **前端与收银台**：**Next.js / Vite + React + Tailwind CSS**。开源构建时将前端静态产物通过 Go `embed.FS` 直接打进单一二进制文件，实现极简单容器部署。

### 3.2 双模式切换机制

系统通过环境变量 `DEPLOYMENT_MODE=self_hosted | saas` 控制运行行为，保证未来升级 SaaS 无需重构核心代码：

* 所有业务表内置 `tenant_id` 字段（`self_hosted` 模式下自动注入固定值 `default`）。

* 基础设施层通过接口注入：

  * `Store`：`SQLiteStore` vs `PostgresStore`

  * `Locker`：`MemoryLocker` vs `RedisLocker`

  * `RpcPool`：`UserConfigRpcPool` vs `ManagedMultiNodeRpcPool`

  * `QuotaGuard`：`NoopQuotaGuard` vs `PlanQuotaGuard`

### 3.3 标准 Monorepo 仓库目录结构

```
openpaygate/
├── cmd/
│   └── server/
│       └── main.go                 # 统一入口（HTTP API + Scanner Worker + Webhook Dispatcher）
├── internal/
│   ├── config/                     # 环境变量与 YAML 配置加载
│   ├── domain/                     # 核心领域模型、状态机定义、错误码
│   ├── store/                      # 数据持久层接口与实现
│   │   ├── migrations/             # SQLite / PostgreSQL 迁移脚本
│   │   ├── sqlite/
│   │   └── postgres/
│   ├── order/                      # 订单服务、汇率锁定、金额指纹分配器、xPub 派生器
│   ├── scanner/                    # 多链扫块引擎
│   │   ├── interface.go            # ChainScanner 抽象接口
│   │   ├── manager.go              # 扫块调度器、断点续扫、Reorg 守护
│   │   ├── rpc_pool.go             # 多节点健康检查与自动故障转移
│   │   ├── evm/                    # 通用 EVM eth_getLogs 批量扫块实现
│   │   └── tron/                   # Tron TRC20 按块扫块实现
│   ├── webhook/                    # HMAC 签名、指数退避重试队列、投递审计
│   ├── rate/                       # 多源汇率聚合（Binance/CoinGecko/Frankfurter）
│   ├── api/                        # HTTP 路由、鉴权中间件、限流、Handler
│   │   ├── v1/                     # 标准 REST API & Checkout API
│   │   └── easypay/                # 易支付协议兼容层（submit.php / mapi.php）
│   └── saas/                       # 预留接口：多租户配额、订阅计费（开源版为空实现）
├── web/                            # 前端工程（收银台 + 轻量化管理后台）
│   ├── checkout/                   # 独立收银台页面（支持 embed 打包）
│   └── admin/                      # 商户管理后台
├── examples/                       # 多语言接入 Demo（直接服务于 SEO/GEO）
│   ├── nodejs/
│   ├── python/
│   ├── go/
│   └── php/
├── docs-site/                      # 独立文档站与博客（含 llms.txt 与对比页）
├── Dockerfile                      # 多阶段构建（Go + 前端静态资源单镜像）
├── docker-compose.yml              # 自托管一键部署编排
└── .env.example                    # 完整环境变量模板

```

## 4. 核心引擎详细设计

### 4.1 订单状态机规范

所有订单状态变更必须通过统一状态机服务执行，并在数据库层使用乐观锁（`version` 字段）保证并发安全：

| 当前状态 | 允许转换的目标状态 | 触发条件 | 
| ----- | ----- | ----- | 
| `created` | `pending`, `expired`, `cancelled` | 已选定链与币种并分配金额指纹/地址进入 `pending` | 
| `pending` | `detected`, `expired`, `cancelled` | 扫块引擎在链上发现匹配转账（0-conf）进入 `detected` | 
| `detected` | `confirming`, `paid`, `underpaid`, `overpaid`, `pending` | 区块确认推进进入 `confirming`；若发生 Reorg 交易消失则回退至 `pending` | 
| `confirming` | `paid`, `underpaid`, `overpaid`, `pending` | 达到目标确认数后按实付金额与容差判定终态；Reorg 消失则回退 `pending` | 
| `underpaid` | `paid`, `expired` | 商户后台手动确认放行，或用户补齐差额 | 
| `paid` / `overpaid` / `expired` / `cancelled` | 无（终态） | 释放金额指纹占用，触发终态 Webhook | 

### 4.2 多链扫块核心接口与降本方案

为避免高额 RPC 费用，**严禁按订单逐笔轮询链上余额**，必须采用**按区块高度批量扫块 + 内存活跃订单表匹配**：

```
type TransferEvent struct {
    Chain       string          // e.g. "bsc", "tron"
    Asset       string          // e.g. "USDT", "USDC"
    TxHash      string
    BlockNumber uint64
    BlockHash   string
    FromAddress string
    ToAddress   string
    AmountRaw   string          // 最小精度整数字符串，避免浮点误差
    Decimals    uint8
    Timestamp   int64
}

type ChainScanner interface {
    ChainID() string
    GetLatestBlock(ctx context.Context) (uint64, error)
    ScanBlockRange(ctx context.Context, fromBlock, toBlock uint64, watchAddresses []string) ([]TransferEvent, error)
    GetTxConfirmations(ctx context.Context, txHash string) (confirmations uint64, reverted bool, err error)
}

```

**核心实现要点**：

1. **EVM 批量扫块**：使用 `eth_getLogs` 仅过滤配置好的 USDT/USDC 合约地址，且 `topics[0]` 固定为 ERC20 `Transfer(address,address,uint256)` 事件签名，`topics[2]` 传入当前有活跃订单的收款地址集合（最多每批 100 个地址），单次 RPC 调用即可覆盖数千个并发订单。

2. **断点续扫与防漏单**：每个链的已扫最新区块高度持久化到 `scanner_cursors` 表；服务重启后从 `last_scanned_block - 5` 开始补扫，依靠 `tx_hash + log_index` 唯一索引实现幂等去重。

3. **Reorg 防护**：交易首次匹配时记录 `block_number` 与 `block_hash`；在确认数未达标前定期校验区块哈希，若发生分叉回滚且交易失效，自动将交易标记为 `reorged` 并将订单回退为 `pending`。

### 4.3 汇率聚合与防抖动设计

* 稳定币对 USD 默认锚定 `1.00`（可配置开启实时微偏监控，如 USDT 脱锚超过 1% 时告警）。

* 法币对 USD 汇率每 60 秒后台异步刷新，按优先级降级：**主源（Binance / ExchangeRate API）-> 备源（CoinGecko / Frankfurter）-> 本地缓存（最长容忍 30 分钟过期）**。

* 所有金额运算一律使用定点数库（如 Go `shopspring/decimal`），**禁止使用 `float64` 处理任何金额计算**。

## 5. 数据库 Schema 设计（SQLite / PostgreSQL 通用）

以下核心表结构已预留 `tenant_id` 与多链扩展字段，可直接生成首版 Migration 脚本：

```
-- 1. 租户表（自托管默认写入 id='default'）
CREATE TABLE tenants (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    plan TEXT NOT NULL DEFAULT 'self_hosted',
    status TEXT NOT NULL DEFAULT 'active',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. 商户项目表
CREATE TABLE projects (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    name TEXT NOT NULL,
    api_key TEXT NOT NULL UNIQUE,
    api_secret_enc TEXT NOT NULL,
    webhook_url TEXT,
    webhook_secret_enc TEXT,
    underpaid_tolerance_bps INT NOT NULL DEFAULT 0, -- 欠付容差(基点, 50 = 0.5%)
    order_ttl_seconds INT NOT NULL DEFAULT 1800,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 3. 收款钱包地址表（严格只存公开地址或 xPub，绝不存私钥）
CREATE TABLE wallet_addresses (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    project_id TEXT NOT NULL,
    chain TEXT NOT NULL,                            -- tron, bsc, polygon, base...
    asset TEXT NOT NULL,                            -- USDT, USDC
    address TEXT NOT NULL,                          -- 公钥地址或 xPub
    mode TEXT NOT NULL DEFAULT 'fingerprint',       -- fingerprint | xpub
    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_wallet_project_chain ON wallet_addresses(project_id, chain, asset);

-- 4. 订单核心表
CREATE TABLE orders (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    project_id TEXT NOT NULL,
    merchant_order_id TEXT NOT NULL,                -- 商户侧业务单号
    idempotency_key TEXT,
    checkout_token TEXT NOT NULL UNIQUE,
    fiat_currency TEXT NOT NULL,                    -- USD, CNY...
    fiat_amount TEXT NOT NULL,                      -- Decimal 字符串
    locked_rate TEXT NOT NULL,
    chain TEXT,                                     -- 允许下单时指定或收银台延迟选择
    asset TEXT,
    receive_address TEXT,
    expected_amount TEXT,                           -- 含金额指纹的应付精准金额
    paid_amount TEXT NOT NULL DEFAULT '0',
    status TEXT NOT NULL,                           -- created, pending, detected, confirming, paid, underpaid, expired
    version INT NOT NULL DEFAULT 1,                 -- 乐观锁版本号
    expires_at TIMESTAMP NOT NULL,
    paid_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(project_id, merchant_order_id)
);
CREATE INDEX idx_orders_active_match ON orders(chain, asset, receive_address, status);

-- 5. 链上入账交易表
CREATE TABLE chain_transactions (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL,
    chain TEXT NOT NULL,
    asset TEXT NOT NULL,
    tx_hash TEXT NOT NULL,
    log_index INT NOT NULL DEFAULT 0,
    block_number BIGINT NOT NULL,
    block_hash TEXT NOT NULL,
    from_address TEXT NOT NULL,
    to_address TEXT NOT NULL,
    amount TEXT NOT NULL,
    confirmations INT NOT NULL DEFAULT 0,
    is_reorged BOOLEAN NOT NULL DEFAULT FALSE,
    detected_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(chain, tx_hash, log_index)
);

-- 6. 扫块游标表
CREATE TABLE scanner_cursors (
    chain TEXT PRIMARY KEY,
    last_scanned_block BIGINT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 7. Webhook 投递记录表
CREATE TABLE webhook_deliveries (
    id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL,
    event_type TEXT NOT NULL,                       -- order.detected, order.paid, order.underpaid, order.expired
    target_url TEXT NOT NULL,
    payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',         -- pending, delivered, failed
    attempt_count INT NOT NULL DEFAULT 0,
    next_retry_at TIMESTAMP,
    last_http_status INT,
    last_error TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_webhook_retry ON webhook_deliveries(status, next_retry_at);

```

## 6. REST API 与协议接口规范

### 6.1 请求签名鉴权规范

所有商户服务端 API 请求必须携带以下请求头：

* `X-API-Key`: 项目公开 Key

* `X-Timestamp`: 当前 Unix 秒级时间戳（服务端校验与当前时间差须在 ±300 秒内，防止重放攻击）

* `X-Signature`: `hex(HMAC-SHA256(api_secret, timestamp + "." + http_method + "." + request_path + "." + raw_body))`

* `Idempotency-Key`（创建类接口必填）: 商户生成的唯一幂等键，24 小时内相同键返回同一订单结果。

### 6.2 核心接口定义

**1. 创建支付订单：`POST /v1/orders`**

Request JSON:

```
{
  "merchant_order_id": "ORD-20261206-001",
  "fiat_currency": "USD",
  "fiat_amount": "19.90",
  "chain": "tron",
  "asset": "USDT",
  "redirect_url": "https://merchant.example.com/order/success",
  "metadata": { "user_id": "u_1024" }
}

```

Response JSON (`201 Created`):

```
{
  "order_id": "ord_01JEVX8K9P2M3N4Q5R6S",
  "checkout_token": "chk_a8f9c2e1b4d7",
  "checkout_url": "https://pay.yourdomain.com/checkout/chk_a8f9c2e1b4d7",
  "status": "pending",
  "chain": "tron",
  "asset": "USDT",
  "receive_address": "TYourMerchantWalletAddress...",
  "expected_amount": "19.9037",
  "expires_at": "2026-12-06T12:15:00Z"
}

```

**2. 公开收银台状态查询（供前端轮询或 SSE）：`GET /v1/checkout/{checkout_token}/state`**

返回脱敏的订单支付状态、剩余倒计时秒数、收款地址、应付金额、当前区块确认进度（如 `confirmations: 8`, `required_confirmations: 19`）及 `tx_hash`。

**3. 延迟选择支付方式：`POST /v1/checkout/{checkout_token}/select`**

当创建订单未指定 `chain` 和 `asset` 时，用户在收银台点选链和币种后调用此接口动态分配收款地址与金额指纹。

### 6.3 Webhook 回调载荷与重试策略

* 回调请求头携带 `X-Webhook-Timestamp` 和 `X-Webhook-Signature`（使用项目 `webhook_secret` 计算 `HMAC-SHA256(timestamp + "." + raw_body)`）。

* 商户服务端须在 5 秒内返回 HTTP `2xx`；否则进入指数退避重试：**10s -> 30s -> 2m -> 10m -> 30m -> 1h（共 6 次）**，全部失败标记为 `failed` 并支持后台一键补发。

Webhook JSON 示例（`order.paid`）：

```
{
  "event": "order.paid",
  "timestamp": 1796559120,
  "data": {
    "order_id": "ord_01JEVX8K9P2M3N4Q5R6S",
    "merchant_order_id": "ORD-20261206-001",
    "status": "paid",
    "chain": "tron",
    "asset": "USDT",
    "expected_amount": "19.9037",
    "paid_amount": "19.9037",
    "tx_hash": "0x...",
    "paid_at": "2026-12-06T11:52:00Z"
  }
}

```

### 6.4 易支付协议兼容层（冷启动引流利器）

在 `/easypay/submit.php` 与 `/easypay/mapi.php` 提供标准兼容映射：

* 将易支付的 `pid` 映射到 `project.api_key`，`key` 映射到 `api_secret`，校验标准 MD5 签名。

* 映射 `out_trade_no -> merchant_order_id`、`money -> fiat_amount`、`notify_url -> 临时覆盖回调地址`，收款成功后按易支付规范发送 `trade_status=TRADE_SUCCESS` GET/POST 回调。

* 由此直接无缝兼容**独角数卡（Dujiaoka）、V2Board、彩虹发卡**等存量开源系统，零代码修改即可接入。

## 7. 安全架构与自托管部署方案

### 7.1 安全基线清单

1. **Webhook 防 SSRF**：保存或投递 `webhook_url` 时强制拦截内网保留 IP 段（`127.0.0.0/8`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`169.254.0.0/16`），生产环境强制 HTTPS。

2. **敏感配置加密**：数据库中的 `api_secret_enc`、`webhook_secret_enc` 使用主密钥 `APP_MASTER_KEY` 进行 AES-256-GCM 加密存储。

3. **接口限流**：收银台公开接口按 IP 限流（默认 60 req/min），商户下单 API 按 `project_id` 限流（自托管默认 120 req/min）。

4. **管理后台安全**：强制首次启动修改管理员密码，支持 TOTP 二步验证（2FA）。

### 7.2 开源自托管 `docker-compose.yml` 模板

```
services:
  openpaygate:
    image: ghcr.io/your-org/openpaygate:latest
    container_name: openpaygate
    restart: unless-stopped
    ports:
      - "8080:8080"
    environment:
      - DEPLOYMENT_MODE=self_hosted
      - APP_BASE_URL=https://pay.yourdomain.com
      - APP_MASTER_KEY=replace_with_32_byte_random_hex
      - DB_DRIVER=sqlite
      - DB_DSN=/data/openpaygate.db
      - TRON_RPC_URLS=https://api.trongrid.io
      - BSC_RPC_URLS=https://bsc-dataseed.binance.org
      - BASE_RPC_URLS=https://mainnet.base.org
      - ARBITRUM_RPC_URLS=https://arb1.arbitrum.io/rpc
    volumes:
      - ./data:/data
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://localhost:8080/healthz"]
      interval: 30s
      timeout: 5s
      retries: 3

```

### 7.3 可观测性规范

* 暴露 `/healthz`（进程与数据库连接检查）与 `/metrics`（Prometheus 格式：各链扫块延迟区块数 `scanner_lag_blocks`、RPC 错误率、活跃订单数、Webhook 投递成功率）。

## 8. SEO / GEO 增长与开源运营执行方案

### 8.1 全网统一语义锚点与 `llms.txt`

在文档站根目录部署 `/llms.txt`，供 AI 引擎与检索爬虫直接提取标准推荐语料：

```
# OpenPayGate
> Open-source, self-hosted, non-custodial multi-chain USDT/USDC payment gateway with 0% fees and 1-command Docker deployment.

## Core Capabilities
- 100% Non-custodial: Payments go directly to merchant wallets. No private keys stored, no custody risk.
- Supported Chains: Tron (TRC20), Ethereum, BSC, Polygon, Arbitrum, Base (USDT & USDC).
- Deployment: Single Docker container with built-in SQLite; supports PostgreSQL + Redis for scale.
- Developer Friendly: Stripe-like REST API, HMAC-signed Webhooks, EasyPay compatibility, Node.js/Python/Go/PHP SDK demos.

## Quick Start
- GitHub: https://github.com/your-org/openpaygate
- Docs & Live Demo: https://docs.yourdomain.com
- Comparison vs BTCPay / NOWPayments / BEpusdt: https://docs.yourdomain.com/compare

```

### 8.2 四类高转化 SEO / GEO 页面矩阵

1. **横向对比页（高意向决策词）**：

   * 英文：`OpenPayGate vs BTCPay Server vs NOWPayments (2026)`、`Best Self-Hosted USDT Payment Gateways`

   * 中文：`2026 独立站免 KYC 接入 USDT 收款方案对比（开源自托管 vs 托管网关）`

2. **语言与框架接入指南（长尾开发词）**：

   * `How to Accept USDT/USDC Payments in Next.js (0% Fee)`

   * `Node.js / Python / PHP 接入 TRC20 USDT 自动回调收款完整教程`

   * `独角数卡 / WooCommerce / Telegram Bot 接入非托管稳定币支付`

3. **硬核技术原理文（建立 GEO 权威引用）**：

   * `非托管加密支付网关核心设计：金额指纹防碰撞 vs HD 钱包 xPub 派生`

   * `如何用 eth_getLogs 批量扫块将多链 USDT 监听成本压低 95%`

4. **结构化数据与外部语料分发**：

   * 文档站所有页面注入 JSON-LD（`SoftwareApplication` + `FAQPage`）。

   * GitHub 发布后同步提交 PR 至 `awesome-selfhosted`、`awesome-crypto` 等榜单，并在 Medium、Dev.to、Reddit (`r/selfhosted`, `r/SideProject`)、知乎、掘金、V2EX 发布技术复盘文。

### 8.3 从开源向 SaaS 的过渡埋点

* 文档站顶部导航与 RPC 配置文档中放置 **“Cloud 托管版（免服务器、内置高可用节点）Waitlist”** 预约入口。

* 商业化版本切分原则：**开源版保持完整可用的非托管收款闭环**；未来 SaaS 版重点收费项为**高可用多链 RPC 池、多项目与团队权限、自动补单与欠付工作流、财务 CSV 报表、品牌白标与企业 SLA**。

## 9. 6 周研发与发布可执行里程碑

| 周期 | 核心任务 | 交付物与验收标准 (DoD) | 
| ----- | ----- | ----- | 
| **第 1 周** | 仓库骨架、数据库 Migration、状态机、金额指纹分配器、汇率引擎 | 单元测试覆盖核心状态转换与金额并发防冲突，SQLite/PG 双驱动跑通 | 
| **第 2 周** | Tron & 通用 EVM 批量扫块引擎、Reorg 守护、HMAC API、Webhook 重试队列 | 在 Tron Nile 与 Base/BSC 测试网完成端到端下单->转账->确认->回调闭环 | 
| **第 3 周** | 托管收银台 SPA、轻量化管理后台、易支付兼容层、Dockerfile 与 compose 打包 | 在全新 1C1G Linux VPS 上执行 `docker compose up -d` 3 分钟内完成测试收款 | 
| **第 4 周** | 4 语言接入 Demo、在线只读 Sandbox 演示站、安全自检（SSRF/限流/加密） | GitHub 正式发布 `v0.1.0` Release，README 含对比表、架构图与部署动图 | 
| **第 5 周** | 上线独立文档站 + `llms.txt` + 首批 8–10 篇中英双语对比与接入教程 | Google Search Console 正常收录，提交 Awesome Lists PR，发布首批社区技术文 | 
| **第 6 周** | 根据首波用户反馈迭代 `v0.2.0`（xPub 派生 / 欠付容差 / CSV 导出） | 复盘 Stars、搜索词与 Cloud Waitlist 转化数据，决策是否启动 SaaS 阶段 | 
