import React, { useEffect, useState } from 'react';
import { IconAlert, IconCheck, IconExternal, IconLogo, IconMoon, IconShield, IconSun } from './icons';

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

type WebhookEventRecord = {
  id: string;
  order_id: string;
  event_type: string;
  protocol: string;
  verified: boolean;
  signature: string;
  timestamp: string;
  headers?: Record<string, string>;
  payload: string;
  received_at: string;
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
          <a
            href="https://github.com/openpaygate/openpaygate/blob/main/docs/DEPLOYMENT.md"
            target="_blank"
            rel="noreferrer"
            className="demo-banner-link"
          >
            {lang === 'zh' ? '3 分钟 Docker 自部署' : '3-Min Docker Self-Host'} <IconExternal size={12} />
          </a>
          <a
            href="https://github.com/openpaygate/openpaygate"
            target="_blank"
            rel="noreferrer"
            className="demo-banner-link demo-banner-link-primary"
          >
            Star on GitHub <IconExternal size={12} />
          </a>
        </div>
      </div>
    </div>
  );
}

export function DemoLandingPage({
  runtime,
  theme,
  onToggleTheme,
  lang,
  onToggleLang,
}: {
  runtime: DemoRuntime;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  lang: DemoLang;
  onToggleLang: () => void;
}) {
  const [amount, setAmount] = useState('19.90');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const easyPayDone = new URLSearchParams(window.location.search).get('easypay_done') === '1';
  const isZh = lang === 'zh';

  const createDemoOrder = async () => {
    setBusy('order');
    setErr('');
    try {
      const res = await fetch('/api/demo/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fiat_currency: 'USD', fiat_amount: amount, chain: 'base', asset: 'USDC' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      window.location.href = `/checkout/${data.checkout_token}`;
    } catch (e: any) {
      setErr(e?.message || (isZh ? '创建演示订单失败' : 'Failed to create demo order'));
      setBusy(null);
    }
  };

  const launchEasyPay = async () => {
    setBusy('easypay');
    setErr('');
    try {
      const res = await fetch('/api/demo/easypay-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ money: amount, type: 'usdc_base' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      window.location.href = data.easypay_url;
    } catch (e: any) {
      setErr(e?.message || (isZh ? '创建 EasyPay 跳转链接失败' : 'Failed to create EasyPay URL'));
      setBusy(null);
    }
  };

  const enterReadOnlyAdmin = async () => {
    setBusy('admin');
    setErr('');
    try {
      const res = await fetch('/api/demo/admin-login', { method: 'POST', credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      window.location.href = '/admin';
    } catch (e: any) {
      setErr(e?.message || (isZh ? '演示登录失败' : 'Demo login failed'));
      setBusy(null);
    }
  };

  return (
    <div className="demo-landing-wrap">
      <div className="demo-landing-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <IconLogo size={28} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 17 }}>OpenPayGate Live Sandbox</div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                {isZh
                  ? '免钱包 · 免登录 · 真实 Foundry Anvil EVM 私有链节点'
                  : 'Zero-wallet · Zero-login · Real Foundry Anvil EVM Node'}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              className="btn btn-ghost btn-sm"
              onClick={onToggleLang}
              style={{ padding: '0 8px' }}
            >
              {isZh ? 'EN' : '中文'}
            </button>
            <button className="btn btn-ghost btn-sm" onClick={onToggleTheme} aria-label="Toggle theme">
              {theme === 'light' ? <IconMoon size={15} /> : <IconSun size={15} />}
            </button>
          </div>
        </div>

        {easyPayDone && (
          <div className="callout callout-success" style={{ marginBottom: 16 }}>
            <IconCheck size={16} />
            <span>
              {isZh
                ? 'EasyPay 支付与同步回调跳转已完成！你可以进入只读后台查看订单与 Webhook 日志。'
                : 'EasyPay payment & return redirect completed! You can open the read-only admin panel to inspect orders and webhook logs.'}
            </span>
          </div>
        )}

        <p style={{ margin: '0 0 18px', fontSize: 14, color: 'var(--text-secondary)', lineHeight: 1.65 }}>
          {isZh ? (
            <>
              30 秒完整体验非托管稳定币支付网关闭环：
              <strong>创建订单 → 私有链 MockERC20 真实转账 → SSE 实时确认 → HMAC-SHA256 Webhook 实时验签</strong>
              ，并可一键模拟 <strong>Reorg 区块回滚</strong>、<strong>少付 Orphan 补单</strong> 与{' '}
              <strong>EasyPay 易支付跳转</strong>。
            </>
          ) : (
            <>
              Experience the complete non-custodial stablecoin payment lifecycle in 30 seconds:{' '}
              <strong>
                Create Order → Real MockERC20 Transfer on Private Anvil → Real-Time SSE Confirmation → HMAC-SHA256
                Webhook Verification
              </strong>
              , plus 1-click simulations for <strong>Chain Reorg</strong>, <strong>Underpay Orphan Recovery</strong>,
              and <strong>EasyPay Redirect</strong>.
            </>
          )}
        </p>

        <div className="demo-amount-row">
          <span style={{ fontSize: 13, color: 'var(--muted)' }}>
            {isZh ? '演示订单金额 (USD):' : 'Demo Order Amount (USD):'}
          </span>
          {['9.90', '19.90', '49.90'].map((v) => (
            <button
              key={v}
              type="button"
              className={`btn btn-sm ${amount === v ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setAmount(v)}
            >
              ${v}
            </button>
          ))}
        </div>

        {err && (
          <div className="callout callout-danger" style={{ marginBottom: 14 }}>
            <IconAlert size={15} />
            <span>{err}</span>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button className="btn btn-primary btn-lg" disabled={busy !== null} onClick={createDemoOrder}>
            {busy === 'order'
              ? isZh
                ? '正在创建订单...'
                : 'Creating order...'
              : isZh
                ? `⚡ 立即创建 $${amount} 演示订单并进入收银台`
                : `⚡ Create $${amount} Demo Order & Open Checkout`}
          </button>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <button className="btn btn-ghost" disabled={busy !== null} onClick={launchEasyPay}>
              {busy === 'easypay'
                ? isZh
                  ? '跳转中...'
                  : 'Redirecting...'
                : isZh
                  ? '🔌 体验 EasyPay 跳转'
                  : '🔌 Try EasyPay Redirect'}
            </button>
            <button className="btn btn-ghost" disabled={busy !== null} onClick={enterReadOnlyAdmin}>
              {busy === 'admin'
                ? isZh
                  ? '进入中...'
                  : 'Entering...'
                : isZh
                  ? '🛡️ 免密进入只读后台'
                  : '🛡️ Read-Only Admin Panel'}
            </button>
          </div>
        </div>

        <div className="demo-meta-grid">
          <div className="demo-meta-item">
            <span className="demo-meta-k">{isZh ? '运行时内存' : 'Runtime RAM'}</span>
            <span className="demo-meta-v mono">
              ~{typeof runtime.ram_mib === 'number' ? runtime.ram_mib.toFixed(1) : '—'} MiB
            </span>
          </div>
          <div className="demo-meta-item">
            <span className="demo-meta-k">{isZh ? '数据库引擎' : 'Database'}</span>
            <span className="demo-meta-v mono">{runtime.db_driver || 'sqlite'}</span>
          </div>
          <div className="demo-meta-item">
            <span className="demo-meta-k">{isZh ? '沙盒公链' : 'Sandbox Chain'}</span>
            <span className="demo-meta-v mono">Anvil #{runtime.chain_id || 8453}</span>
          </div>
          <div className="demo-meta-item">
            <span className="demo-meta-k">{isZh ? '自动重置' : 'Auto Reset'}</span>
            <span className="demo-meta-v mono">
              {isZh ? `每 ${runtime.reset_hours || 6} 小时` : `Every ${runtime.reset_hours || 6}h`}
            </span>
          </div>
        </div>

        <div style={{ marginTop: 18, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 12, color: 'var(--muted)' }}>
          <IconShield size={13} />
          <span>
            {isZh
              ? '100% 非托管 · 纯 Go 单文件二进制 · 零私钥存储'
              : '100% Non-Custodial · Pure Go Single Binary · Zero Private Keys'}
          </span>
        </div>
      </div>
    </div>
  );
}

export function DemoCheckoutPanel({
  orderId,
  checkoutToken,
  orderStatus,
  lang = 'en',
}: {
  orderId: string;
  checkoutToken: string;
  orderStatus: string;
  lang?: DemoLang;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'info' | 'warn' | 'error'; text: string; orphanLink?: boolean } | null>(null);
  const [webhooks, setWebhooks] = useState<WebhookEventRecord[]>([]);
  const [showWebhooks, setShowWebhooks] = useState(false);
  const isZh = lang === 'zh';

  useEffect(() => {
    if (!orderId) return;
    let alive = true;
    const poll = () => {
      fetch(`/api/demo/webhook-events/${encodeURIComponent(orderId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (alive && data && Array.isArray(data.events)) {
            setWebhooks(data.events);
            if (data.events.length > 0) setShowWebhooks(true);
          }
        })
        .catch(() => {});
    };
    poll();
    const timer = window.setInterval(poll, 2500);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [orderId, orderStatus]);

  const triggerPay = async (mode: 'exact' | 'confirming' | 'underpay') => {
    setBusy(mode);
    setNotice(null);
    try {
      const res = await fetch('/api/demo/pay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkout_token: checkoutToken, mode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      if (mode === 'exact') {
        setNotice({
          kind: 'info',
          text: isZh
            ? `已广播足额转账 ${data.sent_amount} 并推进 ${data.mined_blocks} 个区块，等待 SSE 同步为 Paid（约 2–4 秒）...`
            : `Broadcasted exact transfer of ${data.sent_amount} and mined ${data.mined_blocks} blocks. Waiting for SSE to sync as Paid (~2–4s)...`,
        });
      } else if (mode === 'confirming') {
        setNotice({
          kind: 'info',
          text: isZh
            ? `已广播足额转账 ${data.sent_amount}（仅出 1 块，停留在 Confirming），现在可点击「触发真实 Reorg 回滚」观察防假确认拦截！`
            : `Broadcasted ${data.sent_amount} (1 block mined, staying in Confirming). Click "Trigger Real Reorg" now to see reorg protection in action!`,
        });
      } else {
        setNotice({
          kind: 'warn',
          text: isZh
            ? `已发送少付金额 ${data.sent_amount}，扫块引擎将在约 4 秒内将其记入 Orphan 孤儿账本。`
            : `Sent underpaid amount ${data.sent_amount}. The scanner will record it in the Orphan Ledger within ~4s.`,
          orphanLink: true,
        });
      }
    } catch (e: any) {
      setNotice({ kind: 'error', text: e?.message || (isZh ? '操作失败' : 'Operation failed') });
    } finally {
      setBusy(null);
    }
  };

  const triggerReorg = async () => {
    setBusy('reorg');
    setNotice(null);
    try {
      const res = await fetch('/api/demo/reorg', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const shortTx = String(data.reverted_tx || '').slice(0, 14);
      setNotice({
        kind: 'warn',
        text: isZh
          ? `已通过 evm_revert 回滚交易 ${shortTx}...（新块高 #${data.block_number}），扫块引擎将在 ~4 秒内检测到 Reorg 并回退订单状态。`
          : `Reverted tx ${shortTx}... via evm_revert (new height #${data.block_number}). The scanner will detect the reorg and roll back order state within ~4s.`,
      });
    } catch (e: any) {
      setNotice({
        kind: 'error',
        text:
          e?.message ||
          (isZh
            ? 'Reorg 触发失败（请先发起一笔 Confirming 转账）'
            : 'Failed to trigger Reorg (send a 1-block Confirming transfer first)'),
      });
    } finally {
      setBusy(null);
    }
  };

  const openOrphanLedger = async () => {
    await fetch('/api/demo/admin-login', { method: 'POST', credentials: 'same-origin' });
    window.open('/admin?tab=orphans', '_blank', 'noopener');
  };

  const triggerEasyPay = async () => {
    setBusy('easypay');
    try {
      const res = await fetch('/api/demo/easypay-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ money: '9.90', type: 'usdc_base' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      window.location.href = data.easypay_url;
    } catch (e: any) {
      setNotice({ kind: 'error', text: e?.message || (isZh ? 'EasyPay 跳转失败' : 'EasyPay redirect failed') });
      setBusy(null);
    }
  };

  return (
    <div className="demo-panel">
      <div className="demo-panel-header">
        <div>
          <div style={{ fontWeight: 700, fontSize: 14 }}>
            {isZh ? '🧪 Sandbox 交互模拟器（无需真实钱包）' : '🧪 Sandbox Simulator (No Wallet Required)'}
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>
            {isZh
              ? '所有动作均经由后端受控代理调用内网 Foundry Anvil 私有链执行真实 ERC-20 交易'
              : 'All actions execute real ERC-20 transactions on the private Foundry Anvil node via a controlled backend proxy'}
          </div>
        </div>
        <a href="/" className="btn btn-ghost btn-sm">
          {isZh ? '返回 Demo 首页' : 'Back to Demo Home'}
        </a>
      </div>

      <div className="demo-btn-grid">
        <button className="btn btn-primary btn-sm" disabled={busy !== null} onClick={() => triggerPay('exact')}>
          {busy === 'exact'
            ? isZh
              ? '广播中...'
              : 'Broadcasting...'
            : isZh
              ? '⚡ 一键足额支付 (秒确认)'
              : '⚡ Instant Exact Pay'}
        </button>
        <button className="btn btn-ghost btn-sm" disabled={busy !== null} onClick={() => triggerPay('confirming')}>
          {busy === 'confirming'
            ? isZh
              ? '广播中...'
              : 'Broadcasting...'
            : isZh
              ? '⏳ 模拟入账 (测 Reorg)'
              : '⏳ Pay 1-Block (Test Reorg)'}
        </button>
        <button className="btn btn-ghost btn-sm" disabled={busy !== null} onClick={triggerReorg}>
          {busy === 'reorg'
            ? isZh
              ? '回滚中...'
              : 'Reverting...'
            : isZh
              ? '🔄 触发真实 Reorg 回滚'
              : '🔄 Trigger Real Reorg'}
        </button>
        <button className="btn btn-ghost btn-sm" disabled={busy !== null} onClick={() => triggerPay('underpay')}>
          {busy === 'underpay'
            ? isZh
              ? '广播中...'
              : 'Broadcasting...'
            : isZh
              ? '⚠️ 模拟少付 (触发 Orphan)'
              : '⚠️ Simulate Underpay (Orphan)'}
        </button>
        <button className="btn btn-ghost btn-sm" disabled={busy !== null} onClick={triggerEasyPay}>
          {busy === 'easypay'
            ? isZh
              ? '跳转中...'
              : 'Redirecting...'
            : isZh
              ? '🔌 体验 EasyPay 跳转'
              : '🔌 Try EasyPay Redirect'}
        </button>
      </div>

      {notice && (
        <div
          className={`callout ${
            notice.kind === 'error' ? 'callout-danger' : notice.kind === 'warn' ? 'callout-warn' : 'callout-info'
          }`}
          style={{ marginTop: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}
        >
          <span>{notice.text}</span>
          {notice.orphanLink && (
            <button className="btn btn-primary btn-sm" onClick={openOrphanLedger}>
              {isZh ? '打开后台 Orphan 账本一键补单 →' : 'Open Orphan Ledger to Recover →'}
            </button>
          )}
        </div>
      )}

      <div className="demo-webhook-drawer">
        <button
          type="button"
          className="demo-webhook-toggle"
          onClick={() => setShowWebhooks((s) => !s)}
        >
          <span>
            {isZh
              ? `📡 内置商户 Webhook 实时回调与验签日志 (${webhooks.length})`
              : `📡 Built-in Merchant Webhook Delivery & Verification (${webhooks.length})`}
          </span>
          <span>{showWebhooks ? (isZh ? '收起 ▲' : 'Collapse ▲') : isZh ? '展开 ▼' : 'Expand ▼'}</span>
        </button>

        {showWebhooks && (
          <div className="demo-webhook-list">
            {webhooks.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--muted)', padding: '8px 0' }}>
                {isZh
                  ? '暂无回调记录。点击上方「⚡ 一键足额支付」后，此处将实时展示网关推送的 Webhook JSON 与签名校验结果。'
                  : 'No webhook deliveries yet. Click "⚡ Instant Exact Pay" above to inspect the live Webhook JSON payload and signature verification result.'}
              </div>
            ) : (
              webhooks.map((ev) => (
                <div key={ev.id} className="demo-webhook-item">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className="badge badge-primary mono">{ev.event_type || 'webhook'}</span>
                      <span className={`badge ${ev.verified ? 'badge-success' : 'badge-danger'}`}>
                        {ev.verified
                          ? ev.protocol === 'easypay_md5'
                            ? isZh
                              ? '✓ EasyPay MD5 验签通过'
                              : '✓ EasyPay MD5 Verified'
                            : isZh
                              ? '✓ HMAC-SHA256 验签通过'
                              : '✓ HMAC-SHA256 Verified'
                          : isZh
                            ? '✗ 签名校验失败'
                            : '✗ Signature Invalid'}
                      </span>
                    </div>
                    <span className="mono" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                      {new Date(ev.received_at).toLocaleTimeString()}
                    </span>
                  </div>
                  {ev.signature && (
                    <div className="mono" style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 6, wordBreak: 'break-all' }}>
                      {isZh ? '签名' : 'Signature'}: {ev.signature}
                    </div>
                  )}
                  <pre className="demo-webhook-pre">{ev.payload}</pre>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
