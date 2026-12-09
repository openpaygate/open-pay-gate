# Security Policy

Security is foundational to **OpenPayGate**. Because OpenPayGate is a payment gateway designed for real-world stablecoin settlements, we take every vulnerability report seriously.

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `v0.1.x` / `main` | Yes |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, pull requests, or discussions.**

Instead, please report them privately using **GitHub Security Advisories**:

1. Go to the [OpenPayGate Security Advisories](https://github.com/openpaygate/openpaygate/security/advisories/new) page.
2. Provide a clear description of the vulnerability, affected component/version, reproduction steps (or proof of concept), and potential impact.

### Response Timeline

- **Initial acknowledgment**: within **48 hours**.
- **Triage & severity assessment**: within **5 business days**.
- **Fix & coordinated disclosure**: we will coordinate a patch release and credit the reporter (unless anonymity is requested) once a fix is published.

## Security Architecture & Scope

OpenPayGate is **100% non-custodial** and never stores or requests private keys, seed phrases, or wallet signing credentials. Areas of particular security interest include:

- **Settlement & Reorg integrity**: amount fingerprint collisions, double-spend / chain reorganization bypasses, or false-positive transfer matching.
- **Webhook & SSRF protection**: bypassing anti-DNS-rebinding `DialContext` restrictions, HMAC-SHA256 signature verification flaws, or timing attacks.
- **Admin authentication & session security**: TOTP 2FA bypasses, CSRF protection, session fixation, or AES-256-GCM secret storage flaws.
- **EasyPay compatibility layer**: MD5 signature verification or parameter tampering on `/easypay/submit.php` and `/easypay/mapi.php`.

## Deployment Security Checklist

Before exposing OpenPayGate to the public internet:

1. Generate a strong `APP_MASTER_KEY` via `docker compose run --rm openpaygate gen-key` and never commit `.env`.
2. Serve OpenPayGate behind HTTPS (Caddy / Nginx / Cloudflare) and set `SESSION_COOKIE_SECURE=true`.
3. Enable **TOTP 2FA** during first-time Admin setup.
4. Keep Docker images and binaries updated to the latest release tag.
