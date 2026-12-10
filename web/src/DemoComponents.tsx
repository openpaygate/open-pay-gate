import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CommandItem, CommandPalette } from './components/CommandPalette';
import {
  IconAlert,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconClock,
  IconCommand,
  IconCopy,
  IconExternal,
  IconLogo,
  IconMoon,
  IconPlus,
  IconRefresh,
  IconShield,
  IconSun,
  IconUndo,
  IconWebhook,
} from './icons';
import { DemoLang, DemoRuntime, formatResetCountdown } from './lib/demoRuntime';
export { DemoBanner, useDemoRuntime } from './lib/demoRuntime';
export type { DemoLang, DemoRuntime } from './lib/demoRuntime';

export type DemoIntent = 'standard' | 'reorg' | 'orphan' | 'easypay';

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

type UndoToastState = {
  id: number;
  message: string;
  actionLabel: string;
  onUndo: () => void;
};

const VALID_INTENTS: DemoIntent[] = ['standard', 'reorg', 'orphan', 'easypay'];
const DONE_INTENTS_KEY = 'opg_demo_completed_intents';
const LAST_INTENT_KEY = 'opg_demo_last_intent';
const DEMO_WATCH_WALLET = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

function parseIntentParam(allowStorageFallback = false): DemoIntent {
  const raw = new URLSearchParams(window.location.search).get('intent')?.toLowerCase() || '';
  if (VALID_INTENTS.includes(raw as DemoIntent)) return raw as DemoIntent;
  if (allowStorageFallback) {
    try {
      const saved = sessionStorage.getItem(LAST_INTENT_KEY);
      if (saved && VALID_INTENTS.includes(saved as DemoIntent)) return saved as DemoIntent;
    } catch {
      // ignore storage errors
    }
  }
  return 'standard';
}

function saveLastIntent(intent: DemoIntent) {
  try {
    sessionStorage.setItem(LAST_INTENT_KEY, intent);
  } catch {
    // ignore storage errors
  }
}

function readCompletedIntents(): DemoIntent[] {
  try {
    const raw = sessionStorage.getItem(DONE_INTENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is DemoIntent => VALID_INTENTS.includes(x)) : [];
  } catch {
    return [];
  }
}

function markIntentCompleted(intent: DemoIntent) {
  try {
    const prev = readCompletedIntents();
    if (!prev.includes(intent)) {
      sessionStorage.setItem(DONE_INTENTS_KEY, JSON.stringify([...prev, intent]));
    }
  } catch {
    // ignore storage errors
  }
}

function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
}

function parseRateLimitSeconds(status: number, errMsg: string): number | null {
  if (status !== 429) return null;
  const m = errMsg.match(/(\d+)\s*s/i);
  return m ? Math.max(3, Math.min(60, Number(m[1]))) : 10;
}

function IntentMeta(isZh: boolean): Record<
  DemoIntent,
  {
    key: string;
    title: string;
    badge: string;
    summary: string;
    cta: (amount: string) => string;
    guideSteps: string[];
  }
> {
  return {
    standard: {
      key: '1',
      title: isZh ? '标准多链直达收款' : 'Standard Non-Custodial Flow',
      badge: isZh ? '主流程 · 30s' : 'Core · 30s',
      summary: isZh
        ? '体验防碰撞金额指纹、Anvil 真实 ERC-20 转账、SSE 实时跳绿与 HMAC-SHA256 自动验签。'
        : 'Experience amount fingerprinting, real Anvil ERC-20 transfer, SSE instant paid state & HMAC-SHA256 verification.',
      cta: (amt) => (isZh ? `⚡ 创建 $${amt} 订单并体验标准收款` : `⚡ Create $${amt} Order (Standard Flow)`),
      guideSteps: isZh
        ? ['点击「一键足额支付」广播真实 ERC-20 交易', '观察收银台通过 SSE 实时跳绿确认', '展开下方 Webhook 日志核对 HMAC-SHA256 签名']
        : ['Click "Instant Exact Pay" to broadcast a real ERC-20 tx', 'Watch Checkout turn Paid via real-time SSE', 'Inspect verified HMAC-SHA256 webhook payload below'],
    },
    reorg: {
      key: '2',
      title: isZh ? '防分叉 Reorg 回滚演练' : 'Chain Reorg Protection Drill',
      badge: isZh ? '风控核心' : 'Security',
      summary: isZh
        ? '先发送 1-Block 入账停留在 Confirming，再执行真实 evm_revert 分叉回滚，验证网关绝不提前放行假单。'
        : 'Send a 1-block confirming transfer, then trigger a real evm_revert chain reorg to see rollback protection.',
      cta: (amt) => (isZh ? `🔄 创建 $${amt} 订单演练真实 Reorg 回滚` : `🔄 Create $${amt} Order (Reorg Drill)`),
      guideSteps: isZh
        ? ['第 1 步：点击「1-Block 入账」让订单进入 Confirming', '第 2 步：点击「触发真实 Reorg 回滚」或按 Z 撤销入账', '观察扫块引擎拦截假确认并回退订单状态']
        : ['Step 1: Click "1-Block Confirming" to enter Confirming state', 'Step 2: Click "Trigger Real Reorg" or press Z to revert via evm_revert', 'Watch the scanner catch the dropped tx and roll back safely'],
    },
    orphan: {
      key: '3',
      title: isZh ? '交易所少付 1U 孤儿补单' : 'Underpay Orphan Recovery',
      badge: isZh ? '错转零丢单' : 'Zero Loss',
      summary: isZh
        ? '模拟客户从交易所提币被扣手续费导致少付，资金自动落入孤儿台账，后台一键绑定补单并补发回调。'
        : 'Simulate an exchange withdrawal fee deduction; funds land in the Orphan Ledger for 1-click admin recovery.',
      cta: (amt) => (isZh ? `⚠️ 创建 $${amt} 订单演练少付补单` : `⚠️ Create $${amt} Order (Orphan Recovery)`),
      guideSteps: isZh
        ? ['点击「模拟少付」广播金额不足的链上入账', '等待 ~4s 扫块捕获为孤儿交易', '一键进入只读后台「孤儿台账」体验一键补单绑定']
        : ['Click "Simulate Underpay" to send a mismatched transfer', 'Wait ~4s for the scanner to capture it as an orphan tx', 'Open Read-Only Admin Orphan Ledger for 1-click binding'],
    },
    easypay: {
      key: '4',
      title: isZh ? 'EasyPay 易支付零改动跳转' : 'EasyPay Drop-in Redirect',
      badge: isZh ? '发卡/面板兼容' : 'EasyPay',
      summary: isZh
        ? '体验独角数卡 / V2Board / XBoard 兼容的 /easypay/submit.php 跳转支付、同步回跳与 MD5 签名验签。'
        : 'Try /easypay/submit.php redirect checkout compatible with card shops & panels, with live MD5 verification.',
      cta: (amt) => (isZh ? `🔌 发起 $${amt} EasyPay 签名跳转` : `🔌 Launch $${amt} EasyPay Redirect`),
      guideSteps: isZh
        ? ['系统已通过 /easypay/submit.php 创建兼容订单', '点击「一键足额支付」完成链上付款', '观察 MD5 回调验签与同步跳转回演示页']
        : ['Order created via /easypay/submit.php compatibility layer', 'Click "Instant Exact Pay" to complete payment', 'Inspect MD5 callback verification & return redirect'],
    },
  };
}

function DemoUndoToast({ toast, onDismiss }: { toast: UndoToastState | null; onDismiss: () => void }) {
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(onDismiss, 6500);
    return () => window.clearTimeout(t);
  }, [toast, onDismiss]);

  if (!toast) return null;
  return (
    <div className="demo-undo-toast" role="status" aria-live="polite">
      <div className="demo-undo-toast-body">
        <span>{toast.message}</span>
        <button
          type="button"
          className="btn btn-sm btn-primary"
          onClick={() => {
            const fn = toast.onUndo;
            onDismiss();
            fn();
          }}
        >
          <IconUndo size={13} /> {toast.actionLabel}
        </button>
      </div>
      <div key={toast.id} className="demo-undo-progress" aria-hidden="true" />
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
  const isZh = lang === 'zh';
  const intents = useMemo(() => IntentMeta(isZh), [isZh]);
  const [intent, setIntent] = useState<DemoIntent>(() => parseIntentParam());
  const presetAmounts = ['9.90', '19.90', '49.90', '99.00'];
  const [amount, setAmount] = useState<string>(() => {
    const qAmt = new URLSearchParams(window.location.search).get('amount');
    if (qAmt && /^\d+(\.\d{1,2})?$/.test(qAmt) && Number(qAmt) > 0 && Number(qAmt) <= 10000) return qAmt;
    return '19.90';
  });
  const [customAmt, setCustomAmt] = useState<string>(() => {
    const qAmt = new URLSearchParams(window.location.search).get('amount');
    if (qAmt && /^\d+(\.\d{1,2})?$/.test(qAmt) && Number(qAmt) > 0 && Number(qAmt) <= 10000 && !presetAmounts.includes(qAmt)) {
      return qAmt;
    }
    return '';
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [showDetails, setShowDetails] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const [countdown, setCountdown] = useState(() => formatResetCountdown(runtime.next_reset_at));
  const [completed] = useState<DemoIntent[]>(() => readCompletedIntents());

  const easyPayDone = new URLSearchParams(window.location.search).get('easypay_done') === '1';

  useEffect(() => {
    if (easyPayDone) markIntentCompleted('easypay');
  }, [easyPayDone]);

  useEffect(() => {
    if (!runtime.next_reset_at) return;
    setCountdown(formatResetCountdown(runtime.next_reset_at));
    const timer = window.setInterval(() => setCountdown(formatResetCountdown(runtime.next_reset_at)), 1000);
    return () => window.clearInterval(timer);
  }, [runtime.next_reset_at]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  // Context-aware URL sync without polluting browser history
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.set('intent', intent);
    params.set('amount', amount);
    params.set('lang', lang);
    const nextUrl = `${window.location.pathname}?${params.toString()}`;
    window.history.replaceState(null, '', nextUrl);
  }, [intent, amount, lang]);

  const selectIntent = useCallback(
    (next: DemoIntent) => {
      if (next === intent) return;
      const prev = intent;
      setIntent(next);
      setErr('');
      setUndoToast({
        id: Date.now(),
        message: isZh ? `已切换场景：${intents[next].title}` : `Switched scenario: ${intents[next].title}`,
        actionLabel: isZh ? '撤销 (Z)' : 'Undo (Z)',
        onUndo: () => setIntent(prev),
      });
    },
    [intent, intents, isZh]
  );

  const selectAmount = useCallback(
    (next: string) => {
      if (next === amount) return;
      const prev = amount;
      setAmount(next);
      setUndoToast({
        id: Date.now(),
        message: isZh ? `演示金额已设为 $${next}` : `Demo amount set to $${next}`,
        actionLabel: isZh ? '撤销 (Z)' : 'Undo (Z)',
        onUndo: () => setAmount(prev),
      });
    },
    [amount, isZh]
  );

  const copyText = (key: string, text: string) => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(text).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
    });
  };

  const handleApiError = useCallback(
    (status: number, message: string, fallback: string) => {
      const wait = parseRateLimitSeconds(status, message);
      if (wait) {
        setCooldown(wait);
        setErr(
          isZh
            ? `公共沙盒触发防刷限流，请等待 ${wait} 秒后自动恢复操作。`
            : `Sandbox rate limit reached. Please wait ${wait}s before retrying.`
        );
        return;
      }
      if (status >= 502 || status === 0) {
        setErr(
          isZh
            ? '沙盒节点可能正在例行冷重置（约 10–15 秒），请稍后点击重试。'
            : 'Sandbox node may be undergoing its scheduled reset (~10–15s). Please retry shortly.'
        );
        return;
      }
      setErr(message || fallback);
    },
    [isZh]
  );

  const createDemoOrder = useCallback(
    async (targetIntent: DemoIntent) => {
      setBusy('order');
      setErr('');
      try {
        const res = await fetch('/api/demo/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fiat_currency: 'USD', fiat_amount: amount, chain: 'base', asset: 'USDC' }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          handleApiError(res.status, data.error || `HTTP ${res.status}`, isZh ? '创建演示订单失败' : 'Failed to create demo order');
          setBusy(null);
          return;
        }
        saveLastIntent(targetIntent);
        window.location.href = `/checkout/${data.checkout_token}?intent=${targetIntent}&lang=${lang}`;
      } catch (e: any) {
        handleApiError(0, e?.message || '', isZh ? '创建演示订单失败' : 'Failed to create demo order');
        setBusy(null);
      }
    },
    [amount, handleApiError, isZh, lang]
  );

  const launchEasyPay = useCallback(async () => {
    setBusy('easypay');
    setErr('');
    try {
      const res = await fetch('/api/demo/easypay-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ money: amount, type: 'usdc_base' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        handleApiError(res.status, data.error || `HTTP ${res.status}`, isZh ? '创建 EasyPay 跳转链接失败' : 'Failed to create EasyPay URL');
        setBusy(null);
        return;
      }
      saveLastIntent('easypay');
      window.location.href = data.easypay_url;
    } catch (e: any) {
      handleApiError(0, e?.message || '', isZh ? '创建 EasyPay 跳转链接失败' : 'Failed to create EasyPay URL');
      setBusy(null);
    }
  }, [amount, handleApiError, isZh]);

  const enterReadOnlyAdmin = useCallback(async () => {
    setBusy('admin');
    setErr('');
    try {
      const res = await fetch('/api/demo/admin-login', { method: 'POST', credentials: 'same-origin' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        handleApiError(res.status, data.error || `HTTP ${res.status}`, isZh ? '演示登录失败' : 'Demo login failed');
        setBusy(null);
        return;
      }
      window.location.href = '/admin';
    } catch (e: any) {
      handleApiError(0, e?.message || '', isZh ? '演示登录失败' : 'Demo login failed');
      setBusy(null);
    }
  }, [handleApiError, isZh]);

  const runPrimaryIntent = useCallback(() => {
    if (busy !== null || cooldown > 0) return;
    if (intent === 'easypay') {
      launchEasyPay();
    } else {
      createDemoOrder(intent);
    }
  }, [busy, cooldown, intent, launchEasyPay, createDemoOrder]);

  // Keyboard-first shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (paletteOpen || isEditableTarget(e.target)) return;
      if (e.key === '/') {
        e.preventDefault();
        setPaletteOpen(true);
      } else if (e.key === '?') {
        e.preventDefault();
        setShowShortcuts((v) => !v);
      } else if (e.key === '1') {
        selectIntent('standard');
      } else if (e.key === '2') {
        selectIntent('reorg');
      } else if (e.key === '3') {
        selectIntent('orphan');
      } else if (e.key === '4') {
        selectIntent('easypay');
      } else if (e.key.toLowerCase() === 'a') {
        enterReadOnlyAdmin();
      } else if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (document.activeElement === document.body) {
          e.preventDefault();
          runPrimaryIntent();
        }
      } else if (e.key.toLowerCase() === 'z' && undoToast) {
        e.preventDefault();
        const fn = undoToast.onUndo;
        setUndoToast(null);
        fn();
      } else if (e.key === 'Escape') {
        setShowShortcuts(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paletteOpen, selectIntent, enterReadOnlyAdmin, runPrimaryIntent, undoToast]);

  const commandItems = useMemo<CommandItem[]>(
    () => [
      {
        id: 'intent-standard',
        group: isZh ? '意图场景' : 'Scenarios',
        label: intents.standard.title,
        subtitle: isZh ? `立即创建 $${amount} 标准收款订单` : `Create $${amount} standard order`,
        keywords: 'standard pay exact webhook hmac',
        shortcut: '1',
        onSelect: () => createDemoOrder('standard'),
      },
      {
        id: 'intent-reorg',
        group: isZh ? '意图场景' : 'Scenarios',
        label: intents.reorg.title,
        subtitle: isZh ? '创建订单并进入 Reorg 回滚演练' : 'Create order for evm_revert reorg drill',
        keywords: 'reorg revert fork security',
        shortcut: '2',
        onSelect: () => createDemoOrder('reorg'),
      },
      {
        id: 'intent-orphan',
        group: isZh ? '意图场景' : 'Scenarios',
        label: intents.orphan.title,
        subtitle: isZh ? '模拟少付 1U 并体验后台一键补单' : 'Simulate underpayment & orphan ledger recovery',
        keywords: 'orphan underpay recover bind',
        shortcut: '3',
        onSelect: () => createDemoOrder('orphan'),
      },
      {
        id: 'intent-easypay',
        group: isZh ? '意图场景' : 'Scenarios',
        label: intents.easypay.title,
        subtitle: isZh ? '发起 /easypay/submit.php 签名跳转' : 'Launch /easypay/submit.php redirect',
        keywords: 'easypay submit php md5 v2board',
        shortcut: '4',
        onSelect: launchEasyPay,
      },
      {
        id: 'open-admin',
        group: isZh ? '导航与工具' : 'Navigation',
        label: isZh ? '免密进入只读管理后台' : 'Open Read-Only Admin Panel',
        subtitle: isZh ? '查看订单、孤儿账本与公链扫块监控' : 'Inspect orders, orphan ledger & scanner health',
        keywords: 'admin dashboard readonly',
        shortcut: 'A',
        onSelect: enterReadOnlyAdmin,
      },
      {
        id: 'toggle-lang',
        group: isZh ? '偏好设置' : 'Preferences',
        label: isZh ? '切换界面语言 (English)' : 'Switch Language (中文)',
        keywords: 'language zh en',
        onSelect: onToggleLang,
      },
      {
        id: 'toggle-theme',
        group: isZh ? '偏好设置' : 'Preferences',
        label: theme === 'light' ? (isZh ? '切换到深色模式' : 'Switch to Dark Theme') : isZh ? '切换到浅色模式' : 'Switch to Light Theme',
        keywords: 'theme dark light',
        onSelect: onToggleTheme,
      },
    ],
    [amount, createDemoOrder, enterReadOnlyAdmin, intents, isZh, launchEasyPay, onToggleLang, onToggleTheme, theme]
  );

  const activeMeta = intents[intent];
  const dockerCmd = 'git clone https://github.com/openpaygate/openpaygate.git && cd openpaygate && docker compose -f docker-compose.test.yml up dev';

  return (
    <div className="demo-landing-wrap">
      <div className="demo-landing-card demo-landing-wide">
        {/* Top bar */}
        <div className="demo-landing-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
            <IconLogo size={30} />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 700, fontSize: 18 }}>OpenPayGate Live Sandbox</span>
                <span className="badge badge-success">
                  {isZh ? '真实 Anvil EVM 链' : 'Real Anvil EVM'}
                </span>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                {isZh
                  ? '免钱包 · 免登录 · 每笔操作均在私有链产生真实 ERC-20 哈希与 HMAC 回调'
                  : 'Zero-wallet · Zero-login · Real ERC-20 hashes & signed webhooks on private Anvil'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm demo-cmd-trigger"
              onClick={() => setPaletteOpen(true)}
              title={isZh ? '打开命令面板 (⌘K / /)' : 'Open Command Palette (⌘K / /)'}
            >
              <IconCommand size={13} />
              <span>{isZh ? '指令' : 'Commands'}</span>
              <kbd className="demo-kbd">⌘K</kbd>
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onToggleLang} style={{ padding: '0 8px' }}>
              {isZh ? 'EN' : '中文'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onToggleTheme} aria-label="Toggle theme">
              {theme === 'light' ? <IconMoon size={15} /> : <IconSun size={15} />}
            </button>
          </div>
        </div>

        {easyPayDone && (
          <div className="callout callout-success" style={{ marginBottom: 16 }}>
            <IconCheck size={16} />
            <span>
              {isZh
                ? 'EasyPay 支付与同步回调跳转已完成！你可以进入只读后台查看订单与 MD5 验签日志，或继续体验其他场景。'
                : 'EasyPay payment & return redirect completed! Open Read-Only Admin to inspect orders & MD5 logs, or try another scenario.'}
            </span>
          </div>
        )}

        {/* Intent-driven scenario cards */}
        <div className="demo-section-label">
          <span>{isZh ? '选择你想验证的业务意图' : 'Pick a scenario to test'}</span>
          <span className="demo-hint-inline">
            {isZh ? '按数字键 1–4 速切 · 按 ? 查看快捷键' : 'Press 1–4 to switch · ? for shortcuts'}
          </span>
        </div>

        <div className="demo-intent-grid" role="radiogroup" aria-label={isZh ? '演示意图场景' : 'Demo Scenarios'}>
          {VALID_INTENTS.map((id) => {
            const meta = intents[id];
            const selected = intent === id;
            const done = completed.includes(id);
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`demo-intent-card ${selected ? 'selected' : ''}`}
                onClick={() => selectIntent(id)}
              >
                <div className="demo-intent-head">
                  <span className="demo-intent-title">{meta.title}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    {done && (
                      <span className="demo-done-tag" title={isZh ? '本会话已体验' : 'Completed this session'}>
                        ✓
                      </span>
                    )}
                    <span className="demo-intent-badge">{meta.badge}</span>
                    <kbd className="demo-kbd">{meta.key}</kbd>
                  </div>
                </div>
                <p className="demo-intent-desc">{meta.summary}</p>
              </button>
            );
          })}
        </div>

        {/* Amount + Primary Launch Action */}
        <div className="demo-launch-box">
          <div className="demo-amount-row" style={{ marginBottom: 12 }}>
            <span style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 500 }}>
              {isZh ? '订单金额 (USD):' : 'Order Amount (USD):'}
            </span>
            {['9.90', '19.90', '49.90', '99.00'].map((v) => (
              <button
                key={v}
                type="button"
                className={`btn btn-sm ${amount === v ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => {
                  setCustomAmt('');
                  selectAmount(v);
                }}
              >
                ${v}
              </button>
            ))}
            <input
              type="text"
              inputMode="decimal"
              className="input demo-custom-amt"
              placeholder={isZh ? '自定义' : 'Custom'}
              value={customAmt}
              onChange={(e) => {
                const v = e.target.value.replace(/[^\d.]/g, '');
                setCustomAmt(v);
                if (/^\d+(\.\d{1,2})?$/.test(v) && Number(v) > 0 && Number(v) <= 10000) {
                  setAmount(v);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  runPrimaryIntent();
                }
              }}
              aria-label={isZh ? '自定义金额' : 'Custom amount'}
            />
          </div>

          {/* Self-explanatory flow preview */}
          <ol className="demo-preview-steps">
            {activeMeta.guideSteps.map((step, i) => (
              <li key={i}>
                <span className="demo-step-num">{i + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>

          {err && (
            <div className="callout callout-danger" style={{ marginBottom: 12 }}>
              <IconAlert size={15} />
              <span>{err}</span>
            </div>
          )}

          <div className="demo-launch-actions">
            <button
              type="button"
              className="btn btn-primary btn-lg"
              style={{ flex: 1 }}
              disabled={busy !== null || cooldown > 0}
              onClick={runPrimaryIntent}
            >
              {busy === 'order' || busy === 'easypay'
                ? isZh
                  ? '正在创建实时沙盒订单...'
                  : 'Creating live sandbox order...'
                : cooldown > 0
                  ? isZh
                    ? `限流冷却中 (${cooldown}s)...`
                    : `Rate limit cooldown (${cooldown}s)...`
                  : activeMeta.cta(amount)}
            </button>

            <button
              type="button"
              className="btn btn-ghost btn-lg"
              disabled={busy !== null || cooldown > 0}
              onClick={enterReadOnlyAdmin}
            >
              {busy === 'admin'
                ? isZh
                  ? '进入中...'
                  : 'Entering...'
                : isZh
                  ? '🛡️ 只读管理后台'
                  : '🛡️ Read-Only Admin'}
            </button>
          </div>
        </div>

        {/* Live Telemetry */}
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
            <span className="demo-meta-k">{isZh ? '距下次重置' : 'Next Cold Reset'}</span>
            <span className="demo-meta-v mono">
              {countdown || (isZh ? `每 ${runtime.reset_hours || 6}h` : `Every ${runtime.reset_hours || 6}h`)}
            </span>
          </div>
        </div>

        {/* Progressive disclosure: L2 technical details */}
        <div className="demo-disclosure">
          <button
            type="button"
            className="demo-disclosure-toggle"
            aria-expanded={showDetails}
            onClick={() => setShowDetails((v) => !v)}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {showDetails ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
              {isZh ? '沙盒技术细节、只读观察钱包与本地 Docker 启动命令' : 'Sandbox Specs, Watch-Only Wallet & Local Docker Command'}
            </span>
            <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{isZh ? '按需展开' : 'Optional'}</span>
          </button>

          {showDetails && (
            <div className="demo-disclosure-body">
              <div className="demo-detail-row">
                <span className="demo-meta-k">{isZh ? '沙盒只读收款地址（永不存私钥）' : 'Watch-Only Deposit Address (Zero Private Keys)'}</span>
                <div className="demo-copy-line">
                  <code className="mono">{DEMO_WATCH_WALLET}</code>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyText('wallet', DEMO_WATCH_WALLET)}>
                    {copiedKey === 'wallet' ? <IconCheck size={13} /> : <IconCopy size={13} />}
                    {copiedKey === 'wallet' ? (isZh ? '已复制' : 'Copied') : isZh ? '复制' : 'Copy'}
                  </button>
                </div>
              </div>
              <div className="demo-detail-row">
                <span className="demo-meta-k">{isZh ? '本地 1 条命令拉起同款 Foundry Anvil 沙盒' : 'Run this exact Foundry Anvil sandbox locally'}</span>
                <div className="demo-copy-line">
                  <code className="mono">{dockerCmd}</code>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyText('docker', dockerCmd)}>
                    {copiedKey === 'docker' ? <IconCheck size={13} /> : <IconCopy size={13} />}
                    {copiedKey === 'docker' ? (isZh ? '已复制' : 'Copied') : isZh ? '复制' : 'Copy'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="demo-landing-footer">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <IconShield size={13} />
            {isZh
              ? '100% 非托管 · 纯 Go 单二进制 · 零私钥存储'
              : '100% Non-Custodial · Pure Go Single Binary · Zero Private Keys'}
          </span>
          <button type="button" className="btn-link" onClick={() => setShowShortcuts((v) => !v)}>
            {isZh ? '快捷键 (?)' : 'Shortcuts (?)'}
          </button>
        </div>

        {showShortcuts && (
          <div className="demo-shortcuts-bar" role="region" aria-label={isZh ? '键盘快捷键' : 'Keyboard Shortcuts'}>
            <span><kbd className="demo-kbd">⌘K</kbd> / <kbd className="demo-kbd">/</kbd> {isZh ? '命令面板' : 'Command Palette'}</span>
            <span><kbd className="demo-kbd">1</kbd>–<kbd className="demo-kbd">4</kbd> {isZh ? '切换场景' : 'Switch Scenario'}</span>
            <span><kbd className="demo-kbd">A</kbd> {isZh ? '只读后台' : 'Read-Only Admin'}</span>
            <span><kbd className="demo-kbd">Z</kbd> {isZh ? '撤销上一步' : 'Undo'}</span>
          </div>
        )}
      </div>

      <CommandPalette
        open={paletteOpen}
        lang={lang}
        items={commandItems}
        onClose={() => setPaletteOpen(false)}
      />

      <DemoUndoToast toast={undoToast} onDismiss={() => setUndoToast(null)} />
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
  const isZh = lang === 'zh';
  const intent = useMemo(() => parseIntentParam(true), []);
  const intents = useMemo(() => IntentMeta(isZh), [isZh]);

  const [busy, setBusy] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [canReorg, setCanReorg] = useState(false);
  const [optimisticStage, setOptimisticStage] = useState<'idle' | 'broadcasting' | 'syncing_paid' | 'syncing_confirming' | 'reverting' | 'orphan_sent'>('idle');
  const [lastTxHash, setLastTxHash] = useState<string>('');
  const [notice, setNotice] = useState<{ kind: 'info' | 'warn' | 'error' | 'success'; text: string; orphanLink?: boolean; reorgFix?: boolean } | null>(null);
  const [webhooks, setWebhooks] = useState<WebhookEventRecord[]>([]);
  const [showWebhooks, setShowWebhooks] = useState(false);
  const [expandedWebhookId, setExpandedWebhookId] = useState<string | null>(null);
  const [copiedWebhookId, setCopiedWebhookId] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const autoOpenedRef = useRef(false);
  const prevStatusRef = useRef(orderStatus);

  const isTerminal = orderStatus === 'paid' || orderStatus === 'overpaid' || orderStatus === 'expired' || orderStatus === 'cancelled';
  const isConfirming = orderStatus === 'confirming' || orderStatus === 'detected';

  // Fetch initial can_reorg runtime flag
  useEffect(() => {
    fetch('/api/demo/runtime', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.can_reorg === 'boolean') setCanReorg(d.can_reorg);
      })
      .catch(() => {});
  }, []);

  // Clear optimistic overlay when real SSE orderStatus catches up
  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = orderStatus;
    if (orderStatus === 'paid' || orderStatus === 'overpaid') {
      setOptimisticStage('idle');
      setCanReorg(false);
      markIntentCompleted(intent);
    } else if (orderStatus === 'confirming' || orderStatus === 'detected') {
      if (optimisticStage === 'syncing_confirming') setOptimisticStage('idle');
    } else if (orderStatus === 'pending' && (prev === 'confirming' || prev === 'detected') && optimisticStage === 'reverting') {
      setOptimisticStage('idle');
      markIntentCompleted('reorg');
    }
  }, [orderStatus, intent, optimisticStage]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  useEffect(() => {
    if (!orderId) return;
    let alive = true;
    const poll = () => {
      fetch(`/api/demo/webhook-events/${encodeURIComponent(orderId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (alive && data && Array.isArray(data.events)) {
            setWebhooks(data.events);
            if (data.events.length > 0 && !autoOpenedRef.current) {
              autoOpenedRef.current = true;
              setShowWebhooks(true);
              setExpandedWebhookId(data.events[0].id);
            }
          }
        })
        .catch(() => {});
    };
    poll();
    if (isTerminal) {
      const finalCheck = window.setTimeout(poll, 2000);
      return () => {
        alive = false;
        window.clearTimeout(finalCheck);
      };
    }
    const timer = window.setInterval(poll, 2500);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [orderId, isTerminal]);

  const handleActionError = useCallback(
    (status: number, msg: string, fallback: string, opts?: { reorgFix?: boolean }) => {
      const wait = parseRateLimitSeconds(status, msg);
      if (wait) {
        setCooldown(wait);
        setNotice({
          kind: 'warn',
          text: isZh ? `公共沙盒限流保护中，请 ${wait} 秒后再试。` : `Sandbox rate-limited. Retrying unlocked in ${wait}s.`,
        });
        return;
      }
      setNotice({ kind: 'error', text: msg || fallback, reorgFix: opts?.reorgFix });
    },
    [isZh]
  );

  const triggerReorg = useCallback(async () => {
    setBusy('reorg');
    setOptimisticStage('reverting');
    setNotice(null);
    try {
      const res = await fetch('/api/demo/reorg', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setOptimisticStage('idle');
        handleActionError(
          res.status,
          data.error || `HTTP ${res.status}`,
          isZh ? 'Reorg 触发失败（请先发起一笔 1-Block 入账）' : 'Failed to trigger Reorg (send a 1-block transfer first)',
          { reorgFix: true }
        );
        return;
      }
      setCanReorg(false);
      window.setTimeout(() => {
        setOptimisticStage((cur) => (cur === 'reverting' ? 'idle' : cur));
      }, 5000);
      const shortTx = String(data.reverted_tx || '').slice(0, 14);
      setNotice({
        kind: 'warn',
        text: isZh
          ? `已通过 evm_revert 回滚交易 ${shortTx}...（新块高 #${data.block_number}），扫块引擎将在 ~4 秒内检测到 Reorg 并回退订单状态。`
          : `Reverted tx ${shortTx}... via evm_revert (height #${data.block_number}). Scanner will detect the reorg and roll back within ~4s.`,
      });
    } catch (e: any) {
      setOptimisticStage('idle');
      handleActionError(0, e?.message || '', isZh ? 'Reorg 触发失败' : 'Reorg failed');
    } finally {
      setBusy(null);
    }
  }, [handleActionError, isZh]);

  const triggerMine = useCallback(async () => {
    setBusy('mine');
    setOptimisticStage('syncing_paid');
    setNotice(null);
    try {
      const res = await fetch('/api/demo/mine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blocks: 20 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setOptimisticStage('idle');
        handleActionError(res.status, data.error || `HTTP ${res.status}`, isZh ? '加速出块失败' : 'Failed to mine blocks');
        return;
      }
      setCanReorg(false);
      setNotice({
        kind: 'success',
        text: isZh
          ? `已推进 ${data.mined_blocks} 个区块（新块高 #${data.block_number}），等待 SSE 同步订单为 Paid（~2–4s）...`
          : `Mined ${data.mined_blocks} blocks (height #${data.block_number}). Waiting for SSE to sync Paid (~2–4s)...`,
      });
    } catch (e: any) {
      setOptimisticStage('idle');
      handleActionError(0, e?.message || '', isZh ? '加速出块失败' : 'Failed to mine blocks');
    } finally {
      setBusy(null);
    }
  }, [handleActionError, isZh]);

  const triggerPay = useCallback(
    async (mode: 'exact' | 'confirming' | 'underpay') => {
      setBusy(mode);
      setOptimisticStage(mode === 'exact' ? 'syncing_paid' : mode === 'confirming' ? 'syncing_confirming' : 'orphan_sent');
      setNotice(null);
      try {
        const res = await fetch('/api/demo/pay', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ checkout_token: checkoutToken, mode }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setOptimisticStage('idle');
          handleActionError(res.status, data.error || `HTTP ${res.status}`, isZh ? '广播交易失败' : 'Broadcast failed');
          return;
        }
        if (data.tx_hash) setLastTxHash(String(data.tx_hash));

        if (mode === 'exact') {
          setCanReorg(false);
          setNotice({
            kind: 'success',
            text: isZh
              ? `已广播足额转账 ${data.sent_amount} 并推进 ${data.mined_blocks} 块，等待 SSE 实时跳绿（~2–4s）...`
              : `Broadcasted exact ${data.sent_amount} and mined ${data.mined_blocks} blocks. Syncing Paid via SSE (~2–4s)...`,
          });
        } else if (mode === 'confirming') {
          setCanReorg(true);
          setNotice({
            kind: 'info',
            text: isZh
              ? `已广播 1-Block 转账 ${data.sent_amount}（停留在 Confirming）。现在可以触发真实 Reorg 回滚，或继续出块完成确认。`
              : `Broadcasted 1-block transfer ${data.sent_amount} (Confirming). You can now trigger a real Reorg or mine remaining blocks.`,
          });
          // Undo over confirmation: map Undo directly to real evm_revert!
          setUndoToast({
            id: Date.now(),
            message: isZh ? '1-Block 入账已上链，想测试回滚？' : '1-block tx mined. Want to revert it?',
            actionLabel: isZh ? 'evm_revert 撤销 (Z)' : 'Revert via evm_revert (Z)',
            onUndo: triggerReorg,
          });
        } else {
          markIntentCompleted('orphan');
          window.setTimeout(() => {
            setOptimisticStage((cur) => (cur === 'orphan_sent' ? 'idle' : cur));
          }, 4500);
          setNotice({
            kind: 'warn',
            text: isZh
              ? `已发送少付金额 ${data.sent_amount}，扫块引擎将在 ~4 秒内捕获并记入 Orphan 孤儿账本（资金零丢失）。`
              : `Sent underpaid ${data.sent_amount}. Scanner will capture it into the Orphan Ledger within ~4s (zero fund loss).`,
            orphanLink: true,
          });
        }
      } catch (e: any) {
        setOptimisticStage('idle');
        handleActionError(0, e?.message || '', isZh ? '操作失败' : 'Operation failed');
      } finally {
        setBusy(null);
      }
    },
    [checkoutToken, handleActionError, isZh, triggerReorg]
  );

  const openOrphanLedger = useCallback(async () => {
    await fetch('/api/demo/admin-login', { method: 'POST', credentials: 'same-origin' });
    window.open('/admin?tab=orphans', '_blank', 'noopener');
  }, []);

  const openReadOnlyAdmin = useCallback(async () => {
    await fetch('/api/demo/admin-login', { method: 'POST', credentials: 'same-origin' });
    window.open('/admin', '_blank', 'noopener');
  }, []);

  const createNewOrder = useCallback(
    async (nextIntent: DemoIntent) => {
      setBusy('new');
      try {
        if (nextIntent === 'easypay') {
          const res = await fetch('/api/demo/easypay-url', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ money: '19.90', type: 'usdc_base' }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
          saveLastIntent('easypay');
          window.location.href = data.easypay_url;
          return;
        }
        const res = await fetch('/api/demo/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fiat_currency: 'USD', fiat_amount: '19.90', chain: 'base', asset: 'USDC' }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        saveLastIntent(nextIntent);
        window.location.href = `/checkout/${data.checkout_token}?intent=${nextIntent}&lang=${lang}`;
      } catch (e: any) {
        handleActionError(0, e?.message || '', isZh ? '创建新订单失败' : 'Failed to create new order');
        setBusy(null);
      }
    },
    [handleActionError, isZh, lang]
  );

  const nextSuggestedIntent = useMemo<DemoIntent>(() => {
    const order: DemoIntent[] = ['standard', 'reorg', 'orphan', 'easypay'];
    const done = readCompletedIntents();
    return order.find((x) => x !== intent && !done.includes(x)) || (intent === 'standard' ? 'reorg' : 'standard');
  }, [intent]);

  // Keyboard shortcuts inside checkout simulator
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      if (paletteOpen || isEditableTarget(e.target) || busy !== null || cooldown > 0) return;
      const k = e.key.toLowerCase();
      if (e.key === '/') {
        e.preventDefault();
        setPaletteOpen(true);
      } else if (k === 'p' && !isTerminal) {
        triggerPay('exact');
      } else if (k === 'c' && !isTerminal) {
        triggerPay('confirming');
      } else if (k === 'm' && isConfirming) {
        triggerMine();
      } else if (k === 'r' && (canReorg || isConfirming)) {
        triggerReorg();
      } else if (k === 'u' && !isTerminal) {
        triggerPay('underpay');
      } else if (k === 'w') {
        setShowWebhooks((s) => !s);
      } else if (k === 'o') {
        openOrphanLedger();
      } else if (k === 'n') {
        createNewOrder(nextSuggestedIntent);
      } else if (k === 'z' && undoToast) {
        e.preventDefault();
        const fn = undoToast.onUndo;
        setUndoToast(null);
        fn();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    busy,
    canReorg,
    cooldown,
    createNewOrder,
    isConfirming,
    isTerminal,
    nextSuggestedIntent,
    openOrphanLedger,
    paletteOpen,
    triggerMine,
    triggerPay,
    triggerReorg,
    undoToast,
  ]);

  const commandItems = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [];
    if (!isTerminal) {
      items.push(
        {
          id: 'sim-pay-exact',
          group: isZh ? '链上模拟' : 'On-Chain Simulation',
          label: isZh ? '⚡ 一键足额支付 (秒确认)' : '⚡ Instant Exact Pay',
          subtitle: isZh ? '广播足额 MockERC20 并自动推进确认区块' : 'Broadcast exact MockERC20 & mine confirmation blocks',
          shortcut: 'P',
          onSelect: () => triggerPay('exact'),
        },
        {
          id: 'sim-pay-confirming',
          group: isZh ? '链上模拟' : 'On-Chain Simulation',
          label: isZh ? '⏳ 1-Block 入账 (测 Reorg)' : '⏳ 1-Block Transfer (Test Reorg)',
          subtitle: isZh ? '仅出 1 块，让订单停留在 Confirming 状态' : 'Mine 1 block only so order stays Confirming',
          shortcut: 'C',
          onSelect: () => triggerPay('confirming'),
        },
        {
          id: 'sim-pay-underpay',
          group: isZh ? '链上模拟' : 'On-Chain Simulation',
          label: isZh ? '⚠️ 模拟少付 (触发 Orphan)' : '⚠️ Simulate Underpay (Orphan)',
          subtitle: isZh ? '发送 60% 金额触发孤儿账本捕获' : 'Send 60% amount to trigger Orphan Ledger',
          shortcut: 'U',
          onSelect: () => triggerPay('underpay'),
        }
      );
    }
    if (isConfirming || canReorg) {
      items.push(
        {
          id: 'sim-reorg',
          group: isZh ? '分叉与出块' : 'Reorg & Mining',
          label: isZh ? '🔄 触发真实 Reorg 回滚 (evm_revert)' : '🔄 Trigger Real Reorg (evm_revert)',
          subtitle: isZh ? '回滚当前区块，测试防假确认保护' : 'Revert block via evm_revert to test reorg protection',
          shortcut: 'R',
          onSelect: triggerReorg,
        },
        {
          id: 'sim-mine',
          group: isZh ? '分叉与出块' : 'Reorg & Mining',
          label: isZh ? '⛏️ 加速推进 20 块完成确认' : '⛏️ Mine 20 Blocks to Finalize',
          subtitle: isZh ? '推进区块高度使 Confirming 变为 Paid' : 'Advance chain height so Confirming becomes Paid',
          shortcut: 'M',
          onSelect: triggerMine,
        }
      );
    }
    items.push(
      {
        id: 'sim-webhooks',
        group: isZh ? '检查与导航' : 'Inspect & Navigate',
        label: isZh ? '展开/收起 Webhook 实时验签日志' : 'Toggle Webhook Verification Drawer',
        shortcut: 'W',
        onSelect: () => setShowWebhooks((s) => !s),
      },
      {
        id: 'sim-orphan-admin',
        group: isZh ? '检查与导航' : 'Inspect & Navigate',
        label: isZh ? '打开后台 Orphan 孤儿账本' : 'Open Admin Orphan Ledger',
        shortcut: 'O',
        onSelect: openOrphanLedger,
      },
      {
        id: 'sim-new-order',
        group: isZh ? '检查与导航' : 'Inspect & Navigate',
        label: isZh ? `体验下一场景：${intents[nextSuggestedIntent].title}` : `Try Next: ${intents[nextSuggestedIntent].title}`,
        shortcut: 'N',
        onSelect: () => createNewOrder(nextSuggestedIntent),
      }
    );
    return items;
  }, [
    canReorg,
    createNewOrder,
    intents,
    isConfirming,
    isTerminal,
    isZh,
    nextSuggestedIntent,
    openOrphanLedger,
    triggerMine,
    triggerPay,
    triggerReorg,
  ]);

  // Self-explanatory 4-step progress calculation
  const stepIndex = useMemo(() => {
    if (webhooks.length > 0) return 4;
    if (orderStatus === 'paid' || orderStatus === 'overpaid') return 3;
    if (isConfirming || optimisticStage === 'syncing_confirming' || optimisticStage === 'syncing_paid' || optimisticStage === 'reverting') return 2;
    return 1;
  }, [webhooks.length, orderStatus, isConfirming, optimisticStage]);

  const stepLabels = isZh
    ? ['创建订单', '链上广播', '区块确认', 'Webhook 验签']
    : ['Order Created', 'Tx Broadcast', 'Confirmations', 'Webhook Verified'];

  const copyWebhook = (ev: WebhookEventRecord) => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(ev.payload).then(() => {
      setCopiedWebhookId(ev.id);
      window.setTimeout(() => setCopiedWebhookId((c) => (c === ev.id ? null : c)), 1800);
    });
  };

  return (
    <div className="demo-panel demo-panel-pro">
      <div className="demo-panel-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 700, fontSize: 14.5 }}>
              {isZh ? '🧪 Sandbox 链上交互控制台' : '🧪 Sandbox On-Chain Console'}
            </span>
            <span className="demo-intent-badge">{intents[intent].title}</span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
            {isZh
              ? '所有按钮经由受控后端代理调用内网 Foundry Anvil 执行真实 ERC-20 交易'
              : 'Actions execute real ERC-20 transactions on the private Foundry Anvil node'}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="btn btn-ghost btn-sm demo-cmd-trigger"
            onClick={() => setPaletteOpen(true)}
          >
            <IconCommand size={13} />
            <kbd className="demo-kbd">⌘K</kbd>
          </button>
          <a href={`/?lang=${lang}`} className="btn btn-ghost btn-sm">
            {isZh ? '返回沙盒首页' : 'Sandbox Home'}
          </a>
        </div>
      </div>

      {/* Self-explanatory 4-step lifecycle bar */}
      <div className="demo-stepper" aria-label={isZh ? '演示生命周期进度' : 'Demo lifecycle progress'}>
        {stepLabels.map((label, idx) => {
          const num = idx + 1;
          const state = num < stepIndex ? 'done' : num === stepIndex ? 'active' : 'todo';
          return (
            <div key={label} className={`demo-stepper-item ${state}`}>
              <span className="demo-stepper-dot">{state === 'done' ? '✓' : num}</span>
              <span className="demo-stepper-label">{label}</span>
            </div>
          );
        })}
      </div>

      {/* Optimistic live sync indicator */}
      {optimisticStage !== 'idle' && (
        <div className="demo-optimistic-bar" role="status" aria-live="polite">
          <span className="demo-pulse-ring" aria-hidden="true" />
          <span>
            {optimisticStage === 'reverting'
              ? isZh
                ? '正在通过 evm_revert 执行链重组回滚，等待扫块器同步回退...'
                : 'Reverting block via evm_revert; waiting for scanner to roll back...'
              : optimisticStage === 'syncing_confirming'
                ? isZh
                  ? '1-Block 交易已广播，正在等待 SSE 同步至 Confirming...'
                  : '1-block tx broadcasted; syncing Confirming state via SSE...'
                : optimisticStage === 'orphan_sent'
                  ? isZh
                    ? '少付交易已广播，扫块器将在 ~4s 内将其归档到孤儿账本...'
                    : 'Underpaid tx broadcasted; scanner will archive it to Orphan Ledger in ~4s...'
                  : isZh
                    ? '交易与确认区块已提交 Anvil，正在等待 SSE 实时跳绿（~2–4s）...'
                    : 'Transfer & blocks submitted to Anvil; syncing Paid state via SSE (~2–4s)...'}
          </span>
          {lastTxHash && <code className="mono demo-tx-chip">{lastTxHash.slice(0, 12)}…</code>}
        </div>
      )}

      {/* Context-aware action controls */}
      {isTerminal ? (
        <div className="demo-terminal-bar">
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            {orderStatus === 'expired'
              ? isZh
                ? '该订单已过期。你可以 1 秒再开一笔新订单继续体验。'
                : 'This order has expired. Spin up a fresh order in 1 click to continue.'
              : isZh
                ? '🎉 订单已完成闭环！下一步可查看下方 Webhook 验签报文，或继续体验下一个场景。'
                : '🎉 Order lifecycle complete! Inspect verified webhooks below or jump to the next scenario.'}
          </div>
          <div className="demo-btn-grid" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy !== null}
              onClick={() => createNewOrder(nextSuggestedIntent)}
            >
              <IconPlus size={14} />
              {busy === 'new'
                ? isZh
                  ? '创建中...'
                  : 'Creating...'
                : isZh
                  ? `体验下一场景：${intents[nextSuggestedIntent].title}`
                  : `Next: ${intents[nextSuggestedIntent].title}`}
              <kbd className="demo-kbd">N</kbd>
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={openReadOnlyAdmin}>
              {isZh ? '🛡️ 在只读后台查看订单' : '🛡️ View in Read-Only Admin'}
            </button>
          </div>
        </div>
      ) : isConfirming ? (
        <div className="demo-action-groups">
          <div className="demo-primary-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy !== null || cooldown > 0}
              onClick={triggerReorg}
            >
              <IconRefresh size={14} />
              {busy === 'reorg'
                ? isZh
                  ? '正在执行 evm_revert...'
                  : 'Reverting...'
                : isZh
                  ? '🔄 触发真实 Reorg 回滚 (evm_revert)'
                  : '🔄 Trigger Real Reorg (evm_revert)'}
              <kbd className="demo-kbd">R</kbd>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy !== null || cooldown > 0}
              onClick={triggerMine}
            >
              {busy === 'mine'
                ? isZh
                  ? '推进出块中...'
                  : 'Mining...'
                : isZh
                  ? '⛏️ 推进 20 块完成确认'
                  : '⛏️ Mine 20 Blocks to Confirm'}
              <kbd className="demo-kbd">M</kbd>
            </button>
          </div>
        </div>
      ) : (
        <div className="demo-action-groups">
          <div className="demo-primary-actions">
            <button
              type="button"
              className={`btn btn-sm ${intent === 'standard' || intent === 'easypay' ? 'btn-primary' : 'btn-ghost'}`}
              disabled={busy !== null || cooldown > 0}
              onClick={() => triggerPay('exact')}
            >
              {busy === 'exact'
                ? isZh
                  ? '广播中...'
                  : 'Broadcasting...'
                : isZh
                  ? '⚡ 一键足额支付 (秒确认)'
                  : '⚡ Instant Exact Pay'}
              <kbd className="demo-kbd">P</kbd>
            </button>
            <button
              type="button"
              className={`btn btn-sm ${intent === 'reorg' ? 'btn-primary' : 'btn-ghost'}`}
              disabled={busy !== null || cooldown > 0}
              onClick={() => triggerPay('confirming')}
            >
              {busy === 'confirming'
                ? isZh
                  ? '广播中...'
                  : 'Broadcasting...'
                : isZh
                  ? '⏳ 1-Block 入账 (测 Reorg)'
                  : '⏳ 1-Block Pay (Test Reorg)'}
              <kbd className="demo-kbd">C</kbd>
            </button>
            <button
              type="button"
              className={`btn btn-sm ${intent === 'orphan' ? 'btn-primary' : 'btn-ghost'}`}
              disabled={busy !== null || cooldown > 0}
              onClick={() => triggerPay('underpay')}
            >
              {busy === 'underpay'
                ? isZh
                  ? '广播中...'
                  : 'Broadcasting...'
                : isZh
                  ? '⚠️ 模拟少付 (触发 Orphan)'
                  : '⚠️ Simulate Underpay (Orphan)'}
              <kbd className="demo-kbd">U</kbd>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy !== null || cooldown > 0 || !canReorg}
              title={
                canReorg
                  ? isZh
                    ? '回滚上一笔 1-Block 交易'
                    : 'Revert the pending 1-block tx'
                  : isZh
                    ? '请先点击「1-Block 入账」后再触发 Reorg'
                    : 'Send a 1-block confirming tx first'
              }
              onClick={triggerReorg}
            >
              {busy === 'reorg'
                ? isZh
                  ? '回滚中...'
                  : 'Reverting...'
                : isZh
                  ? '🔄 触发 Reorg'
                  : '🔄 Trigger Reorg'}
              <kbd className="demo-kbd">R</kbd>
            </button>
          </div>
        </div>
      )}

      {cooldown > 0 && (
        <div className="demo-cooldown-hint">
          <IconClock size={13} />
          <span>{isZh ? `防刷限流冷却中：${cooldown}s` : `Rate limit cooldown: ${cooldown}s`}</span>
        </div>
      )}

      {notice && (
        <div
          className={`callout ${
            notice.kind === 'error'
              ? 'callout-danger'
              : notice.kind === 'warn'
                ? 'callout-warn'
                : notice.kind === 'success'
                  ? 'callout-success'
                  : 'callout-info'
          }`}
          style={{ marginTop: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}
        >
          <span>{notice.text}</span>
          {notice.orphanLink && (
            <button type="button" className="btn btn-primary btn-sm" onClick={openOrphanLedger}>
              {isZh ? '打开后台 Orphan 账本一键补单 →' : 'Open Orphan Ledger to Recover →'}
            </button>
          )}
          {notice.reorgFix && !isTerminal && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => triggerPay('confirming')}>
              {isZh ? '先发起 1-Block 入账 →' : 'Send 1-Block Transfer First →'}
            </button>
          )}
        </div>
      )}

      {/* Webhook real-time drawer with progressive disclosure */}
      <div className="demo-webhook-drawer">
        <button
          type="button"
          className="demo-webhook-toggle"
          aria-expanded={showWebhooks}
          onClick={() => setShowWebhooks((s) => !s)}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <IconWebhook size={14} />
            {isZh
              ? `内置商户 Webhook 实时回调与验签 (${webhooks.length})`
              : `Built-in Webhook Delivery & Verification (${webhooks.length})`}
            {webhooks.some((w) => w.verified) && (
              <span className="badge badge-success" style={{ fontSize: 11 }}>
                {isZh ? '验签通过' : 'Verified'}
              </span>
            )}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <kbd className="demo-kbd">W</kbd>
            {showWebhooks ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
          </span>
        </button>

        {showWebhooks && (
          <div className="demo-webhook-list">
            {webhooks.length === 0 ? (
              <div className="demo-webhook-empty">
                {orderStatus === 'paid' || orderStatus === 'overpaid' ? (
                  <>
                    <span className="demo-pulse-ring" aria-hidden="true" />
                    <span>
                      {isZh
                        ? '订单已确认，Transactional Outbox 正在投递并验签 Webhook...'
                        : 'Order confirmed. Transactional Outbox is delivering & verifying webhook...'}
                    </span>
                  </>
                ) : (
                  <span>
                    {isZh
                      ? '尚未触发回调。点击上方「⚡ 一键足额支付」后，此处将自动展开网关推送的 JSON 与 HMAC-SHA256 验签结果。'
                      : 'No deliveries yet. Click "⚡ Instant Exact Pay" above to inspect the live JSON payload & HMAC-SHA256 verification.'}
                  </span>
                )}
              </div>
            ) : (
              webhooks.map((ev) => {
                const expanded = expandedWebhookId === ev.id;
                return (
                  <div key={ev.id} className="demo-webhook-item">
                    <div
                      className="demo-webhook-item-head"
                      onClick={() => setExpandedWebhookId(expanded ? null : ev.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setExpandedWebhookId(expanded ? null : ev.id);
                        }
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        {expanded ? <IconChevronDown size={13} /> : <IconChevronRight size={13} />}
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

                    {expanded && (
                      <div style={{ marginTop: 8 }}>
                        {ev.signature && (
                          <div className="mono" style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 6, wordBreak: 'break-all' }}>
                            {isZh ? '签名' : 'Signature'}: {ev.signature}
                          </div>
                        )}
                        <div style={{ position: 'relative' }}>
                          <pre className="demo-webhook-pre">{ev.payload}</pre>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm demo-pre-copy"
                            onClick={() => copyWebhook(ev)}
                          >
                            {copiedWebhookId === ev.id ? <IconCheck size={12} /> : <IconCopy size={12} />}
                            {copiedWebhookId === ev.id ? (isZh ? '已复制' : 'Copied') : isZh ? '复制 JSON' : 'Copy'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      <CommandPalette
        open={paletteOpen}
        lang={lang}
        items={commandItems}
        onClose={() => setPaletteOpen(false)}
      />

      <DemoUndoToast toast={undoToast} onDismiss={() => setUndoToast(null)} />
    </div>
  );
}
