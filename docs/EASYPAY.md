# EasyPay (易支付) Integration Guide

OpenPayGate natively implements the **EasyPay (`submit.php` / `mapi.php`)** protocol so you can drop it into **Dujiaoka (独角数卡)**, **V2Board**, **XBoard**, **WHMCS**, or any PHP/Node e-commerce system that supports EasyPay — with **0% fees and 100% non-custodial direct-to-wallet settlement**.

---

## 1. Enable EasyPay in OpenPayGate Admin

1. Log in to your Admin Console (`https://pay.yourdomain.com/admin`).
2. Go to **Projects → Create Project**:
   * Check **Enable EasyPay Compatibility**.
   * Save the generated credentials shown once:
     * **`API Key` (`pk_...`)** → used as EasyPay **`PID` (商户 ID)**
     * **`EasyPay Secret`** → used as EasyPay **`Key` (商户密钥)** (isolated from your v1 HMAC `api_secret`)
3. Go to **Wallets → Add Wallet** and add at least one active watch-only wallet address (e.g. Tron `USDT`, BSC `USDT`, or Base `USDC`).

---

## 2. Configure Your Merchant System (Dujiaoka / V2Board / XBoard)

Fill in the EasyPay plugin settings as follows:

| Merchant Field | Value to Enter |
| :--- | :--- |
| **Gateway URL / 接口地址** | `https://pay.yourdomain.com/easypay/` (or `https://pay.yourdomain.com/easypay/submit.php` depending on whether the plugin appends `submit.php`) |
| **API Endpoint (if using MAPI)** | `https://pay.yourdomain.com/easypay/mapi.php` |
| **Merchant ID (`pid`)** | Your Project **`API Key`** (e.g. `pk_abc123...`) |
| **Merchant Key (`key`)** | Your Project **`EasyPay Secret`** |
| **Payment Type (`type`)** | Optional — see mapping table below |

### Supported `type` Parameter Mapping

| `type` Value | Mapped Network & Token |
| :--- | :--- |
| `usdt`, `usdt_trc20`, `trc20` | Tron (`USDT` TRC20) |
| `usdt_bsc`, `bep20` | BNB Smart Chain (`USDT` BEP20) |
| `usdc_base` | Base (`USDC`) |
| *(empty or other, e.g. `alipay`)* | Payer selects from all active wallets on the hosted checkout page |

> **Currency Note**: EasyPay requests default to `CNY` unless a `currency` parameter (e.g. `USD`) is explicitly passed. OpenPayGate automatically fetches live exchange rates to calculate the exact USDT/USDC amount.

---

## 3. Asynchronous Callback (`notify_url`)

When the on-chain payment reaches required confirmations, OpenPayGate automatically sends an EasyPay-standard **`GET`** request to the `notify_url` provided during order creation:

* Parameters included: `pid`, `trade_no`, `out_trade_no`, `type`, `name`, `money`, `trade_status=TRADE_SUCCESS`, `param` (if provided), `sign`, `sign_type=MD5`.
* Your merchant callback endpoint must return HTTP `200` with body containing `success` (case-insensitive).
* Failed callbacks are automatically retried with exponential backoff and can be replayed from **Admin Console → Webhooks**.

---

## 4. Common Troubleshooting

* **`easypay not enabled for this merchant`**: Ensure EasyPay was enabled when creating the project and `pid` matches `api_key`.
* **`invalid md5 signature`**: Double-check you used **`EasyPay Secret`** (NOT `api_secret` or `webhook_secret`).
* **`400 Bad Request` on `notify_url`**: By default (`WEBHOOK_ALLOW_HTTP=false`), OpenPayGate's SSRF guard blocks `http://` and localhost/private IP callback URLs. Use an `https://` public domain for `notify_url` in production.
