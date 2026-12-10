import React, { useEffect, useRef, useState } from 'react';
import { IconAlert, IconCheck, IconChevronDown, IconChevronRight, IconClose, IconUndo } from '../icons';

export type UILang = 'zh' | 'en';

export async function safeFetchJSON(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: any }> {
  const res = await fetch(url, { credentials: 'same-origin', ...init });
  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text || `HTTP ${res.status}` };
  }
  return { ok: res.ok, status: res.status, data };
}

/** Human-readable duration helper (e.g., 1800 -> "30 分钟" / "30 min"). */
export function formatDurationHuman(seconds: number | string, lang: UILang): string {
  const n = typeof seconds === 'string' ? parseInt(seconds, 10) : seconds;
  if (Number.isNaN(n) || n < 0) return '';
  if (n === 0) return lang === 'zh' ? '关闭' : 'Off';
  if (n < 60) return lang === 'zh' ? `${n} 秒` : `${n}s`;
  const mins = Math.floor(n / 60);
  const remS = n % 60;
  if (mins < 60) {
    if (remS === 0) return lang === 'zh' ? `${mins} 分钟` : `${mins} min`;
    return lang === 'zh' ? `${mins} 分 ${remS} 秒` : `${mins}m ${remS}s`;
  }
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  if (remM === 0) return lang === 'zh' ? `${hrs} 小时` : `${hrs}h`;
  return lang === 'zh' ? `${hrs} 小时 ${remM} 分` : `${hrs}h ${remM}m`;
}

/** Unified semantic status dictionary (self-explanatory labels + tooltips). */
type StatusMeta = {
  cls: string;
  zh: string;
  en: string;
  hintZh: string;
  hintEn: string;
};

const STATUS_DICT: Record<string, StatusMeta> = {
  created: {
    cls: 'badge-neutral',
    zh: '待选链',
    en: 'Created',
    hintZh: '订单已创建，等待买家在收银台选择付款网络',
    hintEn: 'Order created, waiting for payer to pick a network',
  },
  pending: {
    cls: 'badge-primary',
    zh: '待支付',
    en: 'Pending',
    hintZh: '已分配收款地址与精确金额，正在监听链上入账',
    hintEn: 'Deposit address assigned; listening for on-chain transfer',
  },
  detected: {
    cls: 'badge-primary',
    zh: '已检测到',
    en: 'Detected',
    hintZh: '链上已发现匹配转账，等待区块确认',
    hintEn: 'Matching on-chain transfer detected; awaiting confirmations',
  },
  confirming: {
    cls: 'badge-primary',
    zh: '确认中',
    en: 'Confirming',
    hintZh: '区块确认中，达到安全确认数后自动完结防回滚',
    hintEn: 'Confirming blocks for reorg protection before finalization',
  },
  paid: {
    cls: 'badge-success',
    zh: '已支付',
    en: 'Paid',
    hintZh: '资金已安全确认并直达商户钱包',
    hintEn: 'Confirmed on-chain and settled directly to merchant wallet',
  },
  overpaid: {
    cls: 'badge-success',
    zh: '超额支付',
    en: 'Overpaid',
    hintZh: '实付金额高于应付金额，订单已自动放行',
    hintEn: 'Paid amount exceeded expected amount; order finalized',
  },
  underpaid: {
    cls: 'badge-warn',
    zh: '少付待核',
    en: 'Underpaid',
    hintZh: '实付低于应付金额，请在孤儿补单中人工核销或联系买家补足',
    hintEn: 'Paid less than expected; reconcile manually in Orphans or request remainder',
  },
  expired: {
    cls: 'badge-danger',
    zh: '已超时',
    en: 'Expired',
    hintZh: '订单已超过有效期关闭（宽限期内入账仍会被记录）',
    hintEn: 'Order expired past TTL (late transfers inside grace period are still captured)',
  },
  cancelled: {
    cls: 'badge-danger',
    zh: '已取消',
    en: 'Cancelled',
    hintZh: '订单已主动取消，不再接受新入账',
    hintEn: 'Order cancelled and closed',
  },
  delivered: {
    cls: 'badge-success',
    zh: '已送达',
    en: 'Delivered',
    hintZh: '商户回调接口已返回 2xx 成功响应',
    hintEn: 'Merchant webhook endpoint acknowledged with 2xx',
  },
  delivering: {
    cls: 'badge-primary',
    zh: '投递中',
    en: 'Delivering',
    hintZh: '正在向商户发送回调请求',
    hintEn: 'Delivering webhook payload to merchant endpoint',
  },
  failed: {
    cls: 'badge-danger',
    zh: '投递失败',
    en: 'Failed',
    hintZh: '回调失败，系统按指数退避重试，也可手动重发',
    hintEn: 'Delivery failed; retrying with exponential backoff or resend manually',
  },
  healthy: {
    cls: 'badge-success',
    zh: '正常',
    en: 'Healthy',
    hintZh: '扫块节点运行正常，延迟在健康范围内',
    hintEn: 'Scanner healthy and synced with chain head',
  },
  degraded: {
    cls: 'badge-danger',
    zh: '异常/延迟',
    en: 'Degraded',
    hintZh: 'RPC 节点报错或区块延迟偏高，点击检查配置',
    hintEn: 'RPC error or high block lag; click to inspect chain config',
  },
};

export function getStatusMeta(status: string, lang: UILang = 'zh'): { cls: string; label: string; hint: string } {
  const key = (status || '').toLowerCase();
  const meta = STATUS_DICT[key];
  if (!meta) {
    return { cls: 'badge-neutral', label: status || '-', hint: status || '' };
  }
  return {
    cls: meta.cls,
    label: lang === 'zh' ? meta.zh : meta.en,
    hint: lang === 'zh' ? meta.hintZh : meta.hintEn,
  };
}

export function StatusBadge({
  status,
  lang = 'zh',
  suffix,
}: {
  status: string;
  lang?: UILang;
  suffix?: string;
}) {
  const m = getStatusMeta(status, lang);
  return (
    <span className={`badge ${m.cls}`} title={m.hint}>
      {m.label}
      {suffix ? ` ${suffix}` : ''}
    </span>
  );
}

/** Lightweight top-of-stack tracker so Escape only dismisses the topmost overlay (Modal / Drawer). */
const overlayStack: symbol[] = [];

/** Focus-managed, Escape-dismissible, Cmd/Ctrl+Enter-submittable Modal. */
export function Modal({
  title,
  onClose,
  onSubmit,
  wide,
  children,
  footer,
}: {
  title: React.ReactNode;
  onClose: () => void;
  onSubmit?: () => void;
  wide?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const onSubmitRef = useRef(onSubmit);
  onCloseRef.current = onClose;
  onSubmitRef.current = onSubmit;

  useEffect(() => {
    const layerId = Symbol('modal');
    overlayStack.push(layerId);
    const prevFocused = document.activeElement as HTMLElement | null;
    const card = cardRef.current;
    if (card) {
      const firstInput = card.querySelector<HTMLElement>(
        'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), button[data-autofocus]'
      );
      if (firstInput) {
        firstInput.focus();
      } else {
        card.focus();
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (overlayStack[overlayStack.length - 1] !== layerId) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && onSubmitRef.current) {
        e.preventDefault();
        e.stopPropagation();
        onSubmitRef.current();
      } else if (e.key === 'Tab' && card) {
        const focusables = Array.from(
          card.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !card.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last || !card.contains(document.activeElement)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      const idx = overlayStack.lastIndexOf(layerId);
      if (idx !== -1) overlayStack.splice(idx, 1);
      window.removeEventListener('keydown', onKeyDown);
      if (prevFocused && typeof prevFocused.focus === 'function') {
        prevFocused.focus();
      }
    };
  }, []);

  return (
    <div className="modal-backdrop anim-fade-in" onClick={onClose} role="dialog" aria-modal="true">
      <div
        ref={cardRef}
        tabIndex={-1}
        className={`modal-card anim-scale-in${wide ? ' modal-wide' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>{title}</h3>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close" title="Esc">
            <IconClose size={16} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

/** Right-side Inspector Drawer for progressive disclosure without losing table context. */
export function Drawer({
  title,
  subtitle,
  onClose,
  children,
  footer,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const layerId = Symbol('drawer');
    overlayStack.push(layerId);
    const onKeyDown = (e: KeyboardEvent) => {
      if (overlayStack[overlayStack.length - 1] !== layerId) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      const idx = overlayStack.lastIndexOf(layerId);
      if (idx !== -1) overlayStack.splice(idx, 1);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <div className="drawer-backdrop anim-fade-in" onClick={onClose} role="dialog" aria-modal="true">
      <aside className="drawer-panel anim-slide-in-right" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div style={{ minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 600 }}>{title}</h3>
            {subtitle && (
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {subtitle}
              </div>
            )}
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close" title="Esc">
            <IconClose size={16} />
          </button>
        </div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-footer">{footer}</div>}
      </aside>
    </div>
  );
}

/** In-app high-risk confirmation dialog replacing native window.confirm() for irreversible side effects. */
export function ConfirmDialog({
  title,
  description,
  consequences,
  confirmLabel,
  cancelLabel,
  danger = true,
  busy = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  description: string;
  consequences?: string[];
  confirmLabel: string;
  cancelLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      onSubmit={busy ? undefined : onConfirm}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            className={`btn ${danger ? 'btn-danger-solid' : 'btn-primary'}`}
            onClick={onConfirm}
            disabled={busy}
            data-autofocus
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>{description}</p>
      {consequences && consequences.length > 0 && (
        <div className={`callout ${danger ? 'callout-danger' : 'callout-warn'}`} style={{ flexDirection: 'column', gap: 6 }}>
          {consequences.map((item, idx) => (
            <div key={idx} style={{ display: 'flex', alignItems: 'flex-start', gap: 7 }}>
              <span style={{ flexShrink: 0, marginTop: 2, display: 'inline-flex' }}>
                <IconAlert size={14} />
              </span>
              <span>{item}</span>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

/** Actionable Empty State component replacing bare "-" placeholders. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  secondaryAction,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: { label: string; onClick: () => void };
  secondaryAction?: { label: string; onClick: () => void };
}) {
  return (
    <div className="empty-state-rich">
      {icon && <div className="empty-state-icon">{icon}</div>}
      <div className="empty-state-title">{title}</div>
      {description && <div className="empty-state-desc">{description}</div>}
      {(action || secondaryAction) && (
        <div className="empty-state-actions">
          {action && (
            <button className="btn btn-primary btn-sm" onClick={action.onClick}>
              {action.label}
            </button>
          )}
          {secondaryAction && (
            <button className="btn btn-secondary btn-sm" onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Progressive disclosure collapsible container. */
export function CollapsibleSection({
  title,
  summary,
  defaultOpen = false,
  children,
}: {
  title: React.ReactNode;
  summary?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="collapsible">
      <button type="button" className="collapsible-trigger" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="collapsible-left">
          {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
          <span>{title}</span>
        </span>
        {summary && <span className="collapsible-summary">{summary}</span>}
      </button>
      {open && <div className="collapsible-body">{children}</div>}
    </div>
  );
}

/** Toast & Undo-Toast floating notification. */
export type ToastMessage = {
  id: string;
  kind: 'success' | 'error' | 'undo';
  text: string;
  undoLabel?: string;
  durationMs?: number;
  onUndo?: () => void;
};

export function ToastItem({ toast, onDismiss }: { toast: ToastMessage; onDismiss: () => void }) {
  const isUndo = toast.kind === 'undo' && Boolean(toast.onUndo);
  return (
    <div
      className={`toast anim-toast-in ${
        toast.kind === 'error' ? 'toast-error' : toast.kind === 'success' ? 'toast-success' : 'toast-undo'
      }`}
      role="status"
      aria-live="polite"
    >
      <div className="toast-content">
        {toast.kind === 'error' ? <IconAlert size={15} /> : isUndo ? <IconUndo size={15} /> : <IconCheck size={15} />}
        <span style={{ flex: 1 }}>{toast.text}</span>
        {isUndo && (
          <button
            type="button"
            className="toast-undo-btn"
            onClick={() => {
              toast.onUndo?.();
              onDismiss();
            }}
          >
            {toast.undoLabel || 'Undo'}
          </button>
        )}
      </div>
      {isUndo && toast.durationMs && (
        <div
          className="toast-progress"
          style={{ animationDuration: `${toast.durationMs}ms` }}
        />
      )}
    </div>
  );
}

/** Skeleton primitives for zero-flash loading states. */
export function Skeleton({ width = '100%', height = 14, radius = 6 }: { width?: string | number; height?: number; radius?: number }) {
  return <span className="skeleton" style={{ width, height, borderRadius: radius }} aria-hidden="true" />;
}

export function CheckoutSkeleton() {
  return (
    <div className="checkout-canvas">
      <div className="checkout-shell">
        <div className="checkout-card">
          <div className="checkout-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Skeleton width={34} height={34} radius={10} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <Skeleton width={110} height={14} />
                <Skeleton width={150} height={11} />
              </div>
            </div>
            <Skeleton width={76} height={24} radius={999} />
          </div>
          <div className="checkout-amount-banner">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Skeleton width={120} height={12} />
              <Skeleton width={170} height={28} />
            </div>
            <Skeleton width={78} height={30} radius={8} />
          </div>
          <div className="checkout-body">
            <div className="stepper">
              <Skeleton height={16} />
              <Skeleton height={16} />
              <Skeleton height={16} />
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Skeleton width={108} height={32} radius={999} />
              <Skeleton width={108} height={32} radius={999} />
              <Skeleton width={108} height={32} radius={999} />
            </div>
            <div className="qr-stage">
              <Skeleton width={196} height={196} radius={14} />
              <div style={{ marginTop: 12, width: '75%' }}>
                <Skeleton height={12} />
              </div>
            </div>
            <Skeleton height={54} radius={12} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function AdminBootSkeleton() {
  return (
    <div className="auth-page">
      <div className="auth-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Skeleton width={140} height={24} />
          <Skeleton width={68} height={24} />
        </div>
        <Skeleton width="65%" height={20} />
        <Skeleton width="90%" height={13} />
        <Skeleton height={38} radius={8} />
        <Skeleton height={38} radius={8} />
        <Skeleton height={42} radius={8} />
      </div>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <>
      <div className="kpi-grid">
        {[0, 1, 2, 3].map((i) => (
          <div className="kpi-card" key={i} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <Skeleton width="45%" height={12} />
            <Skeleton width="65%" height={26} />
            <Skeleton width="80%" height={11} />
          </div>
        ))}
      </div>
      <div className="panel" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Skeleton width="30%" height={16} />
        <Skeleton height={44} radius={8} />
        <Skeleton height={44} radius={8} />
        <Skeleton height={44} radius={8} />
      </div>
    </>
  );
}
