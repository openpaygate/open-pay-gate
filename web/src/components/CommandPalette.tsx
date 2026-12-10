import React, { useEffect, useMemo, useRef, useState } from 'react';
import { IconSearch } from '../icons';
import { Modal, UILang } from '../lib/ui';

export type CommandItem = {
  id: string;
  group: string;
  label: string;
  subtitle?: string;
  keywords?: string;
  shortcut?: string;
  icon?: React.ReactNode;
  onSelect: () => void;
};

export function CommandPalette({
  open,
  lang,
  items,
  onClose,
  onSearchOrder,
}: {
  open: boolean;
  lang: UILang;
  items: CommandItem[];
  onClose: () => void;
  onSearchOrder?: (query: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = !q
      ? items
      : items.filter((it) => {
          const hay = `${it.label} ${it.subtitle || ''} ${it.keywords || ''} ${it.group}`.toLowerCase();
          return hay.includes(q);
        });

    // Context-aware intent: if user pasted an order ID, tx hash, or wallet address, surface a direct lookup action at top.
    const raw = query.trim();
    const smart: CommandItem[] = [];
    if (raw && onSearchOrder) {
      const looksLikeOrder = /^ord_/i.test(raw);
      const looksLikeHashOrAddr = /^0x[0-9a-fA-F]{8,}$/.test(raw) || /^T[1-9A-HJ-NP-Za-km-z]{16,}$/.test(raw);
      if (looksLikeOrder || looksLikeHashOrAddr || (matched.length === 0 && raw.length >= 3)) {
        smart.push({
          id: '__smart_order_search',
          group: lang === 'zh' ? '智能直达' : 'Quick Lookup',
          label: lang === 'zh' ? `在收款订单中搜索 "${raw}"` : `Search orders for "${raw}"`,
          subtitle: looksLikeOrder
            ? lang === 'zh'
              ? '识别为订单号 · 回车直达'
              : 'Detected Order ID · Press Enter'
            : looksLikeHashOrAddr
              ? lang === 'zh'
                ? '识别为链上地址/哈希 · 回车查询'
                : 'Detected on-chain address/hash · Press Enter'
              : undefined,
          onSelect: () => onSearchOrder(raw),
        });
      }
    }
    return [...smart, ...matched];
  }, [items, query, lang, onSearchOrder]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!open) return null;

  const grouped: { group: string; list: (CommandItem & { _idx: number })[] }[] = [];
  const map = new Map<string, (CommandItem & { _idx: number })[]>();
  filtered.forEach((item, idx) => {
    const arr = map.get(item.group) || [];
    arr.push({ ...item, _idx: idx });
    if (!map.has(item.group)) {
      map.set(item.group, arr);
      grouped.push({ group: item.group, list: arr });
    }
  });

  const runItem = (item?: CommandItem) => {
    if (!item) return;
    onClose();
    item.onSelect();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runItem(filtered[activeIdx]);
    }
  };

  return (
    <div className="cmdk-backdrop anim-fade-in" onClick={onClose} role="dialog" aria-modal="true">
      <div className="cmdk-dialog anim-scale-in" onClick={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
        <div className="cmdk-input-wrap">
          <IconSearch size={16} />
          <input
            ref={inputRef}
            className="cmdk-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              lang === 'zh'
                ? '输入页面、操作指令，或直接粘贴 Order ID / 地址...'
                : 'Jump to page, run command, or paste Order ID / address...'
            }
          />
          <span className="kbd">Esc</span>
        </div>
        <div className="cmdk-list">
          {grouped.length === 0 ? (
            <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: 13, color: 'var(--muted)' }}>
              {lang === 'zh' ? '没有匹配的指令' : 'No matching commands'}
            </div>
          ) : (
            grouped.map((g) => (
              <div key={g.group}>
                <div className="cmdk-group-label">{g.group}</div>
                {g.list.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    className={`cmdk-item ${it._idx === activeIdx ? 'active' : ''}`}
                    onMouseEnter={() => setActiveIdx(it._idx)}
                    onClick={() => runItem(it)}
                  >
                    <span className="cmdk-item-left">
                      {it.icon}
                      <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                        <span>{it.label}</span>
                        {it.subtitle && <span className="cmdk-item-sub">{it.subtitle}</span>}
                      </span>
                    </span>
                    {it.shortcut && (
                      <span style={{ display: 'inline-flex', gap: 4, flexShrink: 0 }}>
                        {it.shortcut.split(' ').map((k, idx) => (
                          <span className="kbd" key={idx}>
                            {k}
                          </span>
                        ))}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
        <div className="cmdk-footer">
          <span>{lang === 'zh' ? '↑↓ 选择 · Enter 执行 · Esc 关闭' : '↑↓ Navigate · Enter Run · Esc Close'}</span>
          <span>{lang === 'zh' ? '按 ? 查看全部快捷键' : 'Press ? for all shortcuts'}</span>
        </div>
      </div>
    </div>
  );
}

export function ShortcutsModal({ open, lang, onClose }: { open: boolean; lang: UILang; onClose: () => void }) {
  if (!open) return null;
  const rows: { keys: string[]; desc: string }[] =
    lang === 'zh'
      ? [
          { keys: ['⌘/Ctrl', 'K'], desc: '打开全局命令面板' },
          { keys: ['/'], desc: '聚焦订单搜索框' },
          { keys: ['N'], desc: '触发当前页面主要新建操作' },
          { keys: ['R'], desc: '刷新当前数据' },
          { keys: ['J', 'K'], desc: '在订单/回调列表中上下移动选中行' },
          { keys: ['Enter'], desc: '打开当前选中行的详情抽屉' },
          { keys: ['Esc'], desc: '关闭弹窗 / 详情抽屉 / 命令面板' },
          { keys: ['G', 'O / D / P / W / C / R / H / S'], desc: '快速切页（概览/订单/项目/钱包/链/孤儿/回调/设置）' },
          { keys: ['⌘/Ctrl', 'Enter'], desc: '在弹窗中直接提交表单' },
        ]
      : [
          { keys: ['⌘/Ctrl', 'K'], desc: 'Open Command Palette' },
          { keys: ['/'], desc: 'Focus order search input' },
          { keys: ['N'], desc: 'Trigger primary create action on current page' },
          { keys: ['R'], desc: 'Refresh dashboard data' },
          { keys: ['J', 'K'], desc: 'Move selection down/up in lists' },
          { keys: ['Enter'], desc: 'Open inspector drawer for selected row' },
          { keys: ['Esc'], desc: 'Close modal, drawer, or palette' },
          { keys: ['G', 'O / D / P / W / C / R / H / S'], desc: 'Go to Overview/Orders/Projects/Wallets/Chains/Orphans/Webhooks/Settings' },
          { keys: ['⌘/Ctrl', 'Enter'], desc: 'Submit active modal form' },
        ];

  return (
    <Modal title={lang === 'zh' ? '键盘快捷键' : 'Keyboard Shortcuts'} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {rows.map((r, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, fontSize: 13 }}>
            <span style={{ color: 'var(--text-secondary)' }}>{r.desc}</span>
            <span style={{ display: 'inline-flex', gap: 4, flexShrink: 0 }}>
              {r.keys.map((k, j) => (
                <span className="kbd" key={j}>
                  {k}
                </span>
              ))}
            </span>
          </div>
        ))}
      </div>
    </Modal>
  );
}
