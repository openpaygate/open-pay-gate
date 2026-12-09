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
};

export function useDemoRuntime(): { runtime: DemoRuntime | null; loading: boolean } {
  const [runtime, setRuntime] = useState<DemoRuntime | null>(null);
  const [loading, setLoading] = useState(true);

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
  }, []);

  return { runtime, loading };
}

export function DemoBanner({ runtime, lang = 'en' }: { runtime: DemoRuntime; lang?: DemoLang }) {
  if (!runtime.demo_mode) return null;
  const chainId = runtime.chain_id || 8453;
  const ram = typeof runtime.ram_mib === 'number' ? runtime.ram_mib.toFixed(1) : '—';
  const resetHours = runtime.reset_hours || 6;

  return (
    <div className="demo-banner">
      <div className="demo-banner-inner">
        <div className="demo-banner-left">
          <span className="demo-pill">LIVE SANDBOX</span>
          <span>
            {lang === 'zh'
              ? `私有 Anvil 链模拟 ERC-20 (Chain ${chainId}) · 节点内存: ~${ram} MiB · 每 ${resetHours} 小时自动重置`
              : `Fake ERC-20 on Private Anvil (Chain ${chainId}) · Node RAM: ~${ram} MiB · Auto-resets every ${resetHours}h`}
          </span>
        </div>
        <div className="demo-banner-actions">
          <a href="https://github.com/openpaygate/openpaygate/blob/main/docs/DEPLOYMENT.md" target="_blank" rel="noreferrer" className="demo-banner-link">
            {lang === 'zh' ? '3 分钟 Docker 自部署' : '3-Min Docker Self-Host'} <IconExternal size={12} />
          </a>
          <a href="https://github.com/openpaygate/openpaygate" target="_blank" rel="noreferrer" className="demo-banner-link demo-banner-link-primary">
            Star on GitHub <IconExternal size={12} />
          </a>
        </div>
      </div>
    </div>
  );
}
