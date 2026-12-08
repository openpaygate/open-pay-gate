# OpenPayGate REST API & Webhook Reference

OpenPayGate provides a Stripe-style HMAC-SHA256 authenticated REST API for creating and querying stablecoin payment orders, plus a Transactional Outbox Webhook dispatcher.

Zero-dependency client examples are available in [`examples/`](../examples/):
* [Node.js](../examples/nodejs/index.mjs)
* [Python](../examples/python/client.py)
* [Go](../examples/go/main.go)
* [PHP](../examples/php/client.php)

---

## 1. Authentication (HMAC-SHA256)

Every merchant API request under `/v1/orders*` must include:

| Header | Required | Description |
| :--- | :---: | :--- |
| `X-API-Key` | Yes | Project API key (`pk_...`) from Admin Console |
| `X-Timestamp` | Yes | Current Unix timestamp in seconds (must be within ±300s of server time) |
| `X-Signature` | Yes | Lowercase hex `HMAC-SHA256(api_secret, canonical)` |
| `Idempotency-Key` | Recommended | Unique request key for `POST /v1/orders` to safely retry without duplicate orders |

### Canonical String Format

```text
{X-Timestamp}.{HTTP_METHOD}.{REQUEST_PATH}.{RAW_BODY}
```

* `HTTP_METHOD`: Uppercase (`POST`, `GET`)
* `REQUEST_PATH`: Path without query string, e.g. `/v1/orders` or `/v1/orders/ord_123`
* `RAW_BODY`: Exact raw UTF-8 request body string (empty string `""` for `GET`)

Example (Node.js):
```js
const sig = crypto
  .createHmac('sha256', API_SECRET)
  .update(`${timestamp}.POST./v1/orders.${rawBody}`)
  .digest('hex');
```

---

## 2. Endpoints

### `POST /v1/orders` — Create Payment Order

Creates a new order and returns a hosted `checkout_url`. If `chain` and `asset` are omitted, the payer can select any active wallet configured under the project on the checkout page.

**Request Body (`application/json`)**

| Field | Type | Required | Description |
| :--- | :--- | :---: | :--- |
| `merchant_order_id` | string | Yes | Your internal order ID |
| `fiat_currency` | string | Yes | Fiat currency code, e.g. `USD`, `CNY`, `EUR` |
| `fiat_amount` | string | Yes | Decimal string, e.g. `"19.90"` |
| `chain` | string | No | `tron`, `solana`, `bsc`, `base`, `ethereum`, `polygon`, `arbitrum` |
| `asset` | string | No | `USDT`, `USDC` (or `USDT0` on Polygon/Arbitrum) |
| `redirect_url` | string | No | URL shown on "Return to Merchant" button after payment |
| `notify_url` | string | No | Override the project's default Webhook URL (validated against SSRF) |
| `metadata` | object | No | Arbitrary JSON metadata stored with the order |

**Response (`201 Created`)**

```json
{
  "order_id": "ord_01j...",
  "merchant_order_id": "ORD-1001",
  "status": "pending",
  "fiat_currency": "USD",
  "fiat_amount": "19.90",
  "chain": "tron",
  "asset": "USDT",
  "receive_address": "T...",
  "expected_amount": "19.9037",
  "paid_amount": "0",
  "checkout_token": "chk_...",
  "checkout_url": "https://pay.yourdomain.com/checkout/chk_...",
  "expires_at": "2026-12-07T10:30:00Z"
}
```

### `GET /v1/orders/{order_id}` — Query Order

Returns the latest status, `paid_amount`, `tx_hash`, and `confirmations` for an order belonging to the authenticated project.

### Public Checkout Endpoints (Used by Hosted SPA)

* `GET /v1/checkout/{checkout_token}/state` — Fetch current checkout state and available chains.
* `POST /v1/checkout/{checkout_token}/select` — Switch payment chain/asset (`{"chain":"base","asset":"USDC"}`).
* `GET /v1/checkout/{checkout_token}/events` — Server-Sent Events (`text/event-stream`) stream pushing state updates every 2 seconds until terminal status (`paid`, `overpaid`, `expired`, `cancelled`).

### Health & Metrics

* `GET /healthz` — Returns `200 {"status":"ok"}` when SQLite is healthy.
* `GET /metrics` — Prometheus metrics endpoint.

---

## 3. Order Lifecycle Statuses

| Status | Meaning |
| :--- | :--- |
| `pending` | Waiting for payer transfer (exact decimal amount fingerprint assigned) |
| `detected` / `confirming` | On-chain transfer seen; waiting for `RequiredConfirmations` |
| `paid` | Confirmed on-chain with exact amount |
| `overpaid` | Confirmed on-chain with amount greater than expected |
| `underpaid` | Confirmed on-chain with amount less than expected (flagged for manual review) |
| `expired` | Order expired before transfer; grace-period guard still captures late transfers |
| `cancelled` | Manually cancelled |

---

## 4. Webhooks

When an order transitions to a settled state (e.g. `paid`, `overpaid`, `underpaid`), OpenPayGate atomically writes a Webhook job in the same SQLite transaction (Transactional Outbox) and dispatches it via `HTTP POST`.

### Request Headers

| Header | Description |
| :--- | :--- |
| `Content-Type` | `application/json` |
| `X-Webhook-Id` | Unique delivery ID (use for deduplication) |
| `X-Webhook-Timestamp` | Unix timestamp in seconds |
| `X-Webhook-Signature` | Lowercase hex `HMAC-SHA256(webhook_secret, "{X-Webhook-Timestamp}.{RAW_BODY}")` |

### Verifying Signatures

Always verify `X-Webhook-Signature` using a constant-time comparison against the **raw request body** before parsing JSON:

```js
const expected = crypto
  .createHmac('sha256', WEBHOOK_SECRET)
  .update(`${req.headers['x-webhook-timestamp']}.${rawBody}`)
  .digest('hex');
```

### Delivery & Retry Policy

* Your endpoint must respond with any `2xx` HTTP status code within **5 seconds**.
* Redirects (`301`/`302`/`307`) are intentionally blocked for SSRF safety.
* On non-2xx responses or network errors, OpenPayGate retries automatically with exponential backoff:
  `10s → 30s → 2m → 10m → 30m → 1h` (6 retries total).
* Failed deliveries can be inspected and manually replayed anytime from **Admin Console → Webhooks**.
* In production, `WEBHOOK_ALLOW_HTTP=false` blocks `http://` and private/loopback IP targets. Set `WEBHOOK_ALLOW_HTTP=true` only during local development.
