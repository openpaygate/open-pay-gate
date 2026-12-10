import React, { useEffect, useState } from 'react';

/** Strictly allows only http:// or https:// URLs (prevents javascript: XSS in <a href>). */
export function safeHttpUrl(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const u = new URL(trimmed, window.location.origin);
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return trimmed;
    }
  } catch {
    // ignore malformed URL
  }
  return undefined;
}

/** Copies text with graceful fallback for non-HTTPS self-hosted deployments. */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function formatMMSS(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/**
 * Isolated leaf countdown timer driven by absolute expiresAt timestamp.
 * Eliminates 1-second full-tree re-renders (and QRCodeSVG redraws) in CheckoutPage.
 */
export function CountdownText({
  expiresAt,
  fallbackSeconds = 0,
  active,
  urgentThreshold = 120,
}: {
  expiresAt?: string;
  fallbackSeconds?: number;
  active: boolean;
  urgentThreshold?: number;
}) {
  const compute = () => {
    if (expiresAt) {
      const ms = Date.parse(expiresAt) - Date.now();
      if (!Number.isNaN(ms)) return Math.max(0, Math.floor(ms / 1000));
    }
    return Math.max(0, fallbackSeconds);
  };

  const [sec, setSec] = useState<number>(compute);

  useEffect(() => {
    setSec(compute());
    if (!active) return;
    const id = window.setInterval(() => setSec(compute()), 1000);
    return () => window.clearInterval(id);
  }, [expiresAt, fallbackSeconds, active]);

  const urgent = active && sec > 0 && sec <= urgentThreshold;
  return (
    <span style={urgent ? { color: 'var(--warn)', fontWeight: 700 } : undefined}>
      {formatMMSS(sec)}
    </span>
  );
}
