# 开源非托管多链稳定币支付网关 — 项目立项与技术开发架构文档 (v1.1)

* **项目代号**：OpenPayGate（正式品牌名与域名待最终确定）
* **文档版本**：v1.1（架构审查修订版 — 可执行工程基线）
* **文档日期**：2026-12-06
* **开源协议**：AGPL-3.0（核心开源自托管；README 显式声明通过 HTTP API / Webhook 集成不触发传染）+ 商业许可（后续 SaaS / 企业私有化扩展）
* **核心对标**：[DujiaoPay](https://www.dujiaopay.com/)（闭源非托管稳定币支付网关）、BTCPay Server、BEpusdt

> **v1.1 核心修订摘要**：
> 1. 解决**金额指纹与欠付容差逻辑冲突**（容差仅在 `xPub` 独立地址模式启用）。
> 2. 引入**过期宽限期（Grace Period）**与**孤儿入账流水（Unmatched Transactions）**机制，防止临界超时漏单与交易所提币扣费无法对账。
> 3. 明确**Transactional Outbox 事务一致性**、**纯净领域层依赖倒置（防循环依赖）**、**`modernc.org/sqlite` 无 CGO 静态编译**与**读写分离连接池**。
> 4. 收紧安全基线：底层 `DialContext` 防 DNS Rebinding SSRF（含 IPv6 与禁用重定向）、易支付独立密钥开关与 `notify_url` 强制校验。
> 5. 统一版本功能矩阵与 6 周排期，对 v0.1.0 做务实减法（SQLite 优先、聚焦稳定币、Vite SPA 替代 Next.js 嵌入、内置 `healthcheck` 子命令）。

---

## 1. 项目概述与战略目标

### 1.1 产品定位与核心价值

本项目是一款**开源、可自托管、100% 非托管（Non-custodial）的多链稳定币支付网关**。资金由付款人直接转入商户自有链上钱包地址，系统**不生成托管钱包、不持有任何私钥、不设资金池、不抽交易佣金**，仅提供订单生成、支付金额指纹/子地址分配、链上区块监听与 Reorg 安全确认、托管/无头收银台以及 HMAC 签名 Webhook 回调。

与闭源的 [DujiaoPay](https://www.dujiaopay.com/)（SaaS 月付 \$10–\$50、独立部署 \$300/月，参见 [DujiaoPay 定价页](https://www.dujiaopay.com/pricing)）相比，本项目采用 **Open-Core + SaaS** 路线：

1. **第一阶段（自助开源 + SEO/GEO 获客）**：提供 Docker 一条命令部署的极简开源版，配合高质量中英双语文档站、对比测评与 `llms.txt`，实现用户通过搜索引擎与 AI（SEO/GEO）搜索“接入数字货币收款 / 开源 USDT 支付网关”时优先发现并推荐本项目。
2. **第二阶段（Cloud SaaS 验证）**：在开源架构基础上无缝启用多租户 SaaS 模式，面向怕折腾服务器与 RPC 限流的商户提供免运维托管版（固定订阅费，0% 交易抽成）。
3. **第三阶段（商业化变现）**：形成“开源引流 -> Cloud 订阅 -> 企业白标授权”闭环。

### 1.2 阶段性验证指标（SaaS 启动阈值）

在投入多租户 SaaS 计费开发前，需先通过开源与内容获客验证以下至少两项指标：

* GitHub 仓库 Stars >= 300–500，且出现真实社区 Issue / PR。
* 官方文档站自然搜索月独立访客（UV）>= 3,000。
* 文档站 Cloud Waitlist（免运维托管版预约）收集到 >= 100 个真实开发者/商户邮箱。

### 1.3 合规与开源协议红线（全周期强制遵守）

1. **纯软件工具定位**：绝不接触用户私钥、绝不代收代付、绝不提供资金归集托管或法币兑换服务。
2. **零流水抽成**：未来 SaaS 与企业版仅收取固定周期软件订阅费/技术支持费，严禁按交易金额比例抽佣。
3. **服务条款声明**：开源仓库与官网显式声明项目仅为链上交易监听与状态通知软件，严禁用于任何违法违规业务。
4. **AGPL-3.0 商业友好澄清**：在仓库 `LICENSE-FAQ` 与 README 中显式说明“外部业务系统通过 REST API / Webhook / 易支付协议接入本网关不触发 AGPL 开源传染，仅修改并对外托管/分发网关服务端代码时需遵守 AGPL-3.0”。

---

## 2. 产品功能规格（PRD 与迭代边界）

### 2.1 版本功能矩阵（与第 9 节排期完全对齐）

| 模块 | v0.1.0 开源 MVP（第 1–4 周） | v0.2.0 开源增长版（第 6 周） | v1.0 Cloud SaaS 版（达标后启动） |
| :--- | :--- | :--- | :--- |
| **公链与代币** | Tron (`USDT` TRC20) + 通用 EVM 引擎（首批内置配置 BSC / Base `USDT` & `USDC`，其余 EVM 链可配置热扩展） | 启用 Ethereum / Polygon / Arbitrum 预设 + 新增 Solana (`USDC`/`USDT`) | 全链支持 + 内置多节点高可用 RPC 池 |
| **数据存储** | SQLite (WAL 模式，纯 Go 无 CGO) + 完整 Repository 接口抽象 | 补齐 PostgreSQL 16+ 驱动与 Redis Locker/Queue | PostgreSQL RLS 多租户隔离 + Redis 集群 |
| **入账识别模式** | 金额指纹（随机尾数防碰撞 + 数据库局部唯一索引兜底） | 新增 xPub / Watch-only HD 子地址派生 | 双模式自由切换 + 自动降级 |
| **收银台能力** | 托管收银台（二维码、一键复制、倒计时、MetaMask/TronLink 唤起、交易所提币扣费提示）+ Headless API | WalletConnect 集成、多语言切换（中/英）、深浅色主题、延迟选链/切换链 | 去品牌白标、自定义域名 |
| **异常与风控** | 过期宽限期（Grace Period）、孤儿入账流水记录与后台一键补单、防重放、Reorg 回退 | 欠付/超付容差策略（仅限 xPub 模式）、异常 Telegram/Discord 告警 | 团队权限审计、企业级风控规则 |
| **生态与对账** | 易支付协议兼容层（独立开关与密钥）、4 语言 SDK Demo | WooCommerce / Telegram Bot 插件、CSV 财务导出 | 多租户配额限流、自助订阅计费（稳定币/Stripe） |

### 2.2 支持公链、代币与链元数据规范

所有链与代币参数统一收口在 `internal/chain/registry.go`，**严禁在业务代码中硬编码合约地址或代币精度（Decimals）**。注意不同链的代币精度存在显著差异（如 BSC 上 USDT/USDC 为 18 位，其余主流链为 6 位）：

| 公链标识 (`chain`) | 链系 | 支持代币 (`asset`) | 精度 (`decimals`) | 默认安全确认数 | 重启回退块数 | 扫块策略 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `tron` | Tron | `USDT` (TRC20) | 6 | 19 | 20 | 按块/事件拉取（建议配置免费 TronGrid API Key） |
| `bsc` | EVM | `USDT`, `USDC` | **18** | 15 | 20 | `eth_getLogs` 自动分片批量扫块（单批 <= 200 块） |
| `base` | EVM | `USDC` | 6 | 20 | 25 | `eth_getLogs` 自动分片批量扫块（单批 <= 500 块） |
| `ethereum` (配置启用) | EVM | `USDT`, `USDC` | 6 | 20 | 25 | `eth_getLogs` 自动分片批量扫块 |
| `polygon` (配置启用) | EVM | `USDC`, `USDT0` | 6 | 64–128 | 128 | `eth_getLogs` 自动分片批量扫块 |
| `arbitrum` (配置启用) | EVM | `USDC`, `USDT0` | 6 | 20 | 25 | `eth_getLogs` 自动分片批量扫块 |
| `solana` (v0.2) | Solana | `USDC`, `USDT` | 6 | Finalized (32) | — | 按监控地址轮询/订阅 Signatures |

> **注**：v0.1.0 聚焦稳定币（ERC20/TRC20），**暂不支持原生币（TRX/ETH/BNB）**，以保持扫块解析逻辑简洁稳定。

### 2.3 核心业务规则

1. **汇率锁定**：创建订单时按实时汇率将法币（默认支持 USD、CNY、HKD、EUR、GBP、JPY）换算为稳定币基准金额，并在订单有效期内（默认 15–30 分钟，可配置）锁定。
2. **金额指纹防碰撞（随机池 + DB 局部唯一索引）**：
   * 同一 `(chain, asset, receive_address)` 在活跃窗口内，从 `[0.0001, 0.0999]`（或按基准精度配置）尾数池中**随机选取未占用尾数**（相比顺序递增更能防并发冲突，且避免泄露商户实时单量）。
   * 若当前尾数池占用率超 80%，向上扩展区间（同时设置最大偏移上限如 `<= 1%` 且不超过 `0.50 USDT`，防止极小额订单溢价过高）。
   * 数据库层通过 **Partial Unique Index** 兜底防碰撞，订单进入终态且过宽限期后释放占用。
3. **过期宽限期（Grace Period）与孤儿入账**：
   * 订单超过 `expires_at` 后标记为 `expired`，但在后续 `grace_period`（默认 30 分钟）内若链上收到精确匹配转账，系统记录交易并触发 `order.late_paid` 事件（不自动发货，由商户后台确认或按配置自动放行）。
   * 所有打入商户监控地址、但无法匹配活跃订单的转账（如用户从交易所提币被扣手续费导致金额偏差），均写入 `chain_transactions`（`order_id = NULL`，标记为 `unmatched`），商户可在后台查看并一键关联订单补单。
4. **欠付/超付容差（v0.2，强约束）**：
   * **仅允许在 `xPub` 独立子地址模式下启用**，避免与金额指纹模式产生归属冲突。
   * 实付金额在容差内自动判为 `paid`；超出容差欠付判为 `underpaid` 并发送 Webhook。

---

## 3. 系统总体技术架构与代码架构（Clean / Hexagonal + Single Codebase）

### 3.1 技术选型与关键决策

* **后端语言与框架**：**Go 1.23+** + **Chi**（标准库 `net/http` 兼容、轻量中间件生态，适合单二进制低内存运行）。
* **数据存储与驱动**：
  * 自托管默认 **SQLite (WAL 模式)**，强制使用纯 Go 驱动 **`modernc.org/sqlite`**（**`CGO_ENABLED=0` 零 CGO 静态编译**，轻松构建 `linux/amd64` + `linux/arm64` 多架构极小镜像）。
  * SQLite 连接池采用**读写分离配置**：写连接池 `MaxOpenConns(1)`，读连接池 `MaxOpenConns(4)`，启动强制执行 `PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;`。
  * 生产/SaaS 模式支持 **PostgreSQL 16+**（v0.2 补齐实现），数据库迁移统一使用 **`goose`**，SQL 访问层采用标准库 **`database/sql` + 轻量手写 SQL**（对双库事务 `RunInTx` 与局部唯一索引控制力最强），严格通过共享集成测试套件验证双库行为一致。
* **缓存与任务队列**：自托管模式使用进程内 `MemoryLocker` + DB Outbox 轮询（零 Redis 依赖）；SaaS 模式切换为 **Redis 7+**。
* **前端工程（明确分离）**：
  * **收银台 + 轻量化管理后台（`web/`）**：采用 **Vite + React + TypeScript + Tailwind CSS**（纯 SPA 静态产物，通过 Go `embed.FS` 打入单一二进制，Go 路由做 SPA Fallback，避免 Next.js 静态导出动态路由的复杂性）。
  * **独立文档站（`docs-site/`）**：采用 **Astro / Fumadocs** 部署在 Cloudflare Pages / Vercel，原生优化 SEO、JSON-LD 与 `llms.txt`。

### 3.2 双模式切换机制（依赖注入边界）

通过环境变量 `DEPLOYMENT_MODE=self_hosted | saas` 在 `cmd/server/wire.go`（或显式手动 DI）装配不同基础设施实现，业务领域层完全无感知：

* `Store`：`SQLiteStore`（v0.1） vs `PostgresStore`（v0.2）
* `Locker`：`MemoryLocker` vs `RedisLocker`
* `RpcPool`：`UserConfigRpcPool` vs `ManagedMultiNodeRpcPool`
* `QuotaGuard`：`NoopQuotaGuard` vs `PlanQuotaGuard`

### 3.3 系统总体架构与依赖方向规范

系统严格遵循单向依赖原则，杜绝 `scanner <-> order` 循环依赖，同时确保 100% 非托管资金直达商户钱包：

```mermaid
flowchart TB
    subgraph External["外部接入方与用户"]
        Merchant["商户业务系统 (Node / Python / Go / PHP)"]
        EasyPaySys["存量生态 (独角数卡 / V2Board / 彩虹发卡)"]
        Payer["付款人钱包 (TronLink / MetaMask / 交易所)"]
        AdminUser["商户管理员浏览器"]
    end

    subgraph Binary["OpenPayGate 单二进制服务 (Go 1.23+, CGO_ENABLED=0)"]
        subgraph Edge["HTTP 接入层 (Chi Router)"]
            V1API["REST & Checkout API (/v1/* + SSE)"]
            EasyPayAPI["易支付兼容层 (/easypay/submit.php)"]
            AdminAPI["管理后台 API (/admin/api/*, Cookie+CSRF)"]
            SPA["内嵌 Vite React SPA (embed.FS)"]
        end

        subgraph Core["核心业务与领域层 (单向依赖 internal/domain)"]
            OrderSvc["订单服务 & 随机金额指纹 (internal/order)"]
            RateSvc["多源汇率聚合 (internal/rate)"]
            SettleSvc["结算协调引擎: 匹配 / 孤儿流水 / Reorg / 宽限期 (internal/settlement)"]
            Security["安全基线: AES-GCM / HMAC / 防 DNS Rebinding SSRF"]
            ChainReg["链注册表: 合约 / Decimals / 地址规范化 (internal/chain)"]
        end

        subgraph Workers["后台异步引擎 (Graceful Shutdown)"]
            ScanMgr["多链扫块调度器 (internal/scanner/manager)"]
            RPCPool["多节点 RPC 熔断池 (EVM 分片 / Tron)"]
            WHWorker["Outbox Webhook 投递器 (指数退避重试)"]
        end
    end

    subgraph Storage["数据持久层 (Repository 接口抽象)"]
        SQLite["SQLite WAL (modernc.org/sqlite, 写1/读4池, 局部唯一索引)"]
        PG["PostgreSQL 16+ & Redis (v0.2 / SaaS 模式)"]
    end

    subgraph Blockchain["公链网络与商户自有钱包"]
        RPC["多链 RPC 节点 (TronGrid / BSC / Base / EVM)"]
        MerchantWallet["商户自有链上钱包 (仅存公钥/xPub, 绝不存私钥)"]
    end

    Payer -. "100% 非托管直转稳定币 (USDT/USDC)" .-> MerchantWallet
    Merchant -->|"HMAC-SHA256"| V1API
    EasyPaySys -->|"独立 MD5 密钥"| EasyPayAPI
    Payer -->|"扫码 / 选链 / SSE"| SPA
    SPA --> V1API
    AdminUser --> SPA
    SPA --> AdminAPI

    V1API --> OrderSvc
    EasyPayAPI --> OrderSvc
    AdminAPI --> SettleSvc
    OrderSvc --> RateSvc
    OrderSvc --> ChainReg
    OrderSvc --> Security

    OrderSvc --> SQLite
    SettleSvc -->|"RunInTx 原子事务 (Outbox)"| SQLite
    WHWorker -->|"认领待发任务"| SQLite
    WHWorker -->|"防 SSRF HTTP Client + HMAC"| Merchant

    ScanMgr --> RPCPool
    RPCPool -->|"eth_getLogs 分片 / TRC20 查询"| RPC
    RPC -. "链上 Transfer 事件" .- MerchantWallet
    ScanMgr -->|"TransferHandler 接口回调"| SettleSvc
    SQLite -. "v0.2 接口平滑切换" .-> PG
```

**非托管收款、Reorg 防护与 Transactional Outbox 结算时序**：

```mermaid
sequenceDiagram
    actor Payer as 付款人
    participant Merchant as 商户服务端
    participant API as OpenPayGate API
    participant DB as SQLite (WAL + Outbox)
    participant Scanner as 多链扫块 & 结算引擎
    participant Chain as 公链 / 商户自有钱包
    participant Webhook as Webhook Worker

    Merchant->>API: POST /v1/orders (HMAC + Idempotency-Key)
    API->>DB: 锁定汇率 + 分配随机金额指纹 (局部唯一索引防碰撞)
    API-->>Merchant: 返回 checkout_url & expected_amount

    Payer->>API: 打开收银台并建立 SSE 实时监听
    Payer->>Chain: 直接转账稳定币到商户自有钱包 (不经过网关)

    loop 每 4 秒批量扫块
        Scanner->>DB: 查询活跃/宽限期监控地址
        Scanner->>Chain: eth_getLogs 分片 / TRC20 事件拉取
        Chain-->>Scanner: 返回 TransferEvent
    end

    Scanner->>DB: RunInTx: 写入 chain_transactions + 订单 -> detected + Outbox 入队
    API-->>Payer: SSE 推送确认进度

    alt 发生区块分叉回滚 (Reorg)
        Scanner->>DB: 标记 is_reorged=true, 重算有效金额, 订单回退 pending
    else 达到安全确认数
        Scanner->>DB: RunInTx: 订单 -> paid + 释放指纹 + 写入 order.paid Outbox
        Webhook->>DB: 认领 pending 任务 (带租约 locked_until)
        Webhook->>Merchant: POST Webhook (DialContext 防 SSRF + HMAC 签名)
        Merchant-->>Webhook: HTTP 200 OK (失败则 10s~1h 指数退避重试)
    end
```

```text
api (v1 / checkout / admin / easypay) ──┐
                                        ├──▶ service (order / settlement / webhook) ──▶ domain (纯模型/状态机/端口接口)
scanner (manager / evm / tron) ─────────┘                                                    ▲
                                                                                             │
store (sqlite / postgres) + rate + security + chain ─────────────────────────────────────────┘
```

* **`internal/domain`**：零外部框架依赖，仅包含实体、状态机转换校验、错误码与 Repository/Port 接口。
* **`internal/scanner`**：仅负责区块拉取、RPC 故障转移、解析 `TransferEvent` 并回调注入的 `domain.TransferHandler` 接口，**不直接依赖 `order` 或 `webhook` 包**。
* **`internal/settlement`**：实现 `TransferHandler`，负责将链上事件匹配订单、处理 Reorg 回退与金额重算，并在**单个数据库事务（Outbox 模式）**内完成状态推进与 Webhook 任务入队。

### 3.4 标准 Monorepo 仓库目录结构

```text
openpaygate/
├── cmd/
│   └── server/
│       ├── main.go                 # 统一入口（支持 serve / healthcheck / migrate 子命令）
│       └── app.go                  # 显式依赖注入、生命周期编排与 Graceful Shutdown
├── internal/
│   ├── config/                     # 环境变量与 YAML 配置加载、启动前强校验
│   ├── domain/                     # 纯领域模型、状态机、错误码、Port 接口定义
│   ├── chain/                      # 链注册表（合约地址、Decimals、确认数、地址规范化）
│   ├── security/                   # 横切安全：AES-256-GCM、HMAC、TOTP 2FA、防 SSRF HTTP Client
│   ├── store/                      # 数据持久层实现与 Transactional Outbox 支持
│   │   ├── migrations/
│   │   │   ├── sqlite/
│   │   │   └── postgres/
│   │   ├── sqlite/                 # modernc.org/sqlite 读写分离实现
│   │   └── postgres/               # v0.2 实现
│   ├── order/                      # 下单服务、汇率锁定、随机金额指纹分配器、xPub 派生器
│   ├── settlement/                 # 链上入账匹配、孤儿交易记录、Reorg 重算、过期宽限期扫描
│   ├── scanner/                    # 多链扫块引擎
│   │   ├── manager.go              # 每链独立 Goroutine 调度、断点续扫、优雅退出
│   │   ├── rpc_pool.go             # 多节点健康检查、高度差容忍、指数退避熔断
│   │   ├── evm/                    # 通用 EVM eth_getLogs 自动分片扫块
│   │   ├── tron/                   # Tron TRC20 扫块实现
│   │   └── mock/                   # 本地模拟出块/转账/Reorg 引擎（CI 全链路回归测试）
│   ├── webhook/                    # Outbox Worker、HMAC 签名、指数退避重试、投递审计
│   ├── rate/                       # 多源汇率聚合（Binance/Frankfurter/CoinGecko）
│   ├── api/                        # HTTP 路由、鉴权中间件、限流、Handler
│   │   ├── v1/                     # 商户 REST API & Checkout API (含 SSE 状态推送)
│   │   ├── admin/                  # 管理后台 API（Session/JWT + 2FA + 补单/重发）
│   │   └── easypay/                # 易支付协议兼容层（独立开关、独立密钥、SSRF 校验）
│   └── saas/                       # 预留接口：多租户配额、订阅计费（开源版为 Noop）
├── web/                            # Vite + React + Tailwind SPA（embed.FS 打包）
│   ├── src/pages/checkout/         # 托管收银台
│   └── src/pages/admin/            # 轻量化管理后台
├── examples/                       # 多语言接入 Demo（nodejs / python / go / php）
├── docs-site/                      # 独立文档站与博客（Astro/Fumadocs + llms.txt）
├── Dockerfile                      # 多阶段构建（Node -> Go CGO_ENABLED=0 -> distroless/alpine）
├── docker-compose.yml              # 自托管一键部署编排
└── .env.example                    # 完整环境变量模板
```

---

## 4. 核心引擎详细设计

### 4.1 订单状态机规范（含切换链与宽限期）

所有状态变更必须通过 `domain` 状态机校验，并在数据库事务中使用乐观锁（`version` 字段）执行：

| 当前状态 | 允许转换的目标状态 | 触发条件 |
| :--- | :--- | :--- |
| `created` | `pending`, `expired`, `cancelled` | 选定链与币种并分配金额指纹/地址进入 `pending` |
| `pending` | `pending`, `detected`, `expired`, `cancelled` | 允许用户在无入账前于收银台**切换链/币种**（释放旧指纹，重新分配）；发现 0-conf 转账进入 `detected` |
| `detected` | `confirming`, `paid`, `underpaid`, `overpaid`, `pending` | 区块确认推进进入 `confirming`；Reorg 导致所有有效交易回滚时回退 `pending` |
| `confirming` | `paid`, `underpaid`, `overpaid`, `pending` | 达到目标确认数后，按**全部未 Reorg 交易的累计实付金额**判定终态；Reorg 回滚则回退 `pending` |
| `underpaid` | `paid`, `expired` | 商户后台手动确认放行，或用户补齐差额（xPub 模式下自动累加） |
| `expired` | `paid`（仅人工补单 / 宽限期确认） | 超时终态；宽限期内若收到匹配入账触发 `order.late_paid` 告警，支持后台人工补单转为 `paid` |
| `paid` / `overpaid` / `cancelled` | 无（终态） | 释放金额指纹占用，通过 Outbox 触发终态 Webhook |

### 4.2 Transactional Outbox 事务一致性模型

为彻底杜绝“订单已标记 `paid` 但进程崩溃导致 Webhook 丢失”的问题，`Store` 必须提供统一事务边界 `RunInTx`：

1. 在同一个 DB 事务中原子执行：
   * `INSERT/UPDATE chain_transactions`（基于 `(chain, tx_hash, log_index)` 幂等）
   * `UPDATE orders SET status = ..., paid_amount = ..., version = version + 1 WHERE id = ? AND version = ?`
   * `INSERT INTO webhook_deliveries (...) VALUES (...)`（仅当状态产生对外通知事件时）
2. 事务提交成功后，通过非阻塞 channel 通知内存中的 `WebhookDispatcher` 立即投递；若进程重启，Dispatcher 自动扫描 `status='pending' AND next_retry_at <= NOW()` 的记录兜底投递。

### 4.3 多链扫块引擎与 RPC 容错设计

```go
type TransferEvent struct {
    Chain       string // e.g. "bsc", "tron"
    Asset       string // e.g. "USDT", "USDC"
    TxHash      string
    LogIndex    uint32 // 同一笔交易内多条 Transfer Log 唯一区分
    BlockNumber uint64
    BlockHash   string
    FromAddress string // 经 chain.NormalizeAddress 标准化
    ToAddress   string // 经 chain.NormalizeAddress 标准化
    AmountRaw   string // 最小精度大整数字符串，禁止 float64
    Decimals    uint8
    Timestamp   int64
}

type ChainScanner interface {
    ChainID() string
    GetLatestBlock(ctx context.Context) (uint64, error)
    ScanBlockRange(ctx context.Context, fromBlock, toBlock uint64, watchAddresses []string) ([]TransferEvent, error)
    GetTxStatus(ctx context.Context, txHash string) (blockNumber uint64, blockHash string, reverted bool, err error)
}
```

**核心工程要点**：

1. **无缓存一致性风险的匹配策略**：每轮扫块先获取当前有活跃（或处于宽限期）订单的 `watchAddresses` 集合；仅当 `eth_getLogs` 返回命中事件时，再进入 DB 事务精准匹配订单（利用索引 `idx_orders_active_match`），避免维护易漂移的内存订单副本。
2. **EVM 自动分片（Chunking）**：每条链配置 `max_block_range`（如 BSC 200 块、Base 500 块）。服务停机恢复补扫时自动切片拉取；若某公共 RPC 返回 `query returned more than 10000 results` 或跨度超限错误，自动将窗口减半重试。
3. **RPC 熔断与高度差容忍**：多节点 `RpcPool` 对连续失败节点实施指数退避熔断；切换备用节点时若备用节点 `latestBlock < lastScannedBlock`，记录日志并跳过本轮等待追平，不报错退出。
4. **Reorg 防护与优雅退出**：
   * 重启补扫按链配置回退窗口（见 2.2 节，如 BSC 20 块、Polygon 128 块），而非固定回退 5 块。
   * 交易未达安全确认数前，定期校验 `block_hash` 与交易是否被回滚；若某笔交易被标记 `is_reorged=true`，重新汇总该订单下所有 `is_reorged=false` 的有效交易金额并重算状态。
   * 收到 `SIGINT/SIGTERM` 后，按序停止：HTTP 停止接收新请求 -> Scanner 完成当前块处理并持久化游标 -> Webhook Worker 结束当前投递 -> 关闭数据库连接。

### 4.4 汇率聚合与定点数规范

* 稳定币对 USD 默认锚定 `1.00`（支持配置开启脱锚监控，偏差超 1% 触发告警）。
* 法币对 USD 汇率每 60 秒后台异步刷新，按优先级降级：**主源（Binance / ExchangeRate API）-> 备源（Frankfurter / CoinGecko）-> 本地缓存（最长容忍 30 分钟）**。
* 所有金额与汇率计算一律使用 **`shopspring/decimal`**，数据库统一存文本格式高精度十进制串，**全项目禁止使用 `float64` 处理金额**。

---

## 5. 数据库 Schema 设计（v1.1 补全版）

以下 Schema 兼容 SQLite 3.35+ 与 PostgreSQL 16+，补齐了局部唯一索引、孤儿入账、幂等键唯一约束、易支付回调覆盖及 `xPub` 派生游标：

```sql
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
    easypay_enabled BOOLEAN NOT NULL DEFAULT FALSE,  -- 易支付默认关闭，按需开启
    easypay_secret_enc TEXT,                         -- 独立易支付 MD5 密钥，与核心 api_secret 隔离
    underpaid_tolerance_bps INT NOT NULL DEFAULT 0,  -- 欠付容差(基点)，仅 xPub 模式生效
    order_ttl_seconds INT NOT NULL DEFAULT 1800,
    grace_period_seconds INT NOT NULL DEFAULT 1800,  -- 过期宽限期（默认 30 分钟）
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 3. 收款钱包地址表（严格只存公开地址或 xPub，绝不存私钥）
CREATE TABLE wallet_addresses (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    project_id TEXT NOT NULL,
    chain TEXT NOT NULL,                             -- tron, bsc, base...
    asset TEXT NOT NULL,                             -- USDT, USDC
    address TEXT NOT NULL,                           -- 标准化后的公钥地址或 xPub
    mode TEXT NOT NULL DEFAULT 'fingerprint',        -- fingerprint | xpub
    next_derivation_index BIGINT NOT NULL DEFAULT 0, -- xPub 模式派生游标
    is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_wallet_project_chain ON wallet_addresses(project_id, chain, asset, is_enabled);

-- 4. 订单核心表
CREATE TABLE orders (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    project_id TEXT NOT NULL,
    merchant_order_id TEXT NOT NULL,
    idempotency_key TEXT,
    checkout_token TEXT NOT NULL UNIQUE,             -- >= 128-bit CSPRNG 随机串
    fiat_currency TEXT NOT NULL,
    fiat_amount TEXT NOT NULL,
    locked_rate TEXT NOT NULL,
    chain TEXT,
    asset TEXT,
    receive_address TEXT,
    expected_amount TEXT,                            -- 含金额指纹的应付精准金额
    paid_amount TEXT NOT NULL DEFAULT '0',
    required_confirmations INT NOT NULL DEFAULT 0,
    redirect_url TEXT,
    notify_url TEXT,                                 -- 可选覆盖回调地址（必须过 SSRF 校验）
    metadata_json TEXT,                              -- 商户透传 JSON
    status TEXT NOT NULL,                            -- created, pending, detected, confirming, paid, underpaid, overpaid, expired, cancelled
    version INT NOT NULL DEFAULT 1,                  -- 乐观锁版本号
    expires_at TIMESTAMP NOT NULL,
    grace_until TIMESTAMP NOT NULL,                  -- 宽限期截止时间
    paid_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(project_id, merchant_order_id)
);
CREATE INDEX idx_orders_active_match ON orders(chain, asset, receive_address, status);
CREATE UNIQUE INDEX idx_orders_idempotency ON orders(project_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
-- 数据库层局部唯一索引：彻底兜底活跃订单金额指纹防碰撞（SQLite & PG 均原生支持）
CREATE UNIQUE INDEX idx_orders_active_fingerprint
    ON orders(chain, asset, receive_address, expected_amount)
    WHERE status IN ('pending', 'detected', 'confirming')
      AND chain IS NOT NULL AND receive_address IS NOT NULL AND expected_amount IS NOT NULL;

-- 5. 链上入账交易表（支持孤儿入账与一单多笔）
CREATE TABLE chain_transactions (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    project_id TEXT,                                 -- 匹配到监控钱包即可归属项目
    order_id TEXT,                                   -- 可空：NULL 表示未匹配到订单的孤儿入账
    match_status TEXT NOT NULL DEFAULT 'matched',    -- matched | unmatched | manual_bound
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
CREATE INDEX idx_tx_order_id ON chain_transactions(order_id);
CREATE INDEX idx_tx_unmatched ON chain_transactions(project_id, match_status, detected_at);

-- 6. 扫块游标表
CREATE TABLE scanner_cursors (
    chain TEXT PRIMARY KEY,
    last_scanned_block BIGINT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 7. Webhook 投递记录表（Transactional Outbox）
CREATE TABLE webhook_deliveries (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    order_id TEXT NOT NULL,
    event_type TEXT NOT NULL,                        -- order.detected, order.paid, order.underpaid, order.late_paid, order.expired
    target_url TEXT NOT NULL,
    payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',          -- pending, delivering, delivered, failed
    attempt_count INT NOT NULL DEFAULT 0,
    locked_until TIMESTAMP,                          -- 多实例防并发重复投递租约
    next_retry_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_http_status INT,
    last_error TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_webhook_retry ON webhook_deliveries(status, next_retry_at);
```

---

## 6. REST API 与协议接口规范

### 6.1 请求签名鉴权规范

* `X-API-Key`：项目公开 Key
* `X-Timestamp`：Unix 秒级时间戳（允许偏差 ±300 秒）
* `X-Signature`：`hex(HMAC-SHA256(api_secret, timestamp + "." + http_method + "." + request_path + "." + raw_body))`
* `Idempotency-Key`（创建类接口必填）：商户唯一幂等键，相同 `(project_id, idempotency_key)` 幂等返回原订单。

### 6.2 核心接口清单

1. **`POST /v1/orders`**：创建支付订单（支持预先指定 `chain`/`asset` 或留空在收银台延迟选择）。
2. **`GET /v1/orders/{order_id}`**：服务端查询订单与关联交易列表。
3. **`GET /v1/checkout/{checkout_token}/state`**：公开收银台状态查询（同时提供 `GET /v1/checkout/{checkout_token}/events` SSE 实时推送，前端断线自动降级 3–5 秒短轮询）。
4. **`POST /v1/checkout/{checkout_token}/select`**：延迟选择或切换 `chain`/`asset`（仅允许 `created` / `pending` 状态且无链上入账时调用）。

### 6.3 Webhook 回调规范（支持多笔交易）

* 请求头携带 `X-Webhook-Timestamp`、`X-Webhook-Signature`（`HMAC-SHA256(webhook_secret, timestamp + "." + raw_body)`）与 `X-Webhook-Id`（便于商户幂等去重）。
* 商户须在 5 秒内返回 HTTP `2xx`；否则按 **10s -> 30s -> 2m -> 10m -> 30m -> 1h（共 6 次）** 指数退避重试。
* 载荷中同时提供 `tx_hash`（最新有效交易，向下兼容）与 `tx_hashes`（全部有效交易数组，适配补差价多笔入账）。

### 6.4 易支付协议兼容层（安全加固版）

* 路由：`/easypay/submit.php` 与 `/easypay/mapi.php`，按项目粒度**默认关闭**，开启后使用独立 `easypay_secret` 校验 MD5 签名，避免污染核心 `api_secret`。
* 动态传入的 `notify_url` **必须强制经过 7.1 节的底层 SSRF 校验**，拦截非法回调目标。

---

## 7. 安全架构与自托管部署方案

### 7.1 安全基线清单（v1.1 强化）

1. **深度防 SSRF（抗 DNS Rebinding 与重定向绕过）**：
   * 不仅在保存 URL 时做格式校验，更在 Webhook 发送端使用自定义 `http.Transport.DialContext`，在 TCP 建连前对**实际解析出的 IP 地址**进行强校验，全面阻断 IPv4 内网/回环/链路本地（`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`）及 IPv6 保留段（`::1`, `fc00::/7`, `fe80::/10`）。
   * Webhook HTTP Client **禁止自动跟随 30x 重定向**；生产环境强制 HTTPS。
2. **敏感配置加密**：`api_secret_enc`、`webhook_secret_enc`、`easypay_secret_enc` 使用 `APP_MASTER_KEY` 通过 AES-256-GCM 加密存储；启动时校验密钥长度（32 字节 Hex），文档中明确主密钥备份与轮换指引。
3. **接口限流与防枚举**：收银台按 IP 限流（60 req/min），下单 API 按 `project_id` 限流（120 req/min）；`checkout_token` 使用 128-bit 以上 CSPRNG 生成。
4. **管理后台安全**：采用 **HttpOnly + SameSite=Lax/Strict Session Cookie（服务端 DB 存储会话）+ CSRF 防护**，支持即时踢下线；强制首次启动初始化/修改强密码，支持 TOTP 二步验证（2FA）。

### 7.2 开源自托管 `docker-compose.yml` 模板

```yaml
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
      - APP_MASTER_KEY=replace_with_64_hex_chars_32_bytes
      - DB_DRIVER=sqlite
      - DB_DSN=/data/openpaygate.db
      - TRON_RPC_URLS=https://api.trongrid.io
      - TRON_API_KEY=optional_but_recommended_free_trongrid_key
      - BSC_RPC_URLS=https://bsc-dataseed.binance.org
      - BASE_RPC_URLS=https://mainnet.base.org
    volumes:
      - ./data:/data
    healthcheck:
      # 内置二进制子命令，兼容 distroless / scratch 极简镜像
      test: ["CMD", "/openpaygate", "healthcheck"]
      interval: 30s
      timeout: 5s
      retries: 3
```

### 7.3 可观测性规范

* 暴露 `/healthz`（进程与 DB 读写检查）与 `/metrics`（Prometheus：`scanner_lag_blocks`、RPC 错误与熔断率、活跃订单数、孤儿交易数、Webhook 投递成功率）。
* 结构化 JSON 日志（Go 标准库 `log/slog`），全链路注入 `order_id` / `chain` / `tx_hash` 字段。

---

## 8. SEO / GEO 增长与开源运营执行方案

### 8.1 全网统一语义锚点与 `llms.txt`

在独立文档站根目录部署 `/llms.txt`，供 AI 引擎与检索爬虫直接提取标准推荐语料（详见 v1.0 模板，同步更新支持链、无 CGO 单镜像与易支付特性）。

### 8.2 高转化内容与社区分发矩阵

1. **横向对比页**：`OpenPayGate vs BTCPay Server vs NOWPayments (2026)`、`2026 独立站免 KYC 接入 USDT 收款方案对比`。
2. **语言与框架接入指南**：`Next.js / Node.js / Python / PHP 接入 TRC20/EVM USDT 自动回调收款教程`、`独角数卡 / V2Board 零代码接入非托管稳定币支付`。
3. **硬核技术原理文**：`非托管加密支付网关核心设计：金额指纹防碰撞 vs HD 钱包 xPub 派生`、`如何用 eth_getLogs 自动分片将多链 USDT 监听成本压低 95%`。
4. **结构化数据与外部分发**：注入 JSON-LD（`SoftwareApplication` + `FAQPage`），提交 `awesome-selfhosted`、`awesome-crypto`，并在 Dev.to、Reddit (`r/selfhosted`, `r/SideProject`)、知乎、掘金、V2EX 发布技术复盘文。

### 8.3 开源向 SaaS 过渡原则

文档站导航与 RPC 配置指南内置 **Cloud 托管版 Waitlist**。开源版永久保持完整可用的非托管收款闭环；SaaS 重点收费项为**内置高可用多链 RPC 池、多项目与团队审计、自动化欠付工作流、财务 CSV 报表、品牌白标与企业 SLA**。

---

## 9. 6 周研发与发布可执行里程碑（与 2.1 节完全对齐）

| 周期 | 核心任务 | 交付物与验收标准 (DoD) |
| :--- | :--- | :--- |
| **第 1 周** | 仓库骨架、领域层与状态机、SQLite (`modernc.org/sqlite` 读写分离) + Migration、随机金额指纹分配器、汇率引擎 | 核心状态机、并发防冲突与 Outbox 事务单元测试覆盖率达标；Mock Scanner 跑通本地全链路回归测试 |
| **第 2 周** | 链注册表、Tron & EVM（BSC/Base）分片扫块引擎、RPC 熔断、Reorg 与宽限期处理、HMAC API、Outbox Webhook Worker | 在 Tron Nile 与 Base Sepolia / BSC 测试网完成端到端下单 -> 转账 -> 确认 -> 回调闭环，验证孤儿交易记录与 Reorg 回退 |
| **第 3 周** | Vite 托管收银台 SPA（含 SSE + 交易所扣费提示）、轻量化管理后台（含孤儿流水补单）、易支付兼容层、Dockerfile 与 compose 打包 | 在全新 1C1G Linux VPS 执行 `docker compose up -d`，3 分钟内完成测试网收款与易支付回调 |
| **第 4 周** | 4 语言接入 Demo、在线只读 Sandbox 演示站、安全自检（DNS Rebinding SSRF / 限流 / 加密 / 2FA） | GitHub 正式发布 **`v0.1.0` Release**，README 含对比表、架构图、AGPL 澄清与部署动图 |
| **第 5 周** | 上线独立文档站（Astro/Fumadocs）+ `llms.txt` + 首批 8–10 篇中英双语对比与接入教程 | Google Search Console 正常收录，提交 Awesome Lists PR，发布首批社区技术文 |
| **第 6 周** | 根据首波用户反馈迭代 **`v0.2.0`**（PostgreSQL 驱动 / xPub 派生 + 欠付容差 / WalletConnect / CSV 导出） | 复盘 Stars、自然搜索词与 Cloud Waitlist 转化数据，决策是否启动 SaaS 阶段 |
