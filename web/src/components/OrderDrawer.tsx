import React from 'react';
import { ChainDot, IconCheck, IconCopy, IconExternal, IconRefresh } from '../icons';
import { Drawer, StatusBadge, UILang } from '../lib/ui';

export function OrderDrawer({
  order,
  projectName,
  webhooks,
  lang,
  copiedKey,
  demoMode,
  pendingIds,
  onCopy,
  onMarkPaid,
  onCancelOrder,
  onResendWebhook,
  onClose,
}: {
  order: any | null;
  projectName: string;
  webhooks: any[];
  lang: UILang;
  copiedKey: string;
  demoMode: boolean;
  pendingIds: Set<string>;
  onCopy: (key: string, val: string) => void;
  onMarkPaid: (o: any) => void;
  onCancelOrder: (o: any) => void;
  onResendWebhook: (whID: string) => void;
  onClose: () => void;
}) {
  if (!order) return null;
  const isZh = lang === 'zh';
  const isTerminal = order.Status === 'paid' || order.Status === 'overpaid' || order.Status === 'cancelled';
  const canCancel = order.Status === 'created' || order.Status === 'pending';
  const relatedWebhooks = webhooks.filter((w) => w.OrderID === order.ID);
  const checkoutPath = `/checkout/${order.CheckoutToken}`;
  const checkoutFullUrl = typeof window !== 'undefined' ? `${window.location.origin}${checkoutPath}` : checkoutPath;

  return (
    <Drawer
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span>{isZh ? '订单详情' : 'Order Inspector'}</span>
          <StatusBadge status={order.Status} lang={lang} />
        </span>
      }
      subtitle={<span className="mono">{order.ID}</span>}
      onClose={onClose}
      footer={
        <>
          <a href={checkoutPath} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm" style={{ textDecoration: 'none' }}>
            {isZh ? '打开收银台' : 'Open Checkout'} <IconExternal size={12} />
          </a>
          <button className="btn btn-secondary btn-sm" onClick={() => onCopy(`chk-${order.ID}`, checkoutFullUrl)}>
            {copiedKey === `chk-${order.ID}` ? <IconCheck size={13} /> : <IconCopy size={13} />}
            {copiedKey === `chk-${order.ID}` ? (isZh ? '已复制链接' : 'Copied') : isZh ? '复制收银台链接' : 'Copy Link'}
          </button>
          {!isTerminal && (
            <button
              className="btn btn-primary btn-sm"
              disabled={demoMode || pendingIds.has(`paid-${order.ID}`)}
              title={demoMode ? (isZh ? '演示环境只读' : 'Read-only in demo mode') : undefined}
              onClick={() => onMarkPaid(order)}
            >
              {isZh ? '人工确认已付' : 'Mark Paid'}
            </button>
          )}
          {canCancel && (
            <button
              className="btn btn-danger btn-sm"
              disabled={demoMode || pendingIds.has(`cancel-${order.ID}`)}
              title={demoMode ? (isZh ? '演示环境只读' : 'Read-only in demo mode') : undefined}
              onClick={() => onCancelOrder(order)}
            >
              {isZh ? '取消订单' : 'Cancel Order'}
            </button>
          )}
        </>
      }
    >
      <div className="kv-grid">
        <div className="kv-item">
          <div className="kv-label">{isZh ? '所属项目' : 'Project'}</div>
          <div className="kv-value">{projectName}</div>
        </div>
        <div className="kv-item">
          <div className="kv-label">{isZh ? '商户订单号' : 'Merchant Order ID'}</div>
          <div className="kv-value mono">{order.MerchantOrderID || '-'}</div>
        </div>
        <div className="kv-item">
          <div className="kv-label">{isZh ? '法币金额' : 'Fiat Amount'}</div>
          <div className="kv-value mono">
            {order.FiatAmount} {order.FiatCurrency}
          </div>
        </div>
        <div className="kv-item">
          <div className="kv-label">{isZh ? '链与币种' : 'Chain / Asset'}</div>
          <div className="kv-value">
            {order.Chain ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <ChainDot chain={order.Chain} />
                {order.Chain.toUpperCase()} / {order.Asset}
              </span>
            ) : (
              <span style={{ color: 'var(--muted)' }}>{isZh ? '待买家选择' : 'Awaiting selection'}</span>
            )}
          </div>
        </div>
        <div className="kv-item">
          <div className="kv-label">{isZh ? '应付金额' : 'Expected Amount'}</div>
          <div className="kv-value mono">{order.ExpectedAmount ? `${order.ExpectedAmount} ${order.Asset || ''}` : '-'}</div>
        </div>
        <div className="kv-item">
          <div className="kv-label">{isZh ? '实付金额' : 'Paid Amount'}</div>
          <div className="kv-value mono">{order.PaidAmount ? `${order.PaidAmount} ${order.Asset || ''}` : '-'}</div>
        </div>
      </div>

      {order.ReceiveAddress && (
        <div className="copy-field">
          <div style={{ minWidth: 0 }}>
            <div className="copy-field-label">{isZh ? '收款地址' : 'Deposit Address'}</div>
            <div className="copy-field-val mono" style={{ fontSize: 12 }}>
              {order.ReceiveAddress}
            </div>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={() => onCopy(`addr-${order.ID}`, order.ReceiveAddress)}>
            {copiedKey === `addr-${order.ID}` ? <IconCheck size={13} /> : <IconCopy size={13} />}
          </button>
        </div>
      )}

      {order.TxHash && (
        <div className="copy-field">
          <div style={{ minWidth: 0 }}>
            <div className="copy-field-label">
              {isZh ? '链上交易哈希 (TxHash)' : 'Transaction Hash'}
              {typeof order.Confirmations === 'number' && order.RequiredConfirmations ? (
                <span className="mono" style={{ marginLeft: 8 }}>
                  ({order.Confirmations}/{order.RequiredConfirmations} confs)
                </span>
              ) : null}
            </div>
            <div className="copy-field-val mono" style={{ fontSize: 11.5 }}>
              {order.TxHash}
            </div>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={() => onCopy(`tx-${order.ID}`, order.TxHash)}>
            {copiedKey === `tx-${order.ID}` ? <IconCheck size={13} /> : <IconCopy size={13} />}
          </button>
        </div>
      )}

      {/* Related Webhooks (Intent Hub) */}
      <div>
        <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{isZh ? `关联回调记录 (${relatedWebhooks.length})` : `Related Webhooks (${relatedWebhooks.length})`}</span>
        </div>
        {relatedWebhooks.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--muted)', padding: '12px', background: 'var(--bg)', borderRadius: 8, border: '1px solid var(--border)' }}>
            {isZh ? '暂无回调投递记录（订单确认支付后将自动触发）。' : 'No webhook deliveries yet (dispatched automatically once paid).'}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {relatedWebhooks.map((w) => (
              <div
                key={w.ID}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: '10px 12px',
                  background: 'var(--bg)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>
                      {w.EventType}
                    </span>
                    <StatusBadge status={w.Status} lang={lang} suffix={w.LastHTTPStatus ? `· ${w.LastHTTPStatus}` : undefined} />
                  </div>
                  <button
                    className="btn btn-secondary btn-sm"
                    style={{ height: 26, fontSize: 11.5 }}
                    disabled={demoMode || pendingIds.has(`wh-${w.ID}`)}
                    onClick={() => onResendWebhook(w.ID)}
                  >
                    <IconRefresh size={11} className={pendingIds.has(`wh-${w.ID}`) ? 'spin' : undefined} />
                    {isZh ? '重发' : 'Resend'}
                  </button>
                </div>
                <div className="mono" style={{ fontSize: 11.5, color: 'var(--muted)', wordBreak: 'break-all' }}>
                  {w.TargetURL}
                </div>
                {w.LastError && (
                  <div style={{ fontSize: 11.5, color: 'var(--danger)', wordBreak: 'break-word' }}>{w.LastError}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Drawer>
  );
}

export function WebhookDrawer({
  webhook,
  lang,
  demoMode,
  pendingIds,
  onResend,
  onOpenOrder,
  onClose,
}: {
  webhook: any | null;
  lang: UILang;
  demoMode: boolean;
  pendingIds: Set<string>;
  onResend: (whID: string) => void;
  onOpenOrder: (orderID: string) => void;
  onClose: () => void;
}) {
  if (!webhook) return null;
  const isZh = lang === 'zh';
  return (
    <Drawer
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <span>{isZh ? '回调投递详情' : 'Webhook Delivery'}</span>
          <StatusBadge status={webhook.Status} lang={lang} suffix={webhook.LastHTTPStatus ? `· ${webhook.LastHTTPStatus}` : undefined} />
        </span>
      }
      subtitle={<span className="mono">{webhook.ID}</span>}
      onClose={onClose}
      footer={
        <>
          {webhook.OrderID && (
            <button className="btn btn-secondary btn-sm" onClick={() => onOpenOrder(webhook.OrderID)}>
              {isZh ? '查看关联订单' : 'Inspect Order'}
            </button>
          )}
          <button
            className="btn btn-primary btn-sm"
            disabled={demoMode || pendingIds.has(`wh-${webhook.ID}`)}
            onClick={() => onResend(webhook.ID)}
          >
            <IconRefresh size={12} className={pendingIds.has(`wh-${webhook.ID}`) ? 'spin' : undefined} />
            {isZh ? '重新投递' : 'Resend Delivery'}
          </button>
        </>
      }
    >
      <div className="kv-grid">
        <div className="kv-item">
          <div className="kv-label">{isZh ? '事件类型' : 'Event Type'}</div>
          <div className="kv-value mono">{webhook.EventType}</div>
        </div>
        <div className="kv-item">
          <div className="kv-label">{isZh ? '关联订单' : 'Order ID'}</div>
          <div className="kv-value mono">{webhook.OrderID || '-'}</div>
        </div>
        <div className="kv-item">
          <div className="kv-label">{isZh ? '尝试次数' : 'Attempts'}</div>
          <div className="kv-value mono">{webhook.AttemptCount}</div>
        </div>
        <div className="kv-item">
          <div className="kv-label">HTTP Status</div>
          <div className="kv-value mono">{webhook.LastHTTPStatus || '-'}</div>
        </div>
      </div>
      <div className="kv-item">
        <div className="kv-label">{isZh ? '目标回调 URL' : 'Target URL'}</div>
        <div className="kv-value mono" style={{ fontSize: 12 }}>
          {webhook.TargetURL}
        </div>
      </div>
      {webhook.LastError && (
        <div className="callout callout-danger" style={{ flexDirection: 'column', gap: 4 }}>
          <strong>{isZh ? '最近一次错误' : 'Last Error'}</strong>
          <span className="mono" style={{ fontSize: 12, wordBreak: 'break-word' }}>
            {webhook.LastError}
          </span>
        </div>
      )}
    </Drawer>
  );
}
