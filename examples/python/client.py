import hashlib
import hmac
import json
import os
import time
import urllib.request

BASE_URL = os.getenv("OPG_BASE_URL", "http://localhost:8080").rstrip("/")
API_KEY = os.getenv("OPG_API_KEY", "pk_replace_me")
API_SECRET = os.getenv("OPG_API_SECRET", "replace_me")
WEBHOOK_SECRET = os.getenv("OPG_WEBHOOK_SECRET", "replace_me")


def sign_request(secret: str, timestamp: str, method: str, path: str, raw_body: str) -> str:
    msg = f"{timestamp}.{method}.{path}.{raw_body}".encode("utf-8")
    return hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def create_order(payload: dict, idempotency_key: str) -> dict:
    path = "/v1/orders"
    method = "POST"
    raw_body = json.dumps(payload, separators=(",", ":"))
    ts = str(int(time.time()))
    sig = sign_request(API_SECRET, ts, method, path, raw_body)

    req = urllib.request.Request(
        url=f"{BASE_URL}{path}",
        data=raw_body.encode("utf-8"),
        method=method,
        headers={
            "Content-Type": "application/json",
            "X-API-Key": API_KEY,
            "X-Timestamp": ts,
            "X-Signature": sig,
            "Idempotency-Key": idempotency_key,
        },
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        return json.loads(resp.read().decode("utf-8"))


def verify_webhook(timestamp: str, raw_body: str, signature_header: str) -> bool:
    expected = hmac.new(
        WEBHOOK_SECRET.encode("utf-8"),
        f"{timestamp}.{raw_body}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected, signature_header or "")


if __name__ == "__main__":
    order = create_order(
        {
            "merchant_order_id": f"ORD-{int(time.time())}",
            "fiat_currency": "USD",
            "fiat_amount": "19.90",
            "chain": "base",
            "asset": "USDC",
        },
        idempotency_key=f"idem-{int(time.time())}",
    )
    print("Created order:", json.dumps(order, indent=2))
