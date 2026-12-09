import React, { useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ChainDot,
  IconAlert,
  IconCheck,
  IconClose,
  IconCopy,
  IconDownload,
  IconExternal,
  IconFolder,
  IconLogOut,
  IconLogo,
  IconMoon,
  IconOverview,
  IconPlus,
  IconReceipt,
  IconRefresh,
  IconShield,
  IconSun,
  IconWallet,
  IconWebhook,
} from './icons';

async function safeFetchJSON(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: any }> {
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

type Lang = 'zh' | 'en';

type ScannerHealth = {
  chain: string;
  status: string;
  latest_block: number;
  scanned_block: number;
  lag_blocks: number;
  last_error?: string;
};

type CatalogToken = {
  symbol: string;
  contract_address: string;
  decimals: number;
  explorer_token_url?: string;
};

type CatalogChain = {
  id: string;
  name: string;
  family: string;
  token_standard: string;
  evm_chain_id?: number;
  required_confirmations: number;
  scanner_active: boolean;
  tokens: CatalogToken[];
};

type ChainConfigToken = {
  id: string;
  chain_id: string;
  symbol: string;
  aliases: string[];
  contract_address: string;
  decimals: number;
  is_enabled: boolean;
  sort_order: number;
  explorer_token_url?: string;
};

type ChainConfigItem = {
  chain_id: string;
  name: string;
  family: string;
  token_standard: string;
  evm_chain_id?: number;
  explorer_tx_base_url: string;
  explorer_token_base_url: string;
  rpc_urls: string[];
  has_api_key: boolean;
  required_confirmations: number;
  reorg_lookback_blocks: number;
  max_scan_block_range: number;
  is_enabled: boolean;
  scanner_active: boolean;
  sort_order: number;
  tokens: ChainConfigToken[];
};

type NavPage = 'overview' | 'projects' | 'wallets' | 'chains' | 'orders' | 'orphans' | 'webhooks' | 'settings' | 'security';
type ModalKind =
  | null
  | 'create_project'
  | 'edit_project'
  | 'add_wallet'
  | 'create_test_order'
  | 'show_secrets'
  | 'edit_chain'
  | 'add_chain'
  | 'add_token';

const I18N = {
  zh: {
    setupTitle: '初始化管理员账号',
    loginTitle: '登录支付控制台',
    setupDesc: '首次启动网关，请设置管理员账号与至少 10 位的强密码。',
    loginDesc: '100% 非托管多链稳定币支付网关 · 资金直达自有钱包',
    username: '管理员用户名',
    password: '密码',
    totpCode: '2FA 动态验证码 (6 位)',
    totpPlaceholder: '输入 Authenticator 中的 6 位验证码',
    passSetupPlaceholder: '请设置至少 10 位强密码',
    passLoginPlaceholder: '输入管理员密码',
    setupBtn: '完成初始化并登录',
    loginBtn: '登录控制台',
    loginFailed: '登录失败，请检查账号和密码',
    secWorkspace: '工作台',
    secPayments: '收款管理',
    secOps: '风控与安全',
    navOverview: '概览总览',
    navOrders: '收款订单',
    navProjects: '商户项目',
    navWallets: '观察钱包',
    navChains: '链与稳定币',
    navOrphans: '孤儿补单',
    navWebhooks: '回调日志',
    navSettings: '运营设置',
    navSecurity: '安全与 2FA',
    dark: '深色',
    light: '浅色',
    logout: '退出',
    refresh: '刷新',
    syncing: '同步中',
    exportCsv: '导出 CSV',
    ctaTestCheckout: '创建测试收银台',
    ctaNewProject: '新建项目',
    ctaAddWallet: '绑定收款钱包',
    ctaTestOrder: '创建测试订单',
    titleOverview: '概览总览',
    titleProjects: '商户项目与密钥',
    titleWallets: '非托管观察钱包',
    titleChains: '公链与稳定币运营配置',
    titleOrders: '收款订单',
    titleOrphans: '孤儿入账与手动补单',
    titleWebhooks: 'Webhook / 易支付回调日志',
    titleSettings: '全局运营设置（汇率 / 告警）',
    titleSecurity: '管理员安全设置 (密码 / 2FA)',
    kpiVolume: '已确认收款总额 (当前页)',
    kpiVolumeSub: '0% 平台抽成 · 100% 直达钱包',
    kpiOrders: '总订单数',
    kpiOrdersSub: '支持多链自动确认与 Reorg 防护',
    kpiWallets: '在线观察钱包',
    kpiWalletsSub: '覆盖 {n} 个商户项目',
    kpiOrphans: '待核销孤儿入账',
    kpiOrphansSub: '金额偏差自动留痕，一键补单',
    scannerTitle: '链上扫块与 RPC 节点监控',
    scannerSub: '实时追踪各公链最新区块、扫描游标与延迟',
    scannerCount: '{n} 条链已接入',
    scannerEmpty: '尚未在环境变量或链配置中启用公链 RPC 节点（TRON / SOLANA / BSC / BASE 等）。',
    recentOrders: '最近订单动态',
    recentOrdersSub: '快速预览最新 8 笔收款订单',
    viewAll: '查看全部 →',
    searchPlaceholder: '搜索 Order ID / 商户单号 / 收款地址...',
    allStatus: '全部状态',
    searchBtn: '查询',
    prevPage: '上一页',
    nextPage: '下一页',
    cancel: '取消',
    confirm: '确认',
    close: '关闭',
    save: '保存',
    edit: '编辑',
    rotateSecrets: '轮换密钥',
    markPaid: '人工确认已付',
    cancelOrder: '取消订单',
    openCheckout: '收银台',
    awaitSelect: '待买家选择',
    enabled: '已开启',
    disabled: '关闭',
    active: '启用',
    inactive: '停用',
    delete: '删除',
    resend: '重新投递',
    bind: '补单',
    secChangePassTitle: '修改管理员密码',
    secChangePassSub: '建议使用 12 位以上高强度密码；若遗忘密码可通过 CLI `openpaygate reset-password` 重置。',
    curPassword: '当前密码',
    newPassword: '新密码（至少 10 位）',
    updatePassBtn: '更新密码',
    secTotpTitle: '双重身份验证 (TOTP 2FA)',
    secTotpSub: '使用 Google Authenticator / 1Password / Authy 扫描二维码，大幅提升后台安全性。',
    totpEnabledBadge: '已启用 2FA',
    totpDisabledBadge: '未启用',
    setupTotpBtn: '生成 2FA 二维码',
    verifyEnableTotp: '验证并启用 2FA',
    disableTotpBtn: '关闭 2FA',
    editProjTitle: '编辑项目参数',
    orderTTL: '订单有效期（秒，60–86400）',
    gracePeriod: '超时宽限期（秒，0–86400）',
  },
  en: {
    setupTitle: 'Initialize Admin Account',
    loginTitle: 'Sign In to Console',
    setupDesc: 'First-time setup: create an admin account with a strong password (>= 10 characters).',
    loginDesc: '100% Non-Custodial Multi-Chain Stablecoin Gateway · Direct to Your Wallet',
    username: 'Admin Username',
    password: 'Password',
    totpCode: '2FA Code (6 digits)',
    totpPlaceholder: 'Enter 6-digit code from Authenticator',
    passSetupPlaceholder: 'Strong password (>= 10 chars)',
    passLoginPlaceholder: 'Enter admin password',
    setupBtn: 'Complete Setup & Sign In',
    loginBtn: 'Sign In',
    loginFailed: 'Sign in failed. Please check credentials.',
    secWorkspace: 'Workspace',
    secPayments: 'Payments',
    secOps: 'Ops & Security',
    navOverview: 'Overview',
    navOrders: 'Orders',
    navProjects: 'Projects',
    navWallets: 'Wallets',
    navChains: 'Chains & Tokens',
    navOrphans: 'Orphans',
    navWebhooks: 'Webhooks',
    navSettings: 'Settings',
    navSecurity: 'Security & 2FA',
    dark: 'Dark',
    light: 'Light',
    logout: 'Sign Out',
    refresh: 'Refresh',
    syncing: 'Syncing',
    exportCsv: 'Export CSV',
    ctaTestCheckout: 'Test Checkout',
    ctaNewProject: 'New Project',
    ctaAddWallet: 'Add Wallet',
    ctaTestOrder: 'Create Test Order',
    titleOverview: 'Overview',
    titleProjects: 'Projects & Secrets',
    titleWallets: 'Watch-Only Wallets',
    titleChains: 'Chains & Stablecoins Config',
    titleOrders: 'Payment Orders',
    titleOrphans: 'Orphan Transfers & Manual Bind',
    titleWebhooks: 'Webhook / EasyPay Deliveries',
    titleSettings: 'System Settings (FX Rates / Alerts)',
    titleSecurity: 'Admin Security (Password / 2FA)',
    kpiVolume: 'Confirmed Volume (Page)',
    kpiVolumeSub: '0% fee · 100% direct to wallet',
    kpiOrders: 'Total Orders',
    kpiOrdersSub: 'Multi-chain confirmations + Reorg guard',
    kpiWallets: 'Active Wallets',
    kpiWalletsSub: 'Across {n} merchant projects',
    kpiOrphans: 'Unmatched Orphans',
    kpiOrphansSub: 'Amount mismatches captured for 1-click bind',
    scannerTitle: 'Chain Scanners & RPC Health',
    scannerSub: 'Real-time latest block, scan cursor, and block lag',
    scannerCount: '{n} chains active',
    scannerEmpty: 'No chain RPC URLs configured yet (TRON / SOLANA / BSC / BASE, etc.).',
    recentOrders: 'Recent Orders',
    recentOrdersSub: 'Latest 8 payment orders',
    viewAll: 'View All →',
    searchPlaceholder: 'Search Order ID / Merchant Order ID / Address...',
    allStatus: 'All Statuses',
    searchBtn: 'Search',
    prevPage: 'Prev',
    nextPage: 'Next',
    cancel: 'Cancel',
    confirm: 'Confirm',
    close: 'Close',
    save: 'Save',
    edit: 'Edit',
    rotateSecrets: 'Rotate Secrets',
    markPaid: 'Mark Paid',
    cancelOrder: 'Cancel',
    openCheckout: 'Checkout',
    awaitSelect: 'Awaiting selection',
    enabled: 'Enabled',
    disabled: 'Off',
    active: 'Active',
    inactive: 'Disabled',
    delete: 'Delete',
    resend: 'Resend',
    bind: 'Bind',
    secChangePassTitle: 'Change Admin Password',
    secChangePassSub: 'Use a strong password (>= 10 chars). If locked out, run CLI `openpaygate reset-password`.',
    curPassword: 'Current Password',
    newPassword: 'New Password (>= 10 chars)',
    updatePassBtn: 'Update Password',
    secTotpTitle: 'Two-Factor Authentication (TOTP 2FA)',
    secTotpSub: 'Scan QR with Google Authenticator / 1Password / Authy to protect your admin console.',
    totpEnabledBadge: '2FA Enabled',
    totpDisabledBadge: 'Not Enabled',
    setupTotpBtn: 'Setup 2FA QR Code',
    verifyEnableTotp: 'Verify & Enable 2FA',
    disableTotpBtn: 'Disable 2FA',
    editProjTitle: 'Edit Project Settings',
    orderTTL: 'Order TTL (seconds, 60–86400)',
    gracePeriod: 'Grace Period (seconds, 0–86400)',
  },
};

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'paid':
    case 'overpaid':
    case 'delivered':
    case 'healthy':
      return 'badge badge-success';
    case 'detected':
    case 'confirming':
    case 'pending':
    case 'delivering':
      return 'badge badge-primary';
    case 'underpaid':
      return 'badge badge-warn';
    case 'expired':
    case 'cancelled':
    case 'failed':
    case 'degraded':
      return 'badge badge-danger';
    default:
      return 'badge badge-neutral';
  }
}

export default function AdminPage({
  theme,
  onToggleTheme,
  demoMode = false,
}: {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  demoMode?: boolean;
}) {
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem('opg_admin_lang');
    if (saved === 'en' || saved === 'zh') return saved;
    return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  });
  const t = I18N[lang];
  const toggleLang = () => {
    const next: Lang = lang === 'zh' ? 'en' : 'zh';
    setLang(next);
    localStorage.setItem('opg_admin_lang', next);
  };

  const [initialized, setInitialized] = useState<boolean | null>(null);
  const [csrf, setCsrf] = useState('');
  const [authed, setAuthed] = useState(false);
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [usingExampleKey, setUsingExampleKey] = useState(false);
  const [page, setPage] = useState<NavPage>(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    const valid: NavPage[] = ['overview', 'projects', 'wallets', 'chains', 'orders', 'orphans', 'webhooks', 'settings', 'security'];
    return tab && valid.includes(tab as NavPage) ? (tab as NavPage) : 'overview';
  });
  const [modal, setModal] = useState<ModalKind>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Auth form
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [totpRequired, setTotpRequired] = useState(false);
  const [authErr, setAuthErr] = useState('');

  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState('');

  const [scanners, setScanners] = useState<ScannerHealth[]>([]);
  const [chainCatalog, setChainCatalog] = useState<CatalogChain[]>([]);
  const [chainConfigs, setChainConfigs] = useState<ChainConfigItem[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [wallets, setWallets] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [ordersTotal, setOrdersTotal] = useState(0);
  const [orderQuery, setOrderQuery] = useState('');
  const [orderStatus, setOrderStatus] = useState('all');
  const [orderOffset, setOrderOffset] = useState(0);
  const orderLimit = 20;

  const [orphans, setOrphans] = useState<any[]>([]);
  const [webhooks, setWebhooks] = useState<any[]>([]);

  // Modal forms
  const [projName, setProjName] = useState('');
  const [webhookURL, setWebhookURL] = useState('');
  const [easyPayEnabled, setEasyPayEnabled] = useState(false);
  const [createdSecrets, setCreatedSecrets] = useState<any>(null);

  const [editProjID, setEditProjID] = useState('');
  const [editProjName, setEditProjName] = useState('');
  const [editProjWebhook, setEditProjWebhook] = useState('');
  const [editProjTTL, setEditProjTTL] = useState('1800');
  const [editProjGrace, setEditProjGrace] = useState('1800');

  const [walletProjID, setWalletProjID] = useState('');
  const [walletChain, setWalletChain] = useState('tron');
  const [walletAsset, setWalletAsset] = useState('USDT');
  const [walletAddr, setWalletAddr] = useState('');

  const [testProjID, setTestProjID] = useState('');
  const [testAmount, setTestAmount] = useState('19.90');
  const [testChain, setTestChain] = useState('');
  const [testAsset, setTestAsset] = useState('USDT');
  const [testCheckoutURL, setTestCheckoutURL] = useState('');

  // Chain / Token config modals
  const [editChain, setEditChain] = useState<ChainConfigItem | null>(null);
  const [editChainRPCs, setEditChainRPCs] = useState('');
  const [editChainAPIKey, setEditChainAPIKey] = useState('');
  const [editChainConfs, setEditChainConfs] = useState('15');
  const [editChainLookback, setEditChainLookback] = useState('20');
  const [editChainMaxRange, setEditChainMaxRange] = useState('200');
  const [editChainEnabled, setEditChainEnabled] = useState(true);
  const [rpcTestResult, setRpcTestResult] = useState<{ ok: boolean; latest_block?: number; latency_ms?: number; error?: string } | null>(null);
  const [rpcTesting, setRpcTesting] = useState(false);

  const [addTokenChain, setAddTokenChain] = useState<ChainConfigItem | null>(null);
  const [newTokSymbol, setNewTokSymbol] = useState('');
  const [newTokContract, setNewTokContract] = useState('');
  const [newTokDecimals, setNewTokDecimals] = useState('6');
  const [newTokAliases, setNewTokAliases] = useState('');
  const [newTokEnabled, setNewTokEnabled] = useState(true);
  const [probingToken, setProbingToken] = useState(false);

  const [newChainID, setNewChainID] = useState('');
  const [newChainName, setNewChainName] = useState('');
  const [newChainEVMID, setNewChainEVMID] = useState('');
  const [newChainStd, setNewChainStd] = useState('ERC-20');
  const [newChainRPCs, setNewChainRPCs] = useState('');
  const [newChainTxExp, setNewChainTxExp] = useState('');
  const [newChainTokExp, setNewChainTokExp] = useState('');
  const [newChainConfs, setNewChainConfs] = useState('20');
  const [newChainEnabled, setNewChainEnabled] = useState(true);

  const [bindOrderIDs, setBindOrderIDs] = useState<Record<string, string>>({});

  // System Settings state
  const [rateMarkupBps, setRateMarkupBps] = useState('0');
  const [rateOverridesText, setRateOverridesText] = useState('');
  const [tgEnabled, setTgEnabled] = useState(false);
  const [tgBotToken, setTgBotToken] = useState('');
  const [tgChatID, setTgChatID] = useState('');
  const [hasTgToken, setHasTgToken] = useState(false);
  const [previewFiat, setPreviewFiat] = useState('CNY');
  const [previewAmount, setPreviewAmount] = useState('100');
  const [ratePreview, setRatePreview] = useState<{
    fiat_currency: string;
    fiat_amount: string;
    fiat_per_usd: string;
    estimated_usd: string;
  } | null>(null);
  const [tgTesting, setTgTesting] = useState(false);

  // Security page state
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpauth_uri: string } | null>(null);
  const [totpVerifyCode, setTotpVerifyCode] = useState('');
  const [disableTotpPass, setDisableTotpPass] = useState('');

  const showToast = (kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast((cur) => (cur?.text === text ? null : cur)), 3600);
  };

  const copyVal = (key: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1500);
  };

  const fetchOrders = async (q = orderQuery, st = orderStatus, off = orderOffset) => {
    const params = new URLSearchParams({
      limit: String(orderLimit),
      offset: String(off),
    });
    if (st && st !== 'all') params.set('status', st);
    if (q.trim()) params.set('q', q.trim());
    const ordRes = await safeFetchJSON(`/admin/api/orders?${params.toString()}`);
    if (ordRes.ok) {
      setOrders(ordRes.data.items || []);
      setOrdersTotal(ordRes.data.total ?? (ordRes.data.items || []).length);
    }
  };

  const loadDashboard = async () => {
    setRefreshing(true);
    try {
      const st = await safeFetchJSON('/admin/api/status');
      if (st.ok) setInitialized(Boolean(st.data.initialized));

      const me = await safeFetchJSON('/admin/api/me');
      if (!me.ok) {
        setAuthed(false);
        return;
      }
      setCsrf(me.data.csrf_token || '');
      setTotpEnabled(Boolean(me.data.totp_enabled));
      setUsingExampleKey(Boolean(me.data.using_example_key));
      setAuthed(true);

      const [healthRes, catRes, chainsRes, settingsRes, projRes, walRes, orpRes, whRes] = await Promise.all([
        safeFetchJSON('/admin/api/health/scanners'),
        safeFetchJSON('/admin/api/catalog/chains'),
        safeFetchJSON('/admin/api/chains'),
        safeFetchJSON('/admin/api/settings'),
        safeFetchJSON('/admin/api/projects'),
        safeFetchJSON('/admin/api/wallets'),
        safeFetchJSON('/admin/api/transactions/unmatched'),
        safeFetchJSON('/admin/api/webhooks'),
      ]);
      if (healthRes.ok) setScanners(healthRes.data.items || []);
      if (catRes.ok) {
        const cats: CatalogChain[] = catRes.data.items || [];
        setChainCatalog(cats);
      }
      if (chainsRes.ok) {
        setChainConfigs(chainsRes.data.items || []);
      }
      if (settingsRes.ok) {
        setRateMarkupBps(String(settingsRes.data.rate_markup_bps ?? 0));
        const ov = settingsRes.data.rate_fixed_overrides || {};
        const lines = Object.entries(ov)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, v]) => `${k}=${v}`);
        setRateOverridesText(lines.join('\n'));
        setTgEnabled(Boolean(settingsRes.data.telegram_enabled));
        setTgChatID(settingsRes.data.telegram_chat_id || '');
        setHasTgToken(Boolean(settingsRes.data.has_telegram_token));
      }
      if (projRes.ok) {
        const items = projRes.data.items || [];
        setProjects(items);
        if (items.length > 0) {
          setWalletProjID((prev) => prev || items[0].ID);
          setTestProjID((prev) => prev || items[0].ID);
        }
      }
      if (walRes.ok) setWallets(walRes.data.items || []);
      if (orpRes.ok) setOrphans(orpRes.data.items || []);
      if (whRes.ok) setWebhooks(whRes.data.items || []);
      await fetchOrders();
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const selectedWalletChainMeta = useMemo(
    () => chainCatalog.find((c) => c.id === walletChain) || chainCatalog[0] || null,
    [chainCatalog, walletChain]
  );

  const selectedWalletTokenMeta = useMemo(
    () => selectedWalletChainMeta?.tokens.find((tk) => tk.symbol === walletAsset) || selectedWalletChainMeta?.tokens[0] || null,
    [selectedWalletChainMeta, walletAsset]
  );

  const selectedTestChainMeta = useMemo(
    () => chainCatalog.find((c) => c.id === testChain) || null,
    [chainCatalog, testChain]
  );

  const handleWalletChainChange = (nextChain: string) => {
    setWalletChain(nextChain);
    const meta = chainCatalog.find((c) => c.id === nextChain);
    if (meta && meta.tokens.length > 0 && !meta.tokens.some((tk) => tk.symbol === walletAsset)) {
      setWalletAsset(meta.tokens[0].symbol);
    }
  };

  const handleTestChainChange = (nextChain: string) => {
    setTestChain(nextChain);
    const meta = chainCatalog.find((c) => c.id === nextChain);
    if (meta && meta.tokens.length > 0 && !meta.tokens.some((tk) => tk.symbol === testAsset)) {
      setTestAsset(meta.tokens[0].symbol);
    }
  };

  const kpis = useMemo(() => {
    let paidCount = 0;
    let paidVolume = 0;
    for (const o of orders) {
      if (o.Status === 'paid' || o.Status === 'overpaid') {
        paidCount++;
        const n = parseFloat(o.PaidAmount || o.ExpectedAmount || '0');
        if (!Number.isNaN(n)) paidVolume += n;
      }
    }
    const enabledWallets = wallets.filter((w) => w.IsEnabled).length;
    return { paidCount, paidVolume, enabledWallets };
  }, [orders, wallets]);

  const doAuth = async (endpoint: '/admin/api/login' | '/admin/api/setup') => {
    setAuthErr('');
    const payload: any = { username, password };
    if (endpoint === '/admin/api/login' && totpCode.trim()) {
      payload.totp_code = totpCode.trim();
    }
    const res = await safeFetchJSON(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      if (res.data.totp_required) {
        setTotpRequired(true);
      }
      setAuthErr(res.data.error || t.loginFailed);
      return;
    }
    if (endpoint === '/admin/api/setup') {
      setInitialized(true);
      await doAuth('/admin/api/login');
      return;
    }
    setTotpCode('');
    setTotpRequired(false);
    await loadDashboard();
  };

  const doDemoLogin = async () => {
    setAuthErr('');
    const res = await safeFetchJSON('/api/demo/admin-login', { method: 'POST' });
    if (!res.ok) {
      setAuthErr(res.data.error || 'Demo login failed');
      return;
    }
    await loadDashboard();
  };

  const logout = async () => {
    await safeFetchJSON('/admin/api/logout', { method: 'POST', headers: { 'X-CSRF-Token': csrf } });
    setAuthed(false);
  };

  const createProject = async () => {
    const res = await safeFetchJSON('/admin/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ name: projName, webhook_url: webhookURL, easypay_enabled: easyPayEnabled }),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Failed to create project');
      return;
    }
    setCreatedSecrets(res.data);
    setProjName('');
    setWebhookURL('');
    setEasyPayEnabled(false);
    setModal('show_secrets');
    showToast('success', `${res.data.name} created`);
    await loadDashboard();
  };

  const openEditProject = (p: any) => {
    setEditProjID(p.ID);
    setEditProjName(p.Name || '');
    setEditProjWebhook(p.WebhookURL || '');
    setEditProjTTL(String(p.OrderTTLSeconds || 1800));
    setEditProjGrace(String(p.GracePeriodSeconds ?? 1800));
    setModal('edit_project');
  };

  const saveEditProject = async () => {
    const res = await safeFetchJSON(`/admin/api/projects/${editProjID}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({
        name: editProjName,
        webhook_url: editProjWebhook,
        order_ttl_seconds: parseInt(editProjTTL, 10),
        grace_period_seconds: parseInt(editProjGrace, 10),
      }),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Update failed');
      return;
    }
    setModal(null);
    showToast('success', lang === 'zh' ? '项目配置已保存' : 'Project updated');
    await loadDashboard();
  };

  const rotateProjectSecrets = async (p: any) => {
    const msg =
      lang === 'zh'
        ? `确定轮换项目 "${p.Name}" 的所有密钥吗？旧的 API Secret / Webhook Secret / EasyPay Secret 将立即失效！`
        : `Rotate all secrets for "${p.Name}"? Existing API/Webhook/EasyPay secrets will be invalidated immediately!`;
    if (!window.confirm(msg)) return;
    const res = await safeFetchJSON(`/admin/api/projects/${p.ID}/rotate-secrets`, {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrf },
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Rotate failed');
      return;
    }
    setCreatedSecrets(res.data);
    setModal('show_secrets');
    showToast('success', lang === 'zh' ? '密钥已轮换，请立即保存新密钥' : 'Secrets rotated');
    await loadDashboard();
  };

  const toggleProjectEasyPay = async (p: any) => {
    const res = await safeFetchJSON(`/admin/api/projects/${p.ID}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ easypay_enabled: !p.EasyPayEnabled }),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Update failed');
      return;
    }
    if (res.data.easypay_secret) {
      setCreatedSecrets({
        name: p.Name,
        api_key: p.APIKey,
        easypay_secret: res.data.easypay_secret,
      });
      setModal('show_secrets');
    }
    showToast('success', `${p.Name} EasyPay ${!p.EasyPayEnabled ? 'ON' : 'OFF'}`);
    await loadDashboard();
  };

  const addWallet = async () => {
    if (!walletProjID) {
      showToast('error', lang === 'zh' ? '请先选择所属项目' : 'Please select a project');
      return;
    }
    const res = await safeFetchJSON(`/admin/api/projects/${walletProjID}/wallets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ chain: walletChain, asset: walletAsset, address: walletAddr }),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Failed to add wallet');
      return;
    }
    setWalletAddr('');
    setModal(null);
    showToast('success', `${walletChain.toUpperCase()} / ${walletAsset} added`);
    await loadDashboard();
  };

  const toggleWallet = async (w: any) => {
    const res = await safeFetchJSON(`/admin/api/wallets/${w.ID}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ is_enabled: !w.IsEnabled }),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Failed');
      return;
    }
    showToast('success', lang === 'zh' ? `钱包已${!w.IsEnabled ? '启用' : '停用'}` : 'Wallet updated');
    await loadDashboard();
  };

  const deleteWallet = async (w: any) => {
    if (!window.confirm(`Delete ${w.Chain.toUpperCase()}/${w.Asset} ${w.Address}?`)) return;
    const res = await safeFetchJSON(`/admin/api/wallets/${w.ID}`, {
      method: 'DELETE',
      headers: { 'X-CSRF-Token': csrf },
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Delete failed');
      return;
    }
    showToast('success', lang === 'zh' ? '观察钱包已删除' : 'Wallet deleted');
    await loadDashboard();
  };

  const createTestOrder = async () => {
    if (!testProjID) {
      showToast('error', lang === 'zh' ? '请先选择项目' : 'Please select a project');
      return;
    }
    const res = await safeFetchJSON('/admin/api/orders/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({
        project_id: testProjID,
        fiat_currency: 'USD',
        fiat_amount: testAmount,
        chain: testChain,
        asset: testChain ? testAsset : '',
      }),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Failed to create test order');
      return;
    }
    setTestCheckoutURL(`/checkout/${res.data.checkout_token}`);
    showToast('success', `${res.data.order_id} created`);
    await loadDashboard();
  };

  const cancelOrder = async (o: any) => {
    if (!window.confirm(lang === 'zh' ? `确定取消订单 ${o.ID} 吗？` : `Cancel order ${o.ID}?`)) return;
    const res = await safeFetchJSON(`/admin/api/orders/${o.ID}/cancel`, {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrf },
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Cancel failed');
      return;
    }
    showToast('success', `${o.ID} cancelled`);
    await fetchOrders();
  };

  const markOrderPaid = async (o: any) => {
    const msg =
      lang === 'zh'
        ? `确定人工将订单 ${o.ID} 标记为已支付并发送 Webhook 回调吗？`
        : `Manually mark order ${o.ID} as PAID and dispatch webhook?`;
    if (!window.confirm(msg)) return;
    const res = await safeFetchJSON(`/admin/api/orders/${o.ID}/mark-paid`, {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrf },
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Action failed');
      return;
    }
    showToast('success', `${o.ID} marked paid`);
    await fetchOrders();
  };

  const bindOrphan = async (txID: string) => {
    const orderID = bindOrderIDs[txID];
    if (!orderID) {
      showToast('error', lang === 'zh' ? '请输入要关联的 Order ID' : 'Order ID is required');
      return;
    }
    const res = await safeFetchJSON(`/admin/api/transactions/${txID}/bind`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ order_id: orderID }),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Bind failed');
      return;
    }
    showToast('success', `Bound to ${orderID}`);
    await loadDashboard();
  };

  const resendWebhook = async (whID: string) => {
    const res = await safeFetchJSON(`/admin/api/webhooks/${whID}/resend`, {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrf },
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Resend failed');
      return;
    }
    showToast('success', `Webhook ${whID} requeued`);
    await loadDashboard();
  };

  const changePassword = async () => {
    const res = await safeFetchJSON('/admin/api/security/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ current_password: curPass, new_password: newPass }),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Failed to update password');
      return;
    }
    setCurPass('');
    setNewPass('');
    showToast('success', lang === 'zh' ? '管理员密码已更新' : 'Password updated');
  };

  const startTOTPSetup = async () => {
    const res = await safeFetchJSON('/admin/api/security/totp/setup', {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrf },
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Failed to setup TOTP');
      return;
    }
    setTotpSetup(res.data);
  };

  const enableTOTP = async () => {
    const res = await safeFetchJSON('/admin/api/security/totp/enable', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ code: totpVerifyCode }),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Invalid 2FA code');
      return;
    }
    setTotpEnabled(true);
    setTotpSetup(null);
    setTotpVerifyCode('');
    showToast('success', lang === 'zh' ? '2FA 双重验证已启用' : '2FA enabled');
  };

  const disableTOTP = async () => {
    const res = await safeFetchJSON('/admin/api/security/totp/disable', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ password: disableTotpPass }),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Failed to disable 2FA');
      return;
    }
    setTotpEnabled(false);
    setDisableTotpPass('');
    showToast('success', lang === 'zh' ? '2FA 已关闭' : '2FA disabled');
  };

  const openEditChain = (c: ChainConfigItem) => {
    setEditChain(c);
    setEditChainRPCs((c.rpc_urls || []).join('\n'));
    setEditChainAPIKey('');
    setEditChainConfs(String(c.required_confirmations || 15));
    setEditChainLookback(String(c.reorg_lookback_blocks || 20));
    setEditChainMaxRange(String(c.max_scan_block_range || 200));
    setEditChainEnabled(c.is_enabled);
    setRpcTestResult(null);
    setModal('edit_chain');
  };

  const parseRPCList = (raw: string): string[] =>
    raw
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

  const saveEditChain = async () => {
    if (!editChain) return;
    const payload: any = {
      is_enabled: editChainEnabled,
      rpc_urls: parseRPCList(editChainRPCs),
      rpc_urls_set: true,
      required_confirmations: parseInt(editChainConfs, 10),
      reorg_lookback_blocks: parseInt(editChainLookback, 10),
      max_scan_block_range: parseInt(editChainMaxRange, 10),
    };
    if (editChainAPIKey.trim() !== '') {
      payload.api_key = editChainAPIKey.trim();
    }
    const res = await safeFetchJSON(`/admin/api/chains/${editChain.chain_id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Failed to update chain');
      return;
    }
    setModal(null);
    showToast('success', lang === 'zh' ? `${editChain.name} 配置已热更新` : `${editChain.name} updated & reloaded`);
    await loadDashboard();
  };

  const toggleChainEnabled = async (c: ChainConfigItem) => {
    const next = !c.is_enabled;
    if (next && (!c.rpc_urls || c.rpc_urls.length === 0)) {
      openEditChain({ ...c, is_enabled: true });
      showToast('error', lang === 'zh' ? '请先配置至少一个 RPC 节点后再启用' : 'Configure at least one RPC URL first');
      return;
    }
    const res = await safeFetchJSON(`/admin/api/chains/${c.chain_id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ is_enabled: next }),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Update failed');
      return;
    }
    showToast(
      'success',
      lang === 'zh' ? `${c.name} 已${next ? '启用并启动扫块' : '停用'}` : `${c.name} ${next ? 'enabled' : 'disabled'}`
    );
    await loadDashboard();
  };

  const runTestChainRPC = async (chainID: string, customRPCs?: string[], customAPIKey?: string) => {
    setRpcTesting(true);
    setRpcTestResult(null);
    try {
      const body: any = {};
      if (customRPCs && customRPCs.length > 0) body.rpc_urls = customRPCs;
      if (customAPIKey && customAPIKey.trim() !== '') body.api_key = customAPIKey.trim();
      const res = await safeFetchJSON(`/admin/api/chains/${chainID}/test-rpc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const errText = res.data.error || 'RPC test failed';
        setRpcTestResult({ ok: false, error: errText });
        showToast('error', errText);
        return;
      }
      setRpcTestResult(res.data);
      if (res.data.ok) {
        showToast(
          'success',
          lang === 'zh'
            ? `RPC 连通正常 · 区块 #${res.data.latest_block} (${res.data.latency_ms}ms)`
            : `RPC OK · Block #${res.data.latest_block} (${res.data.latency_ms}ms)`
        );
      } else {
        showToast('error', res.data.error || 'RPC unreachable');
      }
    } finally {
      setRpcTesting(false);
    }
  };

  const openAddToken = (c: ChainConfigItem) => {
    setAddTokenChain(c);
    setNewTokSymbol('');
    setNewTokContract('');
    setNewTokDecimals(c.chain_id === 'bsc' ? '18' : '6');
    setNewTokAliases('');
    setNewTokEnabled(true);
    setModal('add_token');
  };

  const probeNewToken = async () => {
    if (!addTokenChain || !newTokContract.trim()) {
      showToast('error', lang === 'zh' ? '请先输入合约地址' : 'Enter contract address first');
      return;
    }
    setProbingToken(true);
    try {
      const res = await safeFetchJSON(`/admin/api/chains/${addTokenChain.chain_id}/probe-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify({ contract_address: newTokContract.trim() }),
      });
      if (!res.ok) {
        showToast('error', res.data.error || 'Probe failed');
        return;
      }
      if (res.data.symbol) setNewTokSymbol(res.data.symbol);
      if (res.data.decimals) setNewTokDecimals(String(res.data.decimals));
      showToast(
        'success',
        lang === 'zh'
          ? `读取成功：${res.data.symbol} (${res.data.decimals} decimals)`
          : `Detected ${res.data.symbol} (${res.data.decimals} decimals)`
      );
    } finally {
      setProbingToken(false);
    }
  };

  const createCustomChain = async () => {
    const res = await safeFetchJSON('/admin/api/chains', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({
        chain_id: newChainID.trim().toLowerCase(),
        name: newChainName.trim(),
        evm_chain_id: parseInt(newChainEVMID, 10),
        token_standard: newChainStd.trim() || 'ERC-20',
        rpc_urls: parseRPCList(newChainRPCs),
        explorer_tx_base_url: newChainTxExp.trim(),
        explorer_token_base_url: newChainTokExp.trim(),
        required_confirmations: parseInt(newChainConfs, 10) || 20,
        is_enabled: newChainEnabled,
      }),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Failed to add chain');
      return;
    }
    setNewChainID('');
    setNewChainName('');
    setNewChainEVMID('');
    setNewChainRPCs('');
    setNewChainTxExp('');
    setNewChainTokExp('');
    setModal(null);
    showToast('success', lang === 'zh' ? `公链 ${res.data.name} 已添加` : `Chain ${res.data.name} added`);
    await loadDashboard();
  };

  const createToken = async () => {
    if (!addTokenChain) return;
    const aliases = newTokAliases
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await safeFetchJSON(`/admin/api/chains/${addTokenChain.chain_id}/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({
        symbol: newTokSymbol,
        contract_address: newTokContract,
        decimals: parseInt(newTokDecimals, 10),
        aliases,
        is_enabled: newTokEnabled,
      }),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Failed to add token');
      return;
    }
    setModal(null);
    showToast('success', lang === 'zh' ? `${newTokSymbol.toUpperCase()} 已添加并热生效` : `Token ${newTokSymbol.toUpperCase()} added`);
    await loadDashboard();
  };

  const toggleTokenEnabled = async (tk: ChainConfigToken) => {
    const res = await safeFetchJSON(`/admin/api/tokens/${tk.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ is_enabled: !tk.is_enabled }),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Update failed');
      return;
    }
    showToast(
      'success',
      lang === 'zh' ? `${tk.symbol} 已${!tk.is_enabled ? '启用' : '停用'}` : `${tk.symbol} ${!tk.is_enabled ? 'enabled' : 'disabled'}`
    );
    await loadDashboard();
  };

  const deleteToken = async (tk: ChainConfigToken) => {
    if (!window.confirm(lang === 'zh' ? `确定删除 ${tk.chain_id.toUpperCase()} 上的 ${tk.symbol} 吗？` : `Delete ${tk.symbol} on ${tk.chain_id}?`)) {
      return;
    }
    const res = await safeFetchJSON(`/admin/api/tokens/${tk.id}`, {
      method: 'DELETE',
      headers: { 'X-CSRF-Token': csrf },
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Delete failed');
      return;
    }
    showToast('success', lang === 'zh' ? `${tk.symbol} 已删除` : `${tk.symbol} deleted`);
    await loadDashboard();
  };

  const parseOverridesText = (raw: string): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const line of raw.split(/[\n,]+/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const idx = trimmed.indexOf('=');
      if (idx <= 0) continue;
      const code = trimmed.slice(0, idx).trim().toUpperCase();
      const val = trimmed.slice(idx + 1).trim();
      if (code && val) out[code] = val;
    }
    return out;
  };

  const saveRateSettings = async () => {
    const bps = parseInt(rateMarkupBps, 10);
    if (Number.isNaN(bps) || bps < -5000 || bps > 5000) {
      showToast('error', lang === 'zh' ? '加点必须在 -5000 到 5000 bps 之间' : 'Markup must be between -5000 and 5000 bps');
      return;
    }
    const res = await safeFetchJSON('/admin/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({
        rate_markup_bps: bps,
        rate_fixed_overrides: parseOverridesText(rateOverridesText),
        overrides_set: true,
      }),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Failed to save rate settings');
      return;
    }
    showToast('success', lang === 'zh' ? '汇率配置已保存并热生效' : 'FX rate settings saved & reloaded');
    await loadDashboard();
  };

  const runRatePreview = async () => {
    const res = await safeFetchJSON('/admin/api/settings/rate-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({ fiat_currency: previewFiat, fiat_amount: previewAmount }),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Rate preview failed');
      return;
    }
    setRatePreview(res.data);
  };

  const saveTelegramSettings = async () => {
    const payload: any = {
      telegram_enabled: tgEnabled,
      telegram_chat_id: tgChatID,
    };
    if (tgBotToken.trim() !== '') {
      payload.telegram_bot_token = tgBotToken.trim();
    }
    const res = await safeFetchJSON('/admin/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      showToast('error', res.data.error || 'Failed to save Telegram settings');
      return;
    }
    setTgBotToken('');
    showToast('success', lang === 'zh' ? 'Telegram 告警配置已保存并热生效' : 'Telegram settings saved & reloaded');
    await loadDashboard();
  };

  const sendTestTelegram = async () => {
    setTgTesting(true);
    try {
      const payload: any = {};
      if (tgBotToken.trim() !== '') payload.telegram_bot_token = tgBotToken.trim();
      if (tgChatID.trim() !== '') payload.telegram_chat_id = tgChatID.trim();
      const res = await safeFetchJSON('/admin/api/settings/test-telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify(payload),
      });
      if (!res.ok || !res.data.ok) {
        showToast('error', res.data.error || 'Telegram test failed');
        return;
      }
      showToast('success', lang === 'zh' ? '测试告警已发送到 Telegram！' : 'Test alert sent to Telegram!');
    } finally {
      setTgTesting(false);
    }
  };

  // =========================================================================
  // Login / First-time Setup View
  // =========================================================================
  if (!authed) {
    const needSetup = initialized === false;
    return (
      <div className="auth-page">
        <div className="auth-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 22 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--primary)' }}>
              <IconLogo size={26} />
              <span style={{ fontSize: 17, fontWeight: 700, color: 'var(--text)', letterSpacing: '-0.02em' }}>
                OpenPayGate
              </span>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn btn-ghost btn-sm" onClick={toggleLang}>
                {lang === 'zh' ? 'EN' : '中文'}
              </button>
              <button className="btn btn-ghost btn-sm" onClick={onToggleTheme} aria-label="Toggle theme">
                {theme === 'light' ? <IconMoon size={15} /> : <IconSun size={15} />}
              </button>
            </div>
          </div>

          <h2 style={{ margin: '0 0 6px', fontSize: 19, fontWeight: 700 }}>
            {needSetup ? t.setupTitle : t.loginTitle}
          </h2>
          <p style={{ margin: '0 0 22px', fontSize: 13, color: 'var(--muted)', lineHeight: 1.5 }}>
            {needSetup ? t.setupDesc : t.loginDesc}
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="field">
              <label>{t.username}</label>
              <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="admin" />
            </div>
            <div className="field">
              <label>{t.password}</label>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && doAuth(needSetup ? '/admin/api/setup' : '/admin/api/login')}
                placeholder={needSetup ? t.passSetupPlaceholder : t.passLoginPlaceholder}
              />
            </div>

            {!needSetup && totpRequired && (
              <div className="field">
                <label>{t.totpCode}</label>
                <input
                  className="input mono"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && doAuth('/admin/api/login')}
                  placeholder={t.totpPlaceholder}
                  autoFocus
                />
              </div>
            )}

            {authErr && (
              <div className="callout callout-danger">
                <IconAlert size={15} />
                <span>{authErr}</span>
              </div>
            )}

            <button
              className="btn btn-primary btn-lg"
              style={{ width: '100%', marginTop: 4 }}
              onClick={() => doAuth(needSetup ? '/admin/api/setup' : '/admin/api/login')}
            >
              {needSetup ? t.setupBtn : t.loginBtn}
            </button>

            {demoMode && (
              <button
                className="btn btn-ghost btn-lg"
                style={{ width: '100%', borderColor: 'var(--primary)', color: 'var(--primary)' }}
                onClick={doDemoLogin}
              >
                {lang === 'zh' ? '🛡️ 一键免密进入只读演示后台' : '🛡️ One-Click Read-Only Demo Login'}
              </button>
            )}
          </div>

          <div style={{ marginTop: 22, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 12, color: 'var(--muted)' }}>
            <IconShield size={13} />
            <span>Zero Private Keys · Non-Custodial</span>
          </div>
        </div>
      </div>
    );
  }

  const pageMeta: Record<NavPage, { title: string; cta?: { label: string; onClick: () => void } }> = {
    overview: { title: t.titleOverview, cta: { label: t.ctaTestCheckout, onClick: () => { setTestCheckoutURL(''); setModal('create_test_order'); } } },
    projects: { title: t.titleProjects, cta: { label: t.ctaNewProject, onClick: () => setModal('create_project') } },
    wallets: { title: t.titleWallets, cta: { label: t.ctaAddWallet, onClick: () => setModal('add_wallet') } },
    chains: { title: t.titleChains, cta: { label: lang === 'zh' ? '新增 EVM 公链' : 'Add EVM Chain', onClick: () => setModal('add_chain') } },
    orders: { title: t.titleOrders, cta: { label: t.ctaTestOrder, onClick: () => { setTestCheckoutURL(''); setModal('create_test_order'); } } },
    orphans: { title: t.titleOrphans },
    webhooks: { title: t.titleWebhooks },
    settings: { title: t.titleSettings },
    security: { title: t.titleSecurity },
  };

  const projectNameById = (id: string) => projects.find((p) => p.ID === id)?.Name || id;

  return (
    <div className="admin-shell">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="sidebar-brand">
          <IconLogo size={24} />
          <span className="sidebar-brand-title">OpenPayGate</span>
          <span className="sidebar-brand-tag">0% Fee</span>
        </div>

        <nav className="sidebar-nav">
          <div className="nav-section-label">{t.secWorkspace}</div>
          <button className={`nav-item ${page === 'overview' ? 'active' : ''}`} onClick={() => setPage('overview')}>
            <span className="nav-item-left"><IconOverview /> {t.navOverview}</span>
          </button>

          <div className="nav-section-label">{t.secPayments}</div>
          <button className={`nav-item ${page === 'orders' ? 'active' : ''}`} onClick={() => setPage('orders')}>
            <span className="nav-item-left"><IconReceipt /> {t.navOrders}</span>
            <span className="nav-count">{ordersTotal}</span>
          </button>
          <button className={`nav-item ${page === 'projects' ? 'active' : ''}`} onClick={() => setPage('projects')}>
            <span className="nav-item-left"><IconFolder /> {t.navProjects}</span>
            <span className="nav-count">{projects.length}</span>
          </button>
          <button className={`nav-item ${page === 'wallets' ? 'active' : ''}`} onClick={() => setPage('wallets')}>
            <span className="nav-item-left"><IconWallet /> {t.navWallets}</span>
            <span className="nav-count">{wallets.length}</span>
          </button>
          <button className={`nav-item ${page === 'chains' ? 'active' : ''}`} onClick={() => setPage('chains')}>
            <span className="nav-item-left"><IconShield /> {t.navChains}</span>
            <span className="nav-count">
              {chainConfigs.filter((c) => c.scanner_active).length}/{chainConfigs.length}
            </span>
          </button>

          <div className="nav-section-label">{t.secOps}</div>
          <button className={`nav-item ${page === 'orphans' ? 'active' : ''}`} onClick={() => setPage('orphans')}>
            <span className="nav-item-left"><IconAlert /> {t.navOrphans}</span>
            {orphans.length > 0 && <span className="nav-count" style={{ background: 'var(--warn)', color: '#fff' }}>{orphans.length}</span>}
          </button>
          <button className={`nav-item ${page === 'webhooks' ? 'active' : ''}`} onClick={() => setPage('webhooks')}>
            <span className="nav-item-left"><IconWebhook /> {t.navWebhooks}</span>
            <span className="nav-count">{webhooks.length}</span>
          </button>
          <button className={`nav-item ${page === 'settings' ? 'active' : ''}`} onClick={() => setPage('settings')}>
            <span className="nav-item-left"><IconRefresh /> {t.navSettings}</span>
          </button>
          <button className={`nav-item ${page === 'security' ? 'active' : ''}`} onClick={() => setPage('security')}>
            <span className="nav-item-left"><IconShield /> {t.navSecurity}</span>
            {totpEnabled && <span className="nav-count" style={{ background: 'var(--success)', color: '#fff' }}>2FA</span>}
          </button>
        </nav>

        <div className="sidebar-footer">
          <button className="btn btn-ghost btn-sm" onClick={toggleLang}>
            {lang === 'zh' ? 'EN' : '中文'}
          </button>
          <button className="btn btn-ghost btn-sm" onClick={onToggleTheme}>
            {theme === 'light' ? <IconMoon size={14} /> : <IconSun size={14} />}
          </button>
          <button className="btn btn-ghost btn-sm" onClick={logout}>
            <IconLogOut size={14} /> {t.logout}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="main-area">
        <header className="topbar">
          <h1 className="topbar-title">{pageMeta[page].title}</h1>
          <div className="topbar-actions">
            {page === 'orders' && (
              <a href="/admin/api/orders/export.csv" className="btn btn-secondary" style={{ textDecoration: 'none' }}>
                <IconDownload size={14} /> {t.exportCsv}
              </a>
            )}
            <button className="btn btn-secondary" onClick={loadDashboard} disabled={refreshing}>
              <IconRefresh size={14} /> {refreshing ? t.syncing : t.refresh}
            </button>
            {pageMeta[page].cta && (
              <button className="btn btn-primary" onClick={pageMeta[page].cta.onClick}>
                <IconPlus size={14} /> {pageMeta[page].cta.label}
              </button>
            )}
          </div>
        </header>

        <main className="page-content">
          {usingExampleKey && (
            <div className="callout callout-danger" style={{ marginBottom: 16 }}>
              <IconAlert size={16} />
              <span>
                {lang === 'zh'
                  ? '安全高危警告：当前服务正在使用默认示例 APP_MASTER_KEY！上线生产前请务必使用 `openssl rand -hex 32` 生成独立随机密钥。'
                  : 'CRITICAL SECURITY WARNING: Server is running with the default example APP_MASTER_KEY! Generate a unique key via `openssl rand -hex 32` before production use.'}
              </span>
            </div>
          )}
          {/* OVERVIEW PAGE */}
          {page === 'overview' && (
            <>
              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-label">{t.kpiVolume}</div>
                  <div className="kpi-value mono">${kpis.paidVolume.toFixed(2)}</div>
                  <div className="kpi-sub">{t.kpiVolumeSub}</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">{t.kpiOrders}</div>
                  <div className="kpi-value mono">{ordersTotal}</div>
                  <div className="kpi-sub">{t.kpiOrdersSub}</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">{t.kpiWallets}</div>
                  <div className="kpi-value mono">{kpis.enabledWallets} <span style={{ fontSize: 15, color: 'var(--muted)', fontWeight: 500 }}>/ {wallets.length}</span></div>
                  <div className="kpi-sub">{t.kpiWalletsSub.replace('{n}', String(projects.length))}</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">{t.kpiOrphans}</div>
                  <div className="kpi-value mono" style={{ color: orphans.length > 0 ? 'var(--warn)' : undefined }}>
                    {orphans.length}
                  </div>
                  <div className="kpi-sub">{t.kpiOrphansSub}</div>
                </div>
              </div>

              {/* Scanner Health */}
              <div className="panel">
                <div className="panel-header">
                  <div>
                    <h3 className="panel-title">{t.scannerTitle}</h3>
                    <div className="panel-subtitle">{t.scannerSub}</div>
                  </div>
                  <span className="badge badge-neutral">{t.scannerCount.replace('{n}', String(scanners.length))}</span>
                </div>
                {scanners.length > 0 ? (
                  <div className="scanner-grid">
                    {scanners.map((s) => (
                      <div className="scanner-item" key={s.chain}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 13.5 }}>
                            <ChainDot chain={s.chain} />
                            <span>{s.chain.toUpperCase()}</span>
                          </div>
                          <span className={statusBadgeClass(s.status)}>{s.status}</span>
                        </div>
                        <div className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          Cursor: {s.scanned_block} / Latest: {s.latest_block}
                        </div>
                        <div className="mono" style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3 }}>
                          Lag: {s.lag_blocks} blocks
                        </div>
                        {s.last_error && (
                          <div style={{ fontSize: 11.5, color: 'var(--danger)', marginTop: 6, wordBreak: 'break-word' }}>
                            {s.last_error}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="empty-state">{t.scannerEmpty}</div>
                )}
              </div>

              {/* Recent Orders */}
              <div className="panel">
                <div className="panel-header">
                  <div>
                    <h3 className="panel-title">{t.recentOrders}</h3>
                    <div className="panel-subtitle">{t.recentOrdersSub}</div>
                  </div>
                  <button className="btn btn-ghost btn-sm" onClick={() => setPage('orders')}>{t.viewAll}</button>
                </div>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr><th>Order ID</th><th>Merchant Order</th><th>Chain / Asset</th><th>Expected</th><th>Status</th><th>Checkout</th></tr>
                    </thead>
                    <tbody>
                      {orders.slice(0, 8).map((o) => (
                        <tr key={o.ID}>
                          <td className="mono" style={{ fontSize: 12 }}>{o.ID}</td>
                          <td style={{ fontWeight: 500 }}>{o.MerchantOrderID}</td>
                          <td>
                            {o.Chain ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                <ChainDot chain={o.Chain} /> {o.Chain.toUpperCase()} / {o.Asset}
                              </span>
                            ) : <span style={{ color: 'var(--muted)' }}>{t.awaitSelect}</span>}
                          </td>
                          <td className="mono" style={{ fontWeight: 600 }}>{o.ExpectedAmount || '-'}</td>
                          <td><span className={statusBadgeClass(o.Status)}>{o.Status}</span></td>
                          <td>
                            <a href={`/checkout/${o.CheckoutToken}`} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12.5 }}>
                              {t.openCheckout} <IconExternal size={12} />
                            </a>
                          </td>
                        </tr>
                      ))}
                      {orders.length === 0 && (
                        <tr><td colSpan={6}><div className="empty-state">-</div></td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* PROJECTS PAGE */}
          {page === 'projects' && (
            <div className="panel">
              <div className="panel-header">
                <div>
                  <h3 className="panel-title">{t.titleProjects}</h3>
                  <div className="panel-subtitle">API Key · HMAC Webhook · EasyPay · Order TTL / Grace Period</div>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Name</th><th>API Key (PID)</th><th>Webhook URL</th><th>TTL / Grace</th><th>EasyPay</th><th>Actions</th></tr>
                  </thead>
                  <tbody>
                    {projects.map((p) => (
                      <tr key={p.ID}>
                        <td style={{ fontWeight: 600 }}>{p.Name}</td>
                        <td>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <span className="mono" style={{ fontSize: 12 }}>{p.APIKey}</span>
                            <button className="btn btn-ghost btn-sm" style={{ padding: '0 6px' }} onClick={() => copyVal(p.ID, p.APIKey)}>
                              {copiedKey === p.ID ? <IconCheck size={13} /> : <IconCopy size={13} />}
                            </button>
                          </div>
                        </td>
                        <td className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {p.WebhookURL || '-'}
                        </td>
                        <td className="mono" style={{ fontSize: 12 }}>
                          {p.OrderTTLSeconds || 1800}s / {p.GracePeriodSeconds ?? 1800}s
                        </td>
                        <td>
                          <span className={p.EasyPayEnabled ? 'badge badge-success' : 'badge badge-neutral'}>
                            {p.EasyPayEnabled ? t.enabled : t.disabled}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button className="btn btn-secondary btn-sm" onClick={() => openEditProject(p)}>{t.edit}</button>
                            <button className="btn btn-secondary btn-sm" onClick={() => toggleProjectEasyPay(p)}>
                              EasyPay {p.EasyPayEnabled ? 'OFF' : 'ON'}
                            </button>
                            <button className="btn btn-danger btn-sm" onClick={() => rotateProjectSecrets(p)}>
                              {t.rotateSecrets}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {projects.length === 0 && (
                      <tr><td colSpan={6}><div className="empty-state">-</div></td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* WALLETS PAGE */}
          {page === 'wallets' && (
            <div className="panel">
              <div className="panel-header">
                <div>
                  <h3 className="panel-title">{t.titleWallets}</h3>
                  <div className="panel-subtitle">Watch-only public addresses · Zero private keys stored</div>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Project</th><th>Chain / Asset</th><th>Public Address</th><th>Mode</th><th>Status</th><th>Actions</th></tr>
                  </thead>
                  <tbody>
                    {wallets.map((w) => {
                      const cm = chainCatalog.find((c) => c.id === w.Chain);
                      const tm = cm?.tokens.find((tk) => tk.symbol === w.Asset);
                      return (
                        <tr key={w.ID}>
                          <td style={{ fontWeight: 500 }}>{projectNameById(w.ProjectID)}</td>
                          <td>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 500 }}>
                                <ChainDot chain={w.Chain} /> {cm ? `${cm.name} (${cm.token_standard})` : w.Chain.toUpperCase()} / {w.Asset}
                              </span>
                              {tm && (
                                <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                                  {tm.contract_address.slice(0, 8)}...{tm.contract_address.slice(-6)}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="mono" style={{ fontSize: 12 }}>{w.Address}</td>
                          <td><span className="badge badge-neutral">{w.Mode}</span></td>
                          <td>
                            <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>
                              <span className={w.IsEnabled ? 'badge badge-success' : 'badge badge-danger'}>
                                {w.IsEnabled ? t.active : t.inactive}
                              </span>
                              {cm && !cm.scanner_active && (
                                <span className="badge badge-warn" title={lang === 'zh' ? '该链未配置 RPC 扫块器，不会在收银台显示' : 'RPC scanner not configured; hidden from checkout'}>
                                  {lang === 'zh' ? '未启扫块' : 'RPC Off'}
                                </span>
                              )}
                            </div>
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button className="btn btn-secondary btn-sm" onClick={() => toggleWallet(w)}>
                                {w.IsEnabled ? t.inactive : t.active}
                              </button>
                              <button className="btn btn-danger btn-sm" onClick={() => deleteWallet(w)}>{t.delete}</button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {wallets.length === 0 && (
                      <tr><td colSpan={6}><div className="empty-state">-</div></td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* CHAINS & TOKENS CONFIG PAGE */}
          {page === 'chains' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="callout callout-warn">
                <IconAlert size={15} />
                <span>
                  {lang === 'zh'
                    ? '在此修改公链启停、RPC 节点、确认数或稳定币合约后会立即热重载扫块器与收银台，无需重启服务。'
                    : 'Changes to chain status, RPC URLs, confirmations, or stablecoin contracts hot-reload scanners and checkout immediately without restarting.'}
                </span>
              </div>
              {chainConfigs.map((c) => (
                <div className="panel" key={c.chain_id}>
                  <div className="panel-header" style={{ flexWrap: 'wrap', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <ChainDot chain={c.chain_id} />
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <h3 className="panel-title" style={{ margin: 0 }}>{c.name}</h3>
                          <span className="badge badge-neutral mono">{c.token_standard}</span>
                          {c.evm_chain_id ? <span className="badge badge-neutral mono">ChainID {c.evm_chain_id}</span> : null}
                          <span className={c.scanner_active ? 'badge badge-success' : 'badge badge-neutral'}>
                            {c.scanner_active
                              ? (lang === 'zh' ? '扫块运行中' : 'Scanner Live')
                              : (lang === 'zh' ? '已停用' : 'Disabled')}
                          </span>
                        </div>
                        <div className="panel-subtitle mono" style={{ marginTop: 4 }}>
                          RPC: {c.rpc_urls.length > 0 ? c.rpc_urls[0] : (lang === 'zh' ? '未配置' : 'Not configured')}
                          {c.rpc_urls.length > 1 ? ` (+${c.rpc_urls.length - 1})` : ''}
                          {' · '}
                          {lang === 'zh' ? `确认数 ${c.required_confirmations}` : `${c.required_confirmations} confs`}
                          {c.family === 'tron' && c.has_api_key ? ' · API Key ✓' : ''}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        disabled={rpcTesting || c.rpc_urls.length === 0}
                        onClick={() => runTestChainRPC(c.chain_id)}
                      >
                        {lang === 'zh' ? '测试 RPC' : 'Test RPC'}
                      </button>
                      <button className="btn btn-secondary btn-sm" onClick={() => openEditChain(c)}>
                        {lang === 'zh' ? '配置 RPC / 参数' : 'Configure'}
                      </button>
                      <button className="btn btn-secondary btn-sm" onClick={() => openAddToken(c)}>
                        <IconPlus size={13} /> {lang === 'zh' ? '添加稳定币' : 'Add Token'}
                      </button>
                      <button
                        className={`btn btn-sm ${c.is_enabled ? 'btn-danger' : 'btn-primary'}`}
                        onClick={() => toggleChainEnabled(c)}
                      >
                        {c.is_enabled ? t.inactive : t.active}
                      </button>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>{lang === 'zh' ? '币种' : 'Symbol'}</th>
                          <th>{lang === 'zh' ? '合约地址（支付页展示给用户核验）' : 'Contract Address'}</th>
                          <th>Decimals</th>
                          <th>{lang === 'zh' ? '状态' : 'Status'}</th>
                          <th>{lang === 'zh' ? '操作' : 'Actions'}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {c.tokens.map((tk) => (
                          <tr key={tk.id}>
                            <td style={{ fontWeight: 600 }}>
                              {tk.symbol}
                              {tk.aliases && tk.aliases.length > 0 && (
                                <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 400, marginLeft: 6 }}>
                                  ({tk.aliases.join(', ')})
                                </span>
                              )}
                            </td>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span className="mono" style={{ fontSize: 12 }}>{tk.contract_address}</span>
                                <button
                                  className="btn btn-ghost btn-sm"
                                  style={{ padding: '0 5px' }}
                                  onClick={() => copyVal(tk.id, tk.contract_address)}
                                >
                                  {copiedKey === tk.id ? <IconCheck size={12} /> : <IconCopy size={12} />}
                                </button>
                                {tk.explorer_token_url && (
                                  <a
                                    href={tk.explorer_token_url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="btn btn-ghost btn-sm"
                                    style={{ padding: '0 5px', textDecoration: 'none' }}
                                  >
                                    <IconExternal size={12} />
                                  </a>
                                )}
                              </div>
                            </td>
                            <td className="mono">{tk.decimals}</td>
                            <td>
                              <span className={tk.is_enabled ? 'badge badge-success' : 'badge badge-neutral'}>
                                {tk.is_enabled ? t.active : t.inactive}
                              </span>
                            </td>
                            <td>
                              <div style={{ display: 'flex', gap: 6 }}>
                                <button className="btn btn-secondary btn-sm" onClick={() => toggleTokenEnabled(tk)}>
                                  {tk.is_enabled ? t.inactive : t.active}
                                </button>
                                <button className="btn btn-danger btn-sm" onClick={() => deleteToken(tk)}>
                                  {t.delete}
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                        {c.tokens.length === 0 && (
                          <tr>
                            <td colSpan={5}><div className="empty-state">-</div></td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ORDERS PAGE */}
          {page === 'orders' && (
            <div className="panel">
              <div className="panel-header" style={{ flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <h3 className="panel-title">{t.titleOrders} ({ordersTotal})</h3>
                  <div className="panel-subtitle">Search, filter, paginate, and manually reconcile orders</div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    className="input"
                    style={{ width: '100%', maxWidth: 250, flex: '1 1 180px', height: 34 }}
                    value={orderQuery}
                    onChange={(e) => setOrderQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        setOrderOffset(0);
                        fetchOrders(orderQuery, orderStatus, 0);
                      }
                    }}
                    placeholder={t.searchPlaceholder}
                  />
                  <select
                    className="select"
                    style={{ width: 140, height: 34 }}
                    value={orderStatus}
                    onChange={(e) => {
                      const next = e.target.value;
                      setOrderStatus(next);
                      setOrderOffset(0);
                      fetchOrders(orderQuery, next, 0);
                    }}
                  >
                    <option value="all">{t.allStatus}</option>
                    <option value="pending">pending</option>
                    <option value="detected">detected</option>
                    <option value="confirming">confirming</option>
                    <option value="paid">paid</option>
                    <option value="overpaid">overpaid</option>
                    <option value="underpaid">underpaid</option>
                    <option value="expired">expired</option>
                    <option value="cancelled">cancelled</option>
                  </select>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setOrderOffset(0);
                      fetchOrders(orderQuery, orderStatus, 0);
                    }}
                  >
                    {t.searchBtn}
                  </button>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Order ID</th><th>Merchant Order</th><th>Fiat</th><th>Chain / Asset</th><th>Expected</th><th>Status</th><th>Actions</th></tr>
                  </thead>
                  <tbody>
                    {orders.map((o) => {
                      const isTerminal = o.Status === 'paid' || o.Status === 'overpaid' || o.Status === 'cancelled';
                      const canCancel = o.Status === 'created' || o.Status === 'pending';
                      return (
                        <tr key={o.ID}>
                          <td className="mono" style={{ fontSize: 12 }}>{o.ID}</td>
                          <td style={{ fontWeight: 500 }}>{o.MerchantOrderID}</td>
                          <td className="mono">{o.FiatAmount} {o.FiatCurrency}</td>
                          <td>
                            {o.Chain ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                <ChainDot chain={o.Chain} /> {o.Chain.toUpperCase()} / {o.Asset}
                              </span>
                            ) : <span style={{ color: 'var(--muted)' }}>{t.awaitSelect}</span>}
                          </td>
                          <td className="mono" style={{ fontWeight: 600 }}>{o.ExpectedAmount || '-'}</td>
                          <td><span className={statusBadgeClass(o.Status)}>{o.Status}</span></td>
                          <td>
                            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                              <a href={`/checkout/${o.CheckoutToken}`} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm" style={{ textDecoration: 'none' }}>
                                {t.openCheckout} <IconExternal size={12} />
                              </a>
                              {!isTerminal && (
                                <button className="btn btn-secondary btn-sm" onClick={() => markOrderPaid(o)}>
                                  {t.markPaid}
                                </button>
                              )}
                              {canCancel && (
                                <button className="btn btn-danger btn-sm" onClick={() => cancelOrder(o)}>
                                  {t.cancelOrder}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {orders.length === 0 && (
                      <tr><td colSpan={7}><div className="empty-state">-</div></td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              {/* Pagination Footer */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderTop: '1px solid var(--border)' }}>
                <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                  {ordersTotal > 0 ? `${orderOffset + 1} – ${Math.min(orderOffset + orders.length, ordersTotal)} / ${ordersTotal}` : '0 / 0'}
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={orderOffset === 0}
                    onClick={() => {
                      const next = Math.max(0, orderOffset - orderLimit);
                      setOrderOffset(next);
                      fetchOrders(orderQuery, orderStatus, next);
                    }}
                  >
                    {t.prevPage}
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={orderOffset + orderLimit >= ordersTotal}
                    onClick={() => {
                      const next = orderOffset + orderLimit;
                      setOrderOffset(next);
                      fetchOrders(orderQuery, orderStatus, next);
                    }}
                  >
                    {t.nextPage}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ORPHANS PAGE */}
          {page === 'orphans' && (
            <div className="panel">
              <div className="panel-header">
                <div>
                  <h3 className="panel-title">{t.titleOrphans} ({orphans.length})</h3>
                  <div className="panel-subtitle">Bind unmatched on-chain transfers to any open order</div>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>TxHash</th><th>Chain / Asset</th><th>Amount</th><th>Bind to Order</th></tr>
                  </thead>
                  <tbody>
                    {orphans.map((tx) => {
                      const candidates = orders.filter(
                        (o) =>
                          o.Status !== 'paid' &&
                          o.Status !== 'overpaid' &&
                          o.Status !== 'cancelled' &&
                          (!o.Chain || o.Chain === tx.Chain) &&
                          (!o.Asset || o.Asset === tx.Asset)
                      );
                      return (
                        <tr key={tx.ID}>
                          <td className="mono" style={{ fontSize: 12, maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}>{tx.TxHash}</td>
                          <td>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              <ChainDot chain={tx.Chain} /> {tx.Chain.toUpperCase()} / {tx.Asset}
                            </span>
                          </td>
                          <td className="mono" style={{ fontWeight: 600 }}>{tx.Amount}</td>
                          <td>
                            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                              {candidates.length > 0 && (
                                <select
                                  className="select"
                                  style={{ height: 32, maxWidth: 220, fontSize: 12 }}
                                  value={candidates.some((c) => c.ID === bindOrderIDs[tx.ID]) ? bindOrderIDs[tx.ID] : ''}
                                  onChange={(e) => setBindOrderIDs({ ...bindOrderIDs, [tx.ID]: e.target.value })}
                                >
                                  <option value="">{lang === 'zh' ? '选择候选订单...' : 'Pick candidate order...'}</option>
                                  {candidates.map((c) => (
                                    <option key={c.ID} value={c.ID}>
                                      {c.MerchantOrderID} ({c.ExpectedAmount || c.FiatAmount} · {c.Status})
                                    </option>
                                  ))}
                                </select>
                              )}
                              <input
                                className="input mono"
                                style={{ height: 32, width: 170 }}
                                placeholder="ord_..."
                                value={bindOrderIDs[tx.ID] || ''}
                                onChange={(e) => setBindOrderIDs({ ...bindOrderIDs, [tx.ID]: e.target.value })}
                              />
                              <button className="btn btn-primary btn-sm" onClick={() => bindOrphan(tx.ID)}>{t.bind}</button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {orphans.length === 0 && (
                      <tr><td colSpan={4}><div className="empty-state">-</div></td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* WEBHOOKS PAGE */}
          {page === 'webhooks' && (
            <div className="panel">
              <div className="panel-header">
                <div>
                  <h3 className="panel-title">{t.titleWebhooks} ({webhooks.length})</h3>
                  <div className="panel-subtitle">Transactional Outbox with exponential backoff & manual replay</div>
                </div>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Event</th><th>Order ID</th><th>Target URL</th><th>Status / HTTP</th><th>Tries</th><th>Error</th><th>Actions</th></tr>
                  </thead>
                  <tbody>
                    {webhooks.map((w) => (
                      <tr key={w.ID}>
                        <td className="mono" style={{ fontSize: 12 }}>{w.EventType}</td>
                        <td className="mono" style={{ fontSize: 12 }}>{w.OrderID}</td>
                        <td className="mono" style={{ fontSize: 12, maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis' }}>{w.TargetURL}</td>
                        <td>
                          <span className={statusBadgeClass(w.Status)}>
                            {w.Status}{w.LastHTTPStatus ? ` · ${w.LastHTTPStatus}` : ''}
                          </span>
                        </td>
                        <td className="mono">{w.AttemptCount}</td>
                        <td style={{ fontSize: 12, color: 'var(--muted)', maxWidth: 220 }}>{w.LastError || '-'}</td>
                        <td>
                          <button className="btn btn-secondary btn-sm" onClick={() => resendWebhook(w.ID)}>{t.resend}</button>
                        </td>
                      </tr>
                    ))}
                    {webhooks.length === 0 && (
                      <tr><td colSpan={7}><div className="empty-state">-</div></td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SYSTEM SETTINGS PAGE */}
          {page === 'settings' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', gap: 18 }}>
              <div className="panel">
                <div className="panel-header">
                  <div>
                    <h3 className="panel-title">{lang === 'zh' ? '法币汇率与加点配置' : 'FX Exchange Rate Controls'}</h3>
                    <div className="panel-subtitle">
                      {lang === 'zh'
                        ? '用于 CNY / EUR 等非法币美元订单自动换算 USDT/USDC，保存后立即热生效'
                        : 'Controls live FX markup and fixed overrides for non-USD orders (hot-reloads immediately)'}
                    </div>
                  </div>
                </div>
                <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div className="field">
                    <label>
                      {lang === 'zh' ? '实时汇率加点 (bps，100 = +1.00%，支持 -5000 ~ 5000)' : 'Live FX Markup (bps, 100 = +1.00%)'}
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <input
                        className="input mono"
                        type="number"
                        value={rateMarkupBps}
                        onChange={(e) => setRateMarkupBps(e.target.value)}
                        style={{ maxWidth: 160 }}
                      />
                      <span className="badge badge-neutral mono">
                        {((parseInt(rateMarkupBps || '0', 10) || 0) / 100).toFixed(2)}%
                      </span>
                    </div>
                  </div>
                  <div className="field">
                    <label>
                      {lang === 'zh' ? '固定汇率覆盖（每行一个 CODE=RATE，如 CNY=7.30，留空则走实时汇率）' : 'Fixed Fiat-per-USD Overrides (one per line, e.g. CNY=7.30)'}
                    </label>
                    <textarea
                      className="input mono"
                      rows={3}
                      style={{ height: 'auto', padding: '8px 10px', fontSize: 12 }}
                      value={rateOverridesText}
                      onChange={(e) => setRateOverridesText(e.target.value)}
                      placeholder={'CNY=7.30\nEUR=0.92'}
                    />
                  </div>
                  <div>
                    <button className="btn btn-primary" onClick={saveRateSettings}>
                      {lang === 'zh' ? '保存汇率配置' : 'Save FX Settings'}
                    </button>
                  </div>

                  <div style={{ borderTop: '1px solid var(--border)', paddingTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                      {lang === 'zh' ? '实时汇率试算（基于当前已保存配置）' : 'Live Rate Preview (Active Config)'}
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <input
                        className="input mono"
                        style={{ width: 110 }}
                        value={previewAmount}
                        onChange={(e) => setPreviewAmount(e.target.value)}
                        placeholder="100"
                      />
                      <select className="select" style={{ width: 100 }} value={previewFiat} onChange={(e) => setPreviewFiat(e.target.value)}>
                        <option value="CNY">CNY</option>
                        <option value="EUR">EUR</option>
                        <option value="GBP">GBP</option>
                        <option value="HKD">HKD</option>
                        <option value="JPY">JPY</option>
                      </select>
                      <button className="btn btn-secondary btn-sm" onClick={runRatePreview}>
                        {lang === 'zh' ? '试算' : 'Calculate'}
                      </button>
                    </div>
                    {ratePreview && (
                      <div className="callout callout-success mono" style={{ fontSize: 12 }}>
                        <span>
                          {ratePreview.fiat_amount} {ratePreview.fiat_currency} ≈ <strong>{ratePreview.estimated_usd} USDT/USDC</strong> (1 USD ≈ {ratePreview.fiat_per_usd} {ratePreview.fiat_currency})
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="panel">
                <div className="panel-header">
                  <div>
                    <h3 className="panel-title">{lang === 'zh' ? 'Telegram 实时告警通知' : 'Telegram Instant Alerts'}</h3>
                    <div className="panel-subtitle">
                      {lang === 'zh'
                        ? '收款确认、链上重组 (Reorg) 及孤儿入账实时推送到指定群组或个人'
                        : 'Instant notifications for confirmed payments, reorgs, and orphan transfers'}
                    </div>
                  </div>
                  <span className={tgEnabled && hasTgToken ? 'badge badge-success' : 'badge badge-neutral'}>
                    {tgEnabled && hasTgToken ? t.enabled : t.disabled}
                  </span>
                </div>
                <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                    <input type="checkbox" checked={tgEnabled} onChange={(e) => setTgEnabled(e.target.checked)} />
                    {lang === 'zh' ? '启用 Telegram 实时告警' : 'Enable Telegram Alerts'}
                  </label>
                  <div className="field">
                    <label>
                      Bot Token{' '}
                      {hasTgToken
                        ? (lang === 'zh' ? '（已 AES-256-GCM 加密存储，留空保持不变）' : '(saved encrypted; leave blank to keep)')
                        : '(from @BotFather)'}
                    </label>
                    <input
                      className="input mono"
                      type="password"
                      value={tgBotToken}
                      onChange={(e) => setTgBotToken(e.target.value)}
                      placeholder="123456:ABC-DEF..."
                    />
                  </div>
                  <div className="field">
                    <label>Chat ID</label>
                    <input
                      className="input mono"
                      value={tgChatID}
                      onChange={(e) => setTgChatID(e.target.value)}
                      placeholder="-1001234567890"
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button className="btn btn-primary" onClick={saveTelegramSettings}>
                      {lang === 'zh' ? '保存告警配置' : 'Save Alert Settings'}
                    </button>
                    <button className="btn btn-secondary" disabled={tgTesting} onClick={sendTestTelegram}>
                      {tgTesting ? (lang === 'zh' ? '发送中...' : 'Sending...') : (lang === 'zh' ? '发送测试消息' : 'Send Test Alert')}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SECURITY & 2FA PAGE */}
          {page === 'security' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))', gap: 18 }}>
              {/* Change Password */}
              <div className="panel">
                <div className="panel-header">
                  <div>
                    <h3 className="panel-title">{t.secChangePassTitle}</h3>
                    <div className="panel-subtitle">{t.secChangePassSub}</div>
                  </div>
                </div>
                <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div className="field">
                    <label>{t.curPassword}</label>
                    <input className="input" type="password" value={curPass} onChange={(e) => setCurPass(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>{t.newPassword}</label>
                    <input className="input" type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} />
                  </div>
                  <div>
                    <button className="btn btn-primary" onClick={changePassword}>{t.updatePassBtn}</button>
                  </div>
                </div>
              </div>

              {/* TOTP 2FA */}
              <div className="panel">
                <div className="panel-header">
                  <div>
                    <h3 className="panel-title">{t.secTotpTitle}</h3>
                    <div className="panel-subtitle">{t.secTotpSub}</div>
                  </div>
                  <span className={totpEnabled ? 'badge badge-success' : 'badge badge-neutral'}>
                    {totpEnabled ? t.totpEnabledBadge : t.totpDisabledBadge}
                  </span>
                </div>
                <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
                  {!totpEnabled && !totpSetup && (
                    <div>
                      <button className="btn btn-primary" onClick={startTOTPSetup}>{t.setupTotpBtn}</button>
                    </div>
                  )}

                  {!totpEnabled && totpSetup && (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'center', padding: 14, background: '#fff', borderRadius: 10, width: 'fit-content' }}>
                        <QRCodeSVG value={totpSetup.otpauth_uri} size={160} />
                      </div>
                      <div className="copy-field">
                        <div style={{ minWidth: 0 }}>
                          <div className="copy-field-label">Manual Secret</div>
                          <div className="copy-field-val mono" style={{ fontSize: 12 }}>{totpSetup.secret}</div>
                        </div>
                        <button className="btn btn-secondary btn-sm" onClick={() => copyVal('totp', totpSetup.secret)}>
                          {copiedKey === 'totp' ? <IconCheck size={13} /> : <IconCopy size={13} />}
                        </button>
                      </div>
                      <div className="field">
                        <label>{t.totpCode}</label>
                        <input
                          className="input mono"
                          value={totpVerifyCode}
                          onChange={(e) => setTotpVerifyCode(e.target.value)}
                          placeholder="123456"
                        />
                      </div>
                      <div>
                        <button className="btn btn-primary" onClick={enableTOTP}>{t.verifyEnableTotp}</button>
                      </div>
                    </>
                  )}

                  {totpEnabled && (
                    <>
                      <div className="field">
                        <label>{t.curPassword}</label>
                        <input
                          className="input"
                          type="password"
                          value={disableTotpPass}
                          onChange={(e) => setDisableTotpPass(e.target.value)}
                          placeholder={t.passLoginPlaceholder}
                        />
                      </div>
                      <div>
                        <button className="btn btn-danger" onClick={disableTOTP}>{t.disableTotpBtn}</button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* MODALS */}
      {modal === 'create_project' && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ margin: 0, fontSize: 15.5 }}>{t.ctaNewProject}</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setModal(null)}><IconClose /></button>
            </div>
            <div className="modal-body">
              <div className="field">
                <label>{lang === 'zh' ? '项目名称（将显示在买家收银台顶部）' : 'Project Name (shown on checkout)'}</label>
                <input className="input" value={projName} onChange={(e) => setProjName(e.target.value)} placeholder="My SaaS Store" />
              </div>
              <div className="field">
                <label>{lang === 'zh' ? '默认 Webhook 回调地址（可选）' : 'Default Webhook URL (optional)'}</label>
                <input className="input" value={webhookURL} onChange={(e) => setWebhookURL(e.target.value)} placeholder="https://example.com/api/webhook" />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={easyPayEnabled} onChange={(e) => setEasyPayEnabled(e.target.checked)} />
                {lang === 'zh' ? '启用易支付协议兼容层（独角数卡 / V2Board 独立 MD5 密钥）' : 'Enable EasyPay Compatibility (isolated MD5 secret)'}
              </label>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setModal(null)}>{t.cancel}</button>
              <button className="btn btn-primary" onClick={createProject}>{t.confirm}</button>
            </div>
          </div>
        </div>
      )}

      {modal === 'edit_project' && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ margin: 0, fontSize: 15.5 }}>{t.editProjTitle}</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setModal(null)}><IconClose /></button>
            </div>
            <div className="modal-body">
              <div className="field">
                <label>Name</label>
                <input className="input" value={editProjName} onChange={(e) => setEditProjName(e.target.value)} />
              </div>
              <div className="field">
                <label>Webhook URL</label>
                <input className="input" value={editProjWebhook} onChange={(e) => setEditProjWebhook(e.target.value)} placeholder="https://..." />
              </div>
              <div className="form-grid-2">
                <div className="field">
                  <label>{t.orderTTL}</label>
                  <input className="input mono" type="number" value={editProjTTL} onChange={(e) => setEditProjTTL(e.target.value)} />
                </div>
                <div className="field">
                  <label>{t.gracePeriod}</label>
                  <input className="input mono" type="number" value={editProjGrace} onChange={(e) => setEditProjGrace(e.target.value)} />
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setModal(null)}>{t.cancel}</button>
              <button className="btn btn-primary" onClick={saveEditProject}>{t.save}</button>
            </div>
          </div>
        </div>
      )}

      {modal === 'show_secrets' && createdSecrets && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ margin: 0, fontSize: 15.5 }}>{lang === 'zh' ? '保存项目密钥（仅展示一次）' : 'Save Project Secrets (Shown Once)'}</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setModal(null)}><IconClose /></button>
            </div>
            <div className="modal-body">
              <div className="callout callout-warn">
                <IconAlert size={15} />
                <span>
                  {lang === 'zh'
                    ? '密钥以 AES-256-GCM 加密存储，关闭后无法再次查看明文（如丢失可在项目列表点击“轮换密钥”）。'
                    : 'Secrets are encrypted with AES-256-GCM and shown only once. Use "Rotate Secrets" if lost.'}
                </span>
              </div>
              {[
                { k: 'api_key', label: 'API Key / EasyPay PID', val: createdSecrets.api_key },
                { k: 'api_secret', label: 'API Secret (HMAC)', val: createdSecrets.api_secret },
                { k: 'webhook_secret', label: 'Webhook Secret', val: createdSecrets.webhook_secret },
                { k: 'easypay_secret', label: 'EasyPay Secret (MD5)', val: createdSecrets.easypay_secret },
              ]
                .filter((x) => x.val)
                .map((item) => (
                  <div className="copy-field" key={item.k}>
                    <div style={{ minWidth: 0 }}>
                      <div className="copy-field-label">{item.label}</div>
                      <div className="copy-field-val mono" style={{ fontSize: 12 }}>{item.val}</div>
                    </div>
                    <button className="btn btn-secondary btn-sm" onClick={() => copyVal(item.k, item.val)}>
                      {copiedKey === item.k ? <IconCheck size={13} /> : <IconCopy size={13} />}
                    </button>
                  </div>
                ))}
            </div>
            <div className="modal-footer">
              <button className="btn btn-primary" onClick={() => setModal(null)}>{t.close}</button>
            </div>
          </div>
        </div>
      )}

      {modal === 'add_wallet' && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ margin: 0, fontSize: 15.5 }}>{t.ctaAddWallet}</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setModal(null)}><IconClose /></button>
            </div>
            <div className="modal-body">
              <div className="field">
                <label>Project</label>
                <select className="select" value={walletProjID} onChange={(e) => setWalletProjID(e.target.value)}>
                  <option value="">-- Select --</option>
                  {projects.map((p) => <option key={p.ID} value={p.ID}>{p.Name} ({p.APIKey})</option>)}
                </select>
              </div>
              <div className="form-grid-2">
                <div className="field">
                  <label>Chain</label>
                  <select className="select" value={walletChain} onChange={(e) => handleWalletChainChange(e.target.value)}>
                    {chainCatalog.length > 0 ? (
                      chainCatalog.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.token_standard}){!c.scanner_active ? (lang === 'zh' ? ' [未配RPC]' : ' [RPC Off]') : ''}
                        </option>
                      ))
                    ) : (
                      <>
                        <option value="tron">Tron (TRC-20)</option>
                        <option value="solana">Solana (SPL)</option>
                        <option value="bsc">BNB Smart Chain (BEP-20)</option>
                        <option value="base">Base (ERC-20)</option>
                        <option value="ethereum">Ethereum (ERC-20)</option>
                        <option value="polygon">Polygon PoS (ERC-20)</option>
                        <option value="arbitrum">Arbitrum One (ERC-20)</option>
                      </>
                    )}
                  </select>
                </div>
                <div className="field">
                  <label>Asset</label>
                  <select className="select" value={walletAsset} onChange={(e) => setWalletAsset(e.target.value)}>
                    {(selectedWalletChainMeta?.tokens || [{ symbol: 'USDT' }, { symbol: 'USDC' }]).map((tk) => (
                      <option key={tk.symbol} value={tk.symbol}>
                        {tk.symbol}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {selectedWalletTokenMeta && (
                <div className="copy-field">
                  <div style={{ minWidth: 0 }}>
                    <div className="copy-field-label">
                      {lang === 'zh' ? '对应代币合约地址' : 'Token Contract'} ({selectedWalletTokenMeta.symbol} · {selectedWalletTokenMeta.decimals} decimals)
                    </div>
                    <div className="copy-field-val mono" style={{ fontSize: 11.5 }}>
                      {selectedWalletTokenMeta.contract_address}
                    </div>
                  </div>
                  {selectedWalletTokenMeta.explorer_token_url && (
                    <a
                      href={selectedWalletTokenMeta.explorer_token_url}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-ghost btn-sm"
                      style={{ textDecoration: 'none', padding: '0 6px' }}
                    >
                      <IconExternal size={13} />
                    </a>
                  )}
                </div>
              )}
              {selectedWalletChainMeta && !selectedWalletChainMeta.scanner_active && (
                <div className="callout callout-warn">
                  <IconAlert size={15} />
                  <span>
                    {lang === 'zh'
                      ? `当前未在 .env 中配置 ${selectedWalletChainMeta.name} 的 RPC 节点，该钱包保存后暂不会在买家收银台展示，配置 RPC 并重启后自动生效。`
                      : `${selectedWalletChainMeta.name} RPC scanner is not configured in .env. This wallet will stay hidden on checkout until RPC is enabled.`}
                  </span>
                </div>
              )}
              <div className="field">
                <label>Public Address</label>
                <input className="input mono" value={walletAddr} onChange={(e) => setWalletAddr(e.target.value)} placeholder="Tron (T...), EVM (0x...), or Solana (Base58)" />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setModal(null)}>{t.cancel}</button>
              <button className="btn btn-primary" onClick={addWallet}>{t.confirm}</button>
            </div>
          </div>
        </div>
      )}

      {modal === 'create_test_order' && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ margin: 0, fontSize: 15.5 }}>{t.ctaTestOrder}</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setModal(null)}><IconClose /></button>
            </div>
            <div className="modal-body">
              <div className="field">
                <label>Project</label>
                <select className="select" value={testProjID} onChange={(e) => setTestProjID(e.target.value)}>
                  <option value="">-- Select --</option>
                  {projects.map((p) => <option key={p.ID} value={p.ID}>{p.Name}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Amount (USD)</label>
                <input className="input mono" value={testAmount} onChange={(e) => setTestAmount(e.target.value)} placeholder="19.90" />
              </div>
              <div className="form-grid-2">
                <div className="field">
                  <label>Chain (optional)</label>
                  <select className="select" value={testChain} onChange={(e) => handleTestChainChange(e.target.value)}>
                    <option value="">Payer Selects</option>
                    {chainCatalog.length > 0 ? (
                      chainCatalog
                        .filter((c) => c.scanner_active)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.token_standard})
                          </option>
                        ))
                    ) : (
                      <>
                        <option value="tron">Tron</option>
                        <option value="solana">Solana</option>
                        <option value="bsc">BSC</option>
                        <option value="base">Base</option>
                        <option value="ethereum">Ethereum</option>
                        <option value="polygon">Polygon</option>
                        <option value="arbitrum">Arbitrum</option>
                      </>
                    )}
                  </select>
                </div>
                <div className="field">
                  <label>Asset</label>
                  <select className="select" value={testAsset} onChange={(e) => setTestAsset(e.target.value)} disabled={!testChain}>
                    {(selectedTestChainMeta?.tokens || [{ symbol: 'USDT' }, { symbol: 'USDC' }]).map((tk) => (
                      <option key={tk.symbol} value={tk.symbol}>
                        {tk.symbol}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {testCheckoutURL && (
                <div className="callout callout-success" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Checkout Ready!</span>
                  <a href={testCheckoutURL} target="_blank" rel="noreferrer" className="btn btn-primary btn-sm" style={{ textDecoration: 'none' }}>
                    {t.openCheckout} <IconExternal size={12} />
                  </a>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setModal(null)}>{t.close}</button>
              <button className="btn btn-primary" onClick={createTestOrder}>{t.confirm}</button>
            </div>
          </div>
        </div>
      )}

      {modal === 'edit_chain' && editChain && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ margin: 0, fontSize: 15.5 }}>
                {lang === 'zh' ? `配置 ${editChain.name} (${editChain.token_standard})` : `Configure ${editChain.name}`}
              </h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setModal(null)}><IconClose /></button>
            </div>
            <div className="modal-body">
              <div className="field">
                <label>{lang === 'zh' ? 'RPC 节点列表（每行一个，支持自动故障切换）' : 'RPC URLs (one per line, auto-failover)'}</label>
                <textarea
                  className="input mono"
                  rows={3}
                  style={{ height: 'auto', padding: '8px 10px', fontSize: 12 }}
                  value={editChainRPCs}
                  onChange={(e) => setEditChainRPCs(e.target.value)}
                  placeholder="https://..."
                />
              </div>
              {editChain.family === 'tron' && (
                <div className="field">
                  <label>
                    TronGrid API Key{' '}
                    {editChain.has_api_key ? (lang === 'zh' ? '（已加密存储，留空保持不变）' : '(saved encrypted; leave blank to keep)') : '(optional)'}
                  </label>
                  <input
                    className="input mono"
                    type="password"
                    value={editChainAPIKey}
                    onChange={(e) => setEditChainAPIKey(e.target.value)}
                    placeholder="TRON-PRO-API-KEY"
                  />
                </div>
              )}
              <div className="form-grid-3">
                <div className="field">
                  <label>{lang === 'zh' ? '确认数' : 'Confirmations'}</label>
                  <input className="input mono" type="number" value={editChainConfs} onChange={(e) => setEditChainConfs(e.target.value)} />
                </div>
                <div className="field">
                  <label>{lang === 'zh' ? 'Reorg 回溯块' : 'Reorg Lookback'}</label>
                  <input className="input mono" type="number" value={editChainLookback} onChange={(e) => setEditChainLookback(e.target.value)} />
                </div>
                <div className="field">
                  <label>{lang === 'zh' ? '单次扫块跨度' : 'Max Scan Range'}</label>
                  <input className="input mono" type="number" value={editChainMaxRange} onChange={(e) => setEditChainMaxRange(e.target.value)} />
                </div>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={editChainEnabled} onChange={(e) => setEditChainEnabled(e.target.checked)} />
                {lang === 'zh' ? '启用该链（保存后立即热启动扫块器并开放收银台）' : 'Enable this chain (hot-reloads scanner immediately)'}
              </label>
              {rpcTestResult && (
                <div className={`callout ${rpcTestResult.ok ? 'callout-success' : 'callout-danger'}`}>
                  {rpcTestResult.ok ? <IconCheck size={15} /> : <IconAlert size={15} />}
                  <span>
                    {rpcTestResult.ok
                      ? `${lang === 'zh' ? '连通成功 · 最新区块' : 'Connected · Latest block'} #${rpcTestResult.latest_block} (${rpcTestResult.latency_ms}ms)`
                      : rpcTestResult.error}
                  </span>
                </div>
              )}
            </div>
            <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
              <button
                className="btn btn-secondary"
                disabled={rpcTesting}
                onClick={() => runTestChainRPC(editChain.chain_id, parseRPCList(editChainRPCs), editChainAPIKey)}
              >
                {rpcTesting ? (lang === 'zh' ? '测试中...' : 'Testing...') : (lang === 'zh' ? '测试 RPC 连通性' : 'Test RPC')}
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-secondary" onClick={() => setModal(null)}>{t.cancel}</button>
                <button className="btn btn-primary" onClick={saveEditChain}>{t.save}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {modal === 'add_token' && addTokenChain && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ margin: 0, fontSize: 15.5 }}>
                {lang === 'zh' ? `添加稳定币到 ${addTokenChain.name}` : `Add Token to ${addTokenChain.name}`}
              </h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setModal(null)}><IconClose /></button>
            </div>
            <div className="modal-body">
              <div className="form-grid-2">
                <div className="field">
                  <label>{lang === 'zh' ? '代币符号 (Symbol)' : 'Symbol'}</label>
                  <input className="input mono" value={newTokSymbol} onChange={(e) => setNewTokSymbol(e.target.value)} placeholder="USDC / DAI / FDUSD" />
                </div>
                <div className="field">
                  <label>{lang === 'zh' ? '精度 (Decimals)' : 'Decimals'}</label>
                  <input className="input mono" type="number" value={newTokDecimals} onChange={(e) => setNewTokDecimals(e.target.value)} placeholder="6 or 18" />
                </div>
              </div>
              <div className="field">
                <label>{lang === 'zh' ? '合约地址 (Contract Address)' : 'Contract Address'}</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    className="input mono"
                    style={{ flex: 1 }}
                    value={newTokContract}
                    onChange={(e) => setNewTokContract(e.target.value)}
                    placeholder={
                      addTokenChain.family === 'tron'
                        ? 'T... (34 chars Base58)'
                        : addTokenChain.family === 'solana'
                          ? 'SPL Mint address (Base58, 32-44 chars)'
                          : '0x... (42 chars hex)'
                    }
                  />
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={probingToken || !addTokenChain.rpc_urls.length}
                    onClick={probeNewToken}
                    title={lang === 'zh' ? '通过链上 RPC 自动读取 symbol() 和 decimals() 防填错' : 'Query symbol() and decimals() via RPC'}
                  >
                    {probingToken ? (lang === 'zh' ? '读取中...' : 'Probing...') : (lang === 'zh' ? '自动读取' : 'Auto-detect')}
                  </button>
                </div>
              </div>
              <div className="field">
                <label>{lang === 'zh' ? '兼容别名（可选，逗号分隔，如 USDT）' : 'Aliases (optional, comma-separated)'}</label>
                <input className="input mono" value={newTokAliases} onChange={(e) => setNewTokAliases(e.target.value)} placeholder="USDT" />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={newTokEnabled} onChange={(e) => setNewTokEnabled(e.target.checked)} />
                {lang === 'zh' ? '立即启用该代币' : 'Enable token immediately'}
              </label>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setModal(null)}>{t.cancel}</button>
              <button className="btn btn-primary" onClick={createToken}>{t.confirm}</button>
            </div>
          </div>
        </div>
      )}

      {modal === 'add_chain' && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ margin: 0, fontSize: 15.5 }}>{lang === 'zh' ? '新增自定义 EVM 公链' : 'Add Custom EVM Chain'}</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setModal(null)}><IconClose /></button>
            </div>
            <div className="modal-body">
              <div className="form-grid-2">
                <div className="field">
                  <label>{lang === 'zh' ? '链 ID（唯一标识）' : 'Chain ID (slug)'}</label>
                  <input className="input mono" value={newChainID} onChange={(e) => setNewChainID(e.target.value)} placeholder="optimism" />
                </div>
                <div className="field">
                  <label>{lang === 'zh' ? '显示名称' : 'Display Name'}</label>
                  <input className="input" value={newChainName} onChange={(e) => setNewChainName(e.target.value)} placeholder="OP Mainnet" />
                </div>
              </div>
              <div className="form-grid-3">
                <div className="field">
                  <label>EVM Chain ID</label>
                  <input className="input mono" type="number" value={newChainEVMID} onChange={(e) => setNewChainEVMID(e.target.value)} placeholder="10" />
                </div>
                <div className="field">
                  <label>{lang === 'zh' ? '代币标准' : 'Standard'}</label>
                  <input className="input mono" value={newChainStd} onChange={(e) => setNewChainStd(e.target.value)} placeholder="ERC-20" />
                </div>
                <div className="field">
                  <label>{lang === 'zh' ? '确认数' : 'Confirmations'}</label>
                  <input className="input mono" type="number" value={newChainConfs} onChange={(e) => setNewChainConfs(e.target.value)} placeholder="20" />
                </div>
              </div>
              <div className="field">
                <label>{lang === 'zh' ? 'RPC 节点列表（每行一个）' : 'RPC URLs (one per line)'}</label>
                <textarea
                  className="input mono"
                  rows={2}
                  style={{ height: 'auto', padding: '8px 10px', fontSize: 12 }}
                  value={newChainRPCs}
                  onChange={(e) => setNewChainRPCs(e.target.value)}
                  placeholder="https://mainnet.optimism.io"
                />
              </div>
              <div className="form-grid-2">
                <div className="field">
                  <label>{lang === 'zh' ? '交易浏览器前缀（可选）' : 'Tx Explorer Prefix'}</label>
                  <input className="input mono" value={newChainTxExp} onChange={(e) => setNewChainTxExp(e.target.value)} placeholder="https://optimistic.etherscan.io/tx/" />
                </div>
                <div className="field">
                  <label>{lang === 'zh' ? '合约浏览器前缀（可选）' : 'Token Explorer Prefix'}</label>
                  <input className="input mono" value={newChainTokExp} onChange={(e) => setNewChainTokExp(e.target.value)} placeholder="https://optimistic.etherscan.io/token/" />
                </div>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={newChainEnabled} onChange={(e) => setNewChainEnabled(e.target.checked)} />
                {lang === 'zh' ? '立即启用并启动扫块' : 'Enable and start scanner immediately'}
              </label>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setModal(null)}>{t.cancel}</button>
              <button className="btn btn-primary" onClick={createCustomChain}>{t.confirm}</button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Toast */}
      {toast && (
        <div className={`toast ${toast.kind === 'error' ? 'toast-error' : 'toast-success'}`}>
          {toast.kind === 'error' ? <IconAlert size={15} /> : <IconCheck size={15} />}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}
