# 易支付（EasyPay）接入指南（简体中文）

OpenPayGate 原生兼容标准 **易支付（`submit.php` / `mapi.php`）** 协议，可直接零改动接入 **独角数卡（Dujiaoka）**、**V2Board**、**XBoard**、**WHMCS** 等任何支持易支付的发卡/电商系统——**0% 手续费，100% 非托管直达自有钱包**。

---

## 1. 在 OpenPayGate 后台开启易支付

1. 登录管理后台（`https://pay.yourdomain.com/admin`）。
2. 进入 **商户项目 → 新建项目**：
   * 勾选 **启用易支付协议兼容层**。
   * 妥善保存弹窗中仅展示一次的凭证（若遗忘可在项目列表点击 **轮换密钥** 重新生成）：
     * **`API Key`（`pk_...`）** → 对应易支付的 **商户 ID（`PID`）**
     * **`EasyPay Secret`** → 对应易支付的 **商户密钥（`Key`）**（与 v1 HMAC 密钥物理隔离）
3. 进入 **观察钱包 → 绑定收款钱包**，添加至少一个你的只读公钥地址（如 Tron `USDT`、BSC `USDT`、Base `USDC`）。

---

## 2. 在发卡 / 面板系统中填写配置

以 **独角数卡 / V2Board / XBoard** 的易支付插件为例：

| 插件配置项 | 填写内容 |
| :--- | :--- |
| **接口地址 / Gateway URL** | `https://pay.yourdomain.com/easypay/`（若插件不会自动拼接 `submit.php`，则填 `https://pay.yourdomain.com/easypay/submit.php`） |
| **MAPI 接口地址（如需）** | `https://pay.yourdomain.com/easypay/mapi.php` |
| **商户 ID（`pid`）** | 项目的 **`API Key`**（例如 `pk_abc123...`） |
| **商户密钥（`key`）** | 项目的 **`EasyPay Secret`** |
| **支付方式（`type`）** | 可选，见下方映射表 |

### `type` 参数自动映射规则

| 传入 `type` 值 | 自动选中的公链与稳定币 |
| :--- | :--- |
| `usdt`、`usdt_trc20`、`trc20` | Tron（TRC20 `USDT`） |
| `usdt_bsc`、`bep20` | BNB Smart Chain（BEP20 `USDT`） |
| `usdc_base` | Base（`USDC`） |
| *留空或其他值（如 `alipay` / `wxpay`）* | 跳转到托管收银台，由买家自选已启用的任意公链/币种 |

---

## 3. CNY 汇率设置建议（避免汇率差亏损）

易支付请求默认币种为 `CNY`（除非显式传入 `currency=USD`）。由于官方外汇牌价通常低于 USDT 场外（OTC）实际汇率，建议在 `.env` 中按需配置：

```env
# 方案 A：在实时外汇牌价基础上统一上浮 2%（200 bps）
RATE_MARKUP_BPS=200

# 方案 B：直接设置固定汇率（如 1 USDT = 7.30 CNY）
# RATE_FIXED_OVERRIDES=CNY=7.30
```

---

## 4. 异步回调（`notify_url`）与排查

链上交易达到确认数后，OpenPayGate 会自动向订单的 `notify_url` 发送标准易支付 **`GET`** 回调（含 `trade_status=TRADE_SUCCESS` 与 `MD5` 签名）：

* 商户回调接口返回 HTTP `200` 且响应体包含 `success` 即视为投递成功。
* 若回调失败，系统会自动指数退避重试，也可在后台 **回调日志** 中查看报错原因并一键 **重新投递**。

### 常见报错排查

* **`easypay not enabled for this merchant`**：请在后台项目列表点击开启该项目的易支付开关，并核对 `pid` 是否为 `API Key`。
* **`invalid md5 signature`**：请确认填写的是 **`EasyPay Secret`**，而不是 `API Secret` 或 `Webhook Secret`。
* **`400 Bad Request`（`notify_url` 被拦截）**：生产默认开启 SSRF 防护（`WEBHOOK_ALLOW_HTTP=false`），禁止 `http://` 或内网/本机 IP 回调地址。请确保你的发卡站启用了 `https://` 公网域名。
