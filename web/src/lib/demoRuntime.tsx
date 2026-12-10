import React, { useEffect, useState } from 'react';
import { IconExternal } from '../icons';

export type DemoLang = 'zh' | 'en';

export type DemoRuntime = {
  demo_mode: boolean;
  ram_mib?: number;
  db_driver?: string;
  chain_id?: number;
  reset_hours?: number;
  next_reset_at?: string;
  webhook_receiver_enabled?: boolean;
  can_reorg?: boolean;
};

export function formatResetCountdown(nextResetAt?: string): string {
  if (!nextResetAt) return '';
  const target = Date.parse(nextResetAt);
  if (Number.isNaN(target)) return '';
  const diffSec = Math.max(0, Math.floor((target - Date.now()) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function useDemoRuntime(): { runtime: DemoRuntime | null; loading: boolean; refresh: () => void } {
  const [runtime, setRuntime] = useState<DemoRuntime | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    fetch('/api/demo/runtime', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : { demo_mode: false }))
      .then((data) => {
        if (alive) setRuntime(data && typeof data.demo_mode === 'boolean' ? data : { demo_mode: false });
      })
      .catch(() => {
        if (alive) setRuntime({ demo_mode: false });
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tick]);

  return { runtime, loading, refresh: () => setTick((t) => t + 1) };
}

export function DemoBanner({ runtime, lang = 'en' }: { runtime: DemoRuntime; lang?: DemoLang }) {
  const [countdown, setCountdown] = useState(() => formatResetCountdown(runtime.next_reset_at));

  useEffect(() => {
    if (!runtime.next_reset_at) return;
    setCountdown(formatResetCountdown(runtime.next_reset_at));
    const timer = window.setInterval(() => {
      setCountdown(formatResetCountdown(runtime.next_reset_at));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [runtime.next_reset_at]);

  if (!runtime.demo_mode) return null;
  const chainId = runtime.chain_id || 8453;
  const ram = typeof runtime.ram_mib === 'number' ? runtime.ram_mib.toFixed(1) : '—';
  const resetHours = runtime.reset_hours || 6;

  return (
    <div className="demo-banner">
      <div className="demo-banner-inner">
        <div className="demo-banner-left">
          <span className="demo-pill">
            <span className="demo-pill-dot" aria-hidden="true" />
            LIVE SANDBOX
          </span>
          <span>
            {lang === 'zh'
              ? `Anvil 私有链 (Chain ${chainId}) · 内存 ~${ram} MiB · ${
                  countdown ? `距重置 ${countdown}` : `每 ${resetHours}h 重置`
                }`
              : `Private Anvil (Chain ${chainId}) · RAM ~${ram} MiB · ${
                  countdown ? `Resets in ${countdown}` : `Resets every ${resetHours}h`
                }`}
          </span>
        </div>
        <div className="demo-banner-actions">
          <a
            href={lang === 'zh' ? 'https://openpaygate.github.io/zh/demo/' : 'https://openpaygate.github.io/demo/'}
            target="_blank"
            rel="noreferrer"
            className="demo-banner-link"
          >
            {lang === 'zh' ? '官网演示导览' : 'Demo Guide'} <IconExternal size={12} />
          </a>
          <a
            href="https://github.com/openpaygate/openpaygate/blob/main/docs/DEPLOYMENT.md"
            target="_blank"
            rel="noreferrer"
            className="demo-banner-link"
          >
            {lang === 'zh' ? '3 分钟自部署' : '3-Min Self-Host'} <IconExternal size={12} />
          </a>
          <a
            href="https://github.com/openpaygate/openpaygate"
            target="_blank"
            rel="noreferrer"
            className="demo-banner-link demo-banner-link-primary"
          >
            GitHub <IconExternal size={12} />
          </a>
        </div>
      </div>
    </div>
  );
}
