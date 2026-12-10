import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CheckoutSkeleton, CollapsibleSection } from './lib/ui';
import { CountdownText, copyToClipboard, safeHttpUrl } from './lib/utils';
import {
  ChainDot,
  IconAlert,
  IconCheck,
  IconClock,
  IconCopy,
  IconExternal,
  IconLogo,
  IconMoon,
  IconQr,
  IconRefresh,
  IconShield,
  IconSun,
  IconWallet,
  IconWifiOff,
} from './icons';

const DemoCheckoutPanel = lazy(() =>
  import('./DemoComponents').then((m) => ({ default: m.DemoCheckoutPanel }))
);

export type CheckoutChannel = {
  chain: string;
  chain_name?: string;
  token_standard?: string;
  asset: string;
  contract_address?: string;
  explorer_token_url?: string;
  label: string;
};

export type CheckoutState = {
  order_id: string;
  project_name?: string;
  status: string;
  fiat_currency: string;
  fiat_amount: string;
  chain: string;
  chain_name?: string;
  chain_family?: string;
  token_standard?: string;
  asset: string;
  contract_address?: string;
  decimals?: number;
  evm_chain_id?: number;
  explorer_token_url?: string;
  receive_address: string;
  expected_amount: string;
  paid_amount: string;
  confirmations: number;
  required_confirmations: number;
  tx_hash: string;
  explorer_tx_url?: string;
  remaining_seconds: number;
  expires_at?: string;
  redirect_url?: string;
  available_channels?: CheckoutChannel[];
};

type Lang = 'zh' | 'en';
type PayMode = 'transfer' | 'wallet';

const I18N = {
  zh: {
    checkout: '收银台',
    loading: '正在安全加载订单...',
    fiatLabel: '订单金额',
    selectNet: '选择付款网络',
    noWallets: '商户暂未配置可用收款钱包，请联系商户处理。',
    modeTransfer: '扫码 / 手动转账',
    modeWallet: '连接钱包支付',
    copyAmount: '复制金额',
    depositAddr: '收款地址',
    copyAddr: '复制地址',
    tokenContract: '代币合约地址（防转错核验）',
    copyContract: '复制合约',
    verifyExplorer: '浏览器核验',
    usdt0Hint: '提示：该链官方 Tether 稳定币合约标识为 USDT0（部分交易所仍显示为 USDT），请以合约地址为准。',
    wrongAssetWarnPrefix: '防转错提醒：请仅通过',
    wrongAssetWarnMid: '网络转入',
    wrongAssetWarnTail: '合约尾号',
    copied: '已复制',
    listening: '正在实时监听链上入账...',
    scanHint: '打开欧易 / 币安交易所提币，或使用 imToken / TokenPocket / OKX 钱包扫码',
    exchangeWarn:
      '请务必转入上方精确小数金额（含小数尾数）。若从交易所提币，请将提币手续费额外加上，确保实际到账金额分毫不差。',
    walletDesc: '一键唤起浏览器钱包，自动填入合约地址与精确金额，免去手敲小数点烦恼。',
    connectAndPayEVM: '使用 MetaMask / OKX 钱包支付',
    connectAndPayTron: '使用 TronLink / OKX Tron 钱包支付',
    connectAndPaySolana: '使用 Phantom / Solflare (Solana Pay) 支付',
    solanaPayDesc: '使用 Phantom / Solflare / Backpack / OKX 钱包扫描下方 Solana Pay 二维码，或点击按钮唤起钱包，自动填入币种与精确金额。',
    walletPaying: '请在钱包弹窗中确认签名...',
    walletBroadcasted: '交易已提交至区块链，正在等待确认',
    noEVMWallet: '未检测到 EVM 钱包插件（MetaMask / OKX），请切换到「扫码 / 手动转账」。',
    noTronWallet: '未检测到 TronLink / OKX 钱包插件，请切换到「扫码 / 手动转账」。',
    step1: '1. 发起转账',
    step2: '2. 链上确认',
    step3: '3. 支付完成',
    confirming: '已检测到入账，区块确认中',
    viewExplorer: '查看链上交易详情',
    paidTitle: '支付已完成',
    paidSub: '资金已安全到达商户钱包，您可以返回商户页面继续。',
    returnMerchant: '返回商户网站',
    expiredTitle: '订单已超时关闭',
    expiredHint: '若您在超时前已发出转账，系统宽限期仍会自动记录该笔入账，请联系商户核销。',
    cancelledTitle: '订单已取消',
    cancelledHint: '该订单已被商户或系统关闭，请勿向旧地址转账。如需购买请返回商户重新下单。',
    overpaidNote: '实付高于应付金额，订单已自动完成',
    underpaidTitle: '收到部分入账（金额不足）',
    underpaidHint: '系统已记录该笔入账，因低于应付金额未能自动放行，请联系商户在后台核销处理。',
    exactTailHint: '请转入上方精确小数金额，系统凭小数尾数自动识别订单',
    exchangeToggle: '从交易所提币？查看手续费与防转错须知',
    contractSummaryPrefix: '防转错核验 · 合约尾号',
    walletDetected: '已检测',
    lastUsed: '上次使用',
    connPolling: '连接波动，已切换每 4 秒自动同步...',
    connOffline: '网络连接中断，无法获取最新状态',
    retryBtn: '立即重试',
    switchingNet: '正在分配收款地址...',
    trustFooter: '100% 非托管 · 资金直达商户钱包 · Powered by OpenPayGate',
  },
  en: {
    checkout: 'Checkout',
    loading: 'Loading secure checkout...',
    fiatLabel: 'Order Total',
    selectNet: 'Select Network',
    noWallets: 'No active payment wallets configured for this merchant.',
    modeTransfer: 'Scan QR / Transfer',
    modeWallet: 'Connect Wallet',
    copyAmount: 'Copy',
    depositAddr: 'Deposit Address',
    copyAddr: 'Copy',
    tokenContract: 'Token Contract (Verify to Avoid Loss)',
    copyContract: 'Copy',
    verifyExplorer: 'Verify',
    usdt0Hint: 'Note: Tether official contract on this network is USDT0 (some exchanges still label it USDT). Always match the contract address.',
    wrongAssetWarnPrefix: 'Verify before sending: only send',
    wrongAssetWarnMid: 'on',
    wrongAssetWarnTail: 'contract ending in',
    copied: 'Copied',
    listening: 'Listening for on-chain transfer...',
    scanHint: 'Scan with mobile wallet or withdraw from Binance / OKX',
    exchangeWarn:
      'Send the exact decimal amount shown above. When withdrawing from an exchange, add the withdrawal fee on top so the net received amount matches.',
    walletDesc: 'Connect your browser wallet to pre-fill token contract and exact amount automatically.',
    connectAndPayEVM: 'Pay with MetaMask / EVM Wallet',
    connectAndPayTron: 'Pay with TronLink / Tron Wallet',
    connectAndPaySolana: 'Open in Phantom / Solflare (Solana Pay)',
    solanaPayDesc: 'Scan this Solana Pay QR code with Phantom, Solflare, Backpack, or OKX Wallet, or click below to pre-fill token mint and exact amount.',
    walletPaying: 'Confirm in your wallet...',
    walletBroadcasted: 'Transaction broadcasted, awaiting confirmations',
    noEVMWallet: 'No EVM wallet extension detected. Please switch to "Scan QR / Transfer".',
    noTronWallet: 'No TronLink extension detected. Please switch to "Scan QR / Transfer".',
    step1: '1. Send Funds',
    step2: '2. Confirming',
    step3: '3. Completed',
    confirming: 'Transfer detected, confirming blocks',
    viewExplorer: 'View on Block Explorer',
    paidTitle: 'Payment Confirmed',
    paidSub: 'Funds arrived directly in the merchant wallet.',
    returnMerchant: 'Return to Merchant',
    expiredTitle: 'Order Expired',
    expiredHint: 'If you already sent funds, our grace-period guard still records it. Contact the merchant.',
    cancelledTitle: 'Order Cancelled',
    cancelledHint: 'This order has been closed. Please do not transfer funds to the previous address.',
    overpaidNote: 'Paid amount exceeded expected amount; order finalized',
    underpaidTitle: 'Partial Payment Received',
    underpaidHint: 'Your transfer was recorded, but the amount is below the expected total. Please contact the merchant to reconcile.',
    exactTailHint: 'Send the exact decimal amount — the trailing digits identify your order',
    exchangeToggle: 'Withdrawing from an exchange? Fee & asset tips',
    contractSummaryPrefix: 'Verify contract ending in',
    walletDetected: 'Detected',
    lastUsed: 'Last used',
    connPolling: 'Live stream unstable — syncing every 4s...',
    connOffline: 'Connection lost. Unable to fetch latest status.',
    retryBtn: 'Retry',
    switchingNet: 'Assigning deposit address...',
    trustFooter: '100% Non-Custodial · Direct to Merchant Wallet · OpenPayGate',
  },
};

function renderAmountWithTail(amountStr: string) {
  const dotIdx = amountStr.indexOf('.');
  if (dotIdx === -1) return <span>{amountStr}</span>;
  const intPart = amountStr.slice(0, dotIdx + 1);
  const fracPart = amountStr.slice(dotIdx + 1);
  return (
    <span>
      {intPart}
      <span className="amount-tail-highlight">{fracPart}</span>
    </span>
  );
}

function decimalToRawBigInt(amountStr: string, decimals: number): bigint {
  const clean = amountStr.trim();
  const [intPart, fracPart = ''] = clean.split('.');
  const paddedFrac = fracPart.slice(0, decimals).padEnd(decimals, '0');
  return BigInt((intPart || '0') + paddedFrac);
}

function encodeERC20Transfer(toAddr: string, rawAmount: bigint): string {
  const selector = '0xa9059cbb';
  const addrHex = toAddr.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  const amtHex = rawAmount.toString(16).padStart(64, '0');
  return selector + addrHex + amtHex;
}

const KNOWN_EVM_CHAINS: Record<number, { chainName: string; nativeCurrency: { name: string; symbol: string; decimals: number }; rpcUrls: string[]; blockExplorerUrls: string[] }> = {
  56: {
    chainName: 'BNB Smart Chain',
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    rpcUrls: ['https://bsc-dataseed.binance.org'],
    blockExplorerUrls: ['https://bscscan.com'],
  },
  8453: {
    chainName: 'Base',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://mainnet.base.org'],
    blockExplorerUrls: ['https://basescan.org'],
  },
  137: {
    chainName: 'Polygon PoS',
    nativeCurrency: { name: 'POL', symbol: 'POL', decimals: 18 },
    rpcUrls: ['https://polygon-rpc.com'],
    blockExplorerUrls: ['https://polygonscan.com'],
  },
  42161: {
    chainName: 'Arbitrum One',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://arb1.arbitrum.io/rpc'],
    blockExplorerUrls: ['https://arbiscan.io'],
  },
  10: {
    chainName: 'OP Mainnet',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: ['https://mainnet.optimism.io'],
    blockExplorerUrls: ['https://optimistic.etherscan.io'],
  },
};

function renderContractAddress(addr: string) {
  if (!addr || addr.length <= 14) return addr;
  const head = addr.slice(0, 6);
  const mid = addr.slice(6, -6);
  const tail = addr.slice(-6);
  return (
    <>
      <strong style={{ color: 'var(--text)' }}>{head}</strong>
      <span style={{ opacity: 0.72 }}>{mid}</span>
      <strong style={{ color: 'var(--primary)' }}>{tail}</strong>
    </>
  );
}

export default function CheckoutPage({
  token,
  theme,
  onToggleTheme,
  demoMode = false,
  lang: controlledLang,
  onToggleLang,
}: {
  token: string;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  demoMode?: boolean;
  lang?: Lang;
  onToggleLang?: () => void;
}) {
  const [internalLang, setInternalLang] = useState<Lang>(() => {
    const saved = localStorage.getItem('opg_lang') || localStorage.getItem('opg_admin_lang');
    if (saved === 'zh' || saved === 'en') return saved;
    return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  });
  const lang: Lang = controlledLang ?? internalLang;
  const toggleLang = () => {
    if (onToggleLang) {
      onToggleLang();
      return;
    }
    const next: Lang = lang === 'zh' ? 'en' : 'zh';
    setInternalLang(next);
    localStorage.setItem('opg_lang', next);
    localStorage.setItem('opg_admin_lang', next);
  };
  const [payMode, setPayMode] = useState<PayMode>('transfer');
  const [state, setState] = useState<CheckoutState | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [walletBusy, setWalletBusy] = useState(false);
  const [walletTxHash, setWalletTxHash] = useState('');
  const [walletErr, setWalletErr] = useState('');
  const [autoSelected, setAutoSelected] = useState(false);
  const [connMode, setConnMode] = useState<'live' | 'polling' | 'offline'>('live');
  const [selectingChannel, setSelectingChannel] = useState(false);
  const [optimisticChannel, setOptimisticChannel] = useState<{ chain: string; asset: string } | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [lastUsedChannel, setLastUsedChannel] = useState<string>(() => localStorage.getItem('opg_last_channel') || '');
  const terminalRef = useRef(false);

  const hasEVMWallet = typeof window !== 'undefined' && Boolean((window as any).ethereum);
  const hasTronWallet = typeof window !== 'undefined' && Boolean((window as any).tronWeb || (window as any).tronLink);

  const t = I18N[lang];

  useEffect(() => {
    let es: EventSource | null = null;
    let pollTimer: number | null = null;
    terminalRef.current = false;

    const isTerminalStatus = (s?: string) =>
      s === 'paid' || s === 'overpaid' || s === 'expired' || s === 'cancelled';

    const applyState = (next: CheckoutState) => {
      setState(next);
      setError('');
      if (isTerminalStatus(next.status)) {
        terminalRef.current = true;
        es?.close();
        if (pollTimer) {
          window.clearInterval(pollTimer);
          pollTimer = null;
        }
      }
    };

    const fetchState = async () => {
      if (terminalRef.current) return;
      try {
        const res = await fetch(`/v1/checkout/${token}/state`);
        if (!res.ok) throw new Error('Order not found');
        applyState((await res.json()) as CheckoutState);
        setConnMode((cur) => (cur === 'offline' ? 'polling' : cur));
      } catch (e: any) {
        if (!terminalRef.current) {
          setConnMode('offline');
        }
        setError(e.message || 'Failed to load checkout');
      }
    };

    if (typeof EventSource !== 'undefined') {
      setConnMode('live');
      es = new EventSource(`/v1/checkout/${token}/events`);
      es.onopen = () => setConnMode('live');
      es.onmessage = (ev) => {
        try {
          setConnMode('live');
          applyState(JSON.parse(ev.data) as CheckoutState);
        } catch {
          // ignore
        }
      };
      es.onerror = () => {
        es?.close();
        // Never start fallback polling after the order has already reached a terminal state.
        if (!terminalRef.current && !pollTimer) {
          setConnMode('polling');
          fetchState();
          pollTimer = window.setInterval(fetchState, 4000);
        }
      };
    } else {
      setConnMode('polling');
      fetchState();
      pollTimer = window.setInterval(fetchState, 4000);
    }

    return () => {
      es?.close();
      if (pollTimer) window.clearInterval(pollTimer);
    };
  }, [token, reloadNonce]);

  const copyText = (key: string, val: string) => {
    void copyToClipboard(val);
    setCopied(key);
    setTimeout(() => setCopied(''), 1800);
  };

  const selectChannel = async (chain: string, asset: string) => {
    setError('');
    setWalletErr('');
    setWalletTxHash('');
    setOptimisticChannel({ chain, asset });
    setSelectingChannel(true);
    try {
      const res = await fetch(`/v1/checkout/${token}/select`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chain, asset }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to select network');
        return;
      }
      setState(data);
      const key = `${chain}:${asset}`;
      setLastUsedChannel(key);
      localStorage.setItem('opg_last_channel', key);
    } catch (e: any) {
      setError(e?.message || 'Network error while switching channel');
    } finally {
      setOptimisticChannel(null);
      setSelectingChannel(false);
    }
  };

  useEffect(() => {
    if (
      !autoSelected &&
      state &&
      state.status === 'created' &&
      !state.receive_address &&
      state.available_channels &&
      state.available_channels.length === 1 &&
      (state.remaining_seconds || 0) > 0
    ) {
      setAutoSelected(true);
      const only = state.available_channels[0];
      void selectChannel(only.chain, only.asset);
    }
  }, [state, autoSelected]);

  const payWithWallet = async () => {
    if (!state || !state.contract_address || !state.receive_address) return;
    setWalletErr('');
    setWalletBusy(true);
    try {
      const decimals = state.decimals ?? 6;
      const rawAmount = decimalToRawBigInt(state.expected_amount, decimals);

      if (state.chain_family === 'tron') {
        const win = window as any;
        if (win.tronLink?.request) {
          await win.tronLink.request({ method: 'tron_requestAccounts' });
        }
        const tronWeb = win.tronWeb || win.tronLink?.tronWeb;
        if (!tronWeb || !tronWeb.ready) {
          setWalletErr(t.noTronWallet);
          return;
        }
        const contract = await tronWeb.contract().at(state.contract_address);
        const txId = await contract.transfer(state.receive_address, rawAmount.toString()).send();
        setWalletTxHash(typeof txId === 'string' ? txId : String(txId));
      } else {
        const eth = (window as any).ethereum;
        if (!eth) {
          setWalletErr(t.noEVMWallet);
          return;
        }
        const accounts: string[] = await eth.request({ method: 'eth_requestAccounts' });
        if (!accounts?.length) {
          setWalletErr('No wallet account authorized');
          return;
        }
        if (state.evm_chain_id && state.evm_chain_id > 0) {
          const targetHex = '0x' + state.evm_chain_id.toString(16);
          const currentChain = await eth.request({ method: 'eth_chainId' });
          if (String(currentChain).toLowerCase() !== targetHex.toLowerCase()) {
            try {
              await eth.request({
                method: 'wallet_switchEthereumChain',
                params: [{ chainId: targetHex }],
              });
            } catch (switchErr: any) {
              const code = switchErr?.code ?? switchErr?.data?.originalError?.code;
              if (code === 4902) {
                const known = KNOWN_EVM_CHAINS[state.evm_chain_id];
                if (known) {
                  await eth.request({
                    method: 'wallet_addEthereumChain',
                    params: [{ chainId: targetHex, ...known }],
                  });
                } else {
                  throw new Error(
                    lang === 'zh'
                      ? `请先在钱包中添加 ${state.chain_name || state.chain} 网络 (Chain ID: ${state.evm_chain_id}) 后重试`
                      : `Please add ${state.chain_name || state.chain} (Chain ID: ${state.evm_chain_id}) to your wallet first`
                  );
                }
              } else {
                throw switchErr;
              }
            }
          }
        }
        const data = encodeERC20Transfer(state.receive_address, rawAmount);
        const txHash: string = await eth.request({
          method: 'eth_sendTransaction',
          params: [{ from: accounts[0], to: state.contract_address, data, value: '0x0' }],
        });
        setWalletTxHash(txHash);
      }
    } catch (e: any) {
      setWalletErr(e?.message || 'Transaction cancelled or failed');
    } finally {
      setWalletBusy(false);
    }
  };

  if (error && !state) {
    return (
      <div className="checkout-canvas">
        <div className="checkout-shell">
          <div className="checkout-card" style={{ padding: 28, textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 42, height: 42, borderRadius: 12, background: 'var(--danger-soft)', color: 'var(--danger)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <IconAlert size={20} />
            </div>
            <h3 style={{ margin: 0 }}>Checkout Error</h3>
            <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13.5 }}>{error}</p>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setError('');
                setReloadNonce((n) => n + 1);
              }}
            >
              <IconRefresh size={13} /> {t.retryBtn}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!state) {
    return <CheckoutSkeleton />;
  }

  const rawChannels = state.available_channels || [];
  const channels = lastUsedChannel
    ? [...rawChannels].sort((a, b) => {
        const aMatch = `${a.chain}:${a.asset}` === lastUsedChannel ? 0 : 1;
        const bMatch = `${b.chain}:${b.asset}` === lastUsedChannel ? 0 : 1;
        return aMatch - bMatch;
      })
    : rawChannels;
  const isLocallyExpired =
    (state.status === 'created' || state.status === 'pending') &&
    (state.expires_at ? Date.parse(state.expires_at) <= Date.now() : (state.remaining_seconds || 0) <= 0);
  const isPayable = (state.status === 'created' || state.status === 'pending') && !isLocallyExpired;
  const isCancelled = state.status === 'cancelled';
  const isUnderpaid = state.status === 'underpaid';
  const isExpired = state.status === 'expired' || isLocallyExpired;
  const isConfirming = state.status === 'detected' || state.status === 'confirming';
  const isPaid = state.status === 'paid' || state.status === 'overpaid';
  const isOverpaid = state.status === 'overpaid';
  const stepConfirming = isConfirming || Boolean(walletTxHash);
  const merchantTitle = state.project_name || 'OpenPayGate';
  const networkDisplay = state.chain_name
    ? state.token_standard
      ? `${state.chain_name} (${state.token_standard})`
      : state.chain_name
    : state.chain.toUpperCase();
  const contractTail =
    state.contract_address && state.contract_address.length > 6
      ? `...${state.contract_address.slice(-6)}`
      : state.contract_address || '';
  const progressPct =
    state.required_confirmations > 0
      ? Math.min(100, Math.round((state.confirmations / state.required_confirmations) * 100))
      : 0;
  const activeWalletDetected =
    state.chain_family === 'tron' ? hasTronWallet : state.chain_family === 'solana' ? false : hasEVMWallet;

  const contractDisclosure = state.contract_address ? (
    <CollapsibleSection
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <IconShield size={13} />
          <span>{t.contractSummaryPrefix}</span>
          <code className="mono" style={{ fontWeight: 700, color: 'var(--primary)' }}>{contractTail}</code>
        </span>
      }
      summary={`${state.asset}${state.token_standard ? ` · ${state.token_standard}` : ''}`}
    >
      <div className="copy-field" style={{ background: 'var(--bg)', padding: '10px 12px' }}>
        <div style={{ minWidth: 0 }}>
          <div className="copy-field-label">{t.tokenContract}</div>
          <div className="copy-field-val mono" style={{ fontSize: 11.5 }}>
            {renderContractAddress(state.contract_address)}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <button className="btn btn-secondary btn-sm" onClick={() => copyText('contract', state.contract_address || '')}>
            {copied === 'contract' ? <IconCheck size={14} /> : <IconCopy size={14} />}
            {copied === 'contract' ? t.copied : t.copyContract}
          </button>
          {safeHttpUrl(state.explorer_token_url) && (
            <a href={safeHttpUrl(state.explorer_token_url)} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm" style={{ textDecoration: 'none', padding: '0 8px' }} title={t.verifyExplorer}>
              <IconExternal size={13} />
            </a>
          )}
        </div>
      </div>
      {state.asset === 'USDT0' && (
        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{t.usdt0Hint}</div>
      )}
    </CollapsibleSection>
  ) : null;

  return (
    <div className="checkout-canvas">
      <div className="checkout-shell">
        <div className="checkout-card">
          {/* Header */}
          <div className="checkout-header">
            <div className="checkout-merchant">
              {state.project_name ? (
                <div className="merchant-avatar">{merchantTitle.slice(0, 1).toUpperCase()}</div>
              ) : (
                <IconLogo size={34} />
              )}
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 14.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{merchantTitle}</div>
                <div className="mono" style={{ fontSize: 11.5, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{state.order_id}</div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              {isPayable && (
                <span className="badge badge-neutral mono">
                  <IconClock size={12} />
                  <CountdownText expiresAt={state.expires_at} fallbackSeconds={state.remaining_seconds} active={isPayable} />
                </span>
              )}
              <button
                className="btn btn-ghost btn-sm"
                onClick={toggleLang}
                style={{ padding: '0 8px' }}
              >
                {lang === 'zh' ? 'EN' : '中文'}
              </button>
              <button
                className="btn btn-ghost btn-sm"
                onClick={onToggleTheme}
                aria-label="Toggle theme"
                style={{ padding: '0 7px' }}
              >
                {theme === 'light' ? <IconMoon size={14} /> : <IconSun size={14} />}
              </button>
            </div>
          </div>

          {/* Amount Banner */}
          <div className="checkout-amount-banner">
            <div style={{ minWidth: 0 }}>
              <div className="checkout-fiat">
                {t.fiatLabel} · {state.fiat_amount} {state.fiat_currency}
              </div>
              {state.expected_amount && state.asset ? (
                <>
                  <div className="checkout-crypto mono">
                    {renderAmountWithTail(state.expected_amount)}
                    <span className="checkout-crypto-unit">{state.asset}</span>
                  </div>
                  {isPayable && (
                    <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>
                      {t.exactTailHint}
                    </div>
                  )}
                </>
              ) : (
                <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--muted)', marginTop: 4 }}>
                  {selectingChannel ? t.switchingNet : t.selectNet}
                </div>
              )}
            </div>
            {isPayable && state.expected_amount && (
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => copyText('amount', state.expected_amount)}
              >
                {copied === 'amount' ? <IconCheck size={14} /> : <IconCopy size={14} />}
                {copied === 'amount' ? t.copied : t.copyAmount}
              </button>
            )}
          </div>

          {/* Main Body */}
          <div className="checkout-body">
            {/* Stepper */}
            {!isExpired && !isCancelled && !isUnderpaid && (
              <div className="stepper">
                <div className={`step-item ${stepConfirming || isPaid ? 'done' : 'active'}`}>
                  <div className="step-bar" />
                  <span className="step-label">{t.step1}</span>
                </div>
                <div className={`step-item ${isPaid ? 'done' : stepConfirming ? 'active' : ''}`}>
                  <div className="step-bar" />
                  <span className="step-label">{t.step2}</span>
                </div>
                <div className={`step-item ${isPaid ? 'done' : ''}`}>
                  <div className="step-bar" />
                  <span className="step-label">{t.step3}</span>
                </div>
              </div>
            )}

            {/* Network Selector */}
            {isPayable && (
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginBottom: 8 }}>
                  {t.selectNet}
                </div>
                {channels.length > 0 ? (
                  <div className="channel-pills">
                    {channels.map((c) => {
                      const active = optimisticChannel
                        ? optimisticChannel.chain === c.chain && optimisticChannel.asset === c.asset
                        : state.chain === c.chain && state.asset === c.asset;
                      const isLastUsed = lastUsedChannel === `${c.chain}:${c.asset}` && channels.length > 1;
                      return (
                        <button
                          key={`${c.chain}-${c.asset}`}
                          className={`channel-pill ${active ? 'active' : ''}`}
                          disabled={selectingChannel}
                          onClick={() => selectChannel(c.chain, c.asset)}
                        >
                          <ChainDot chain={c.chain} />
                          <span>{c.label}</span>
                          {isLastUsed && !active && (
                            <span style={{ fontSize: 10, opacity: 0.72 }}>· {t.lastUsed}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="callout callout-warn">
                    <IconAlert size={15} />
                    <span>{t.noWallets}</span>
                  </div>
                )}
              </div>
            )}

            {error && (
              <div className="callout callout-danger">
                <IconAlert size={15} />
                <span>{error}</span>
              </div>
            )}

            {/* Dual Payment Modes */}
            {isPayable && state.receive_address && (
              <div className={selectingChannel ? 'checkout-stage-syncing' : undefined} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="segmented">
                  <button
                    className={payMode === 'transfer' ? 'active' : ''}
                    onClick={() => setPayMode('transfer')}
                  >
                    <IconQr size={15} />
                    <span>{t.modeTransfer}</span>
                  </button>
                  <button
                    className={payMode === 'wallet' ? 'active' : ''}
                    onClick={() => setPayMode('wallet')}
                  >
                    <IconWallet size={15} />
                    <span>{t.modeWallet}</span>
                    {activeWalletDetected && (
                      <span className="badge badge-success" style={{ padding: '1px 6px', fontSize: 10 }}>
                        {t.walletDetected}
                      </span>
                    )}
                  </button>
                </div>

                {payMode === 'transfer' ? (
                  <>
                    <div className="qr-stage">
                      <div className="qr-frame">
                        <QRCodeSVG value={state.receive_address} size={172} />
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 10, textAlign: 'center' }}>
                        {t.scanHint}
                      </div>
                    </div>

                    <div className="copy-field">
                      <div style={{ minWidth: 0 }}>
                        <div className="copy-field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <ChainDot chain={state.chain} />
                          <span>{t.depositAddr} ({networkDisplay})</span>
                        </div>
                        <div className="copy-field-val mono">{state.receive_address}</div>
                      </div>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => copyText('addr', state.receive_address)}
                      >
                        {copied === 'addr' ? <IconCheck size={14} /> : <IconCopy size={14} />}
                        {copied === 'addr' ? t.copied : t.copyAddr}
                      </button>
                    </div>

                    {contractDisclosure}

                    <CollapsibleSection title={t.exchangeToggle}>
                      <div className="callout callout-warn" style={{ flexDirection: 'column', gap: 6, margin: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                          <span style={{ flexShrink: 0, marginTop: 2, display: 'inline-flex' }}>
                            <IconAlert size={15} />
                          </span>
                          <span>
                            {lang === 'zh' ? (
                              <>
                                <strong>{t.wrongAssetWarnPrefix} {networkDisplay} {t.wrongAssetWarnMid} {state.asset}</strong>
                                {contractTail ? <>（{t.wrongAssetWarnTail} <code className="mono">{contractTail}</code>）</> : null}
                                。{t.exchangeWarn}
                              </>
                            ) : (
                              <>
                                <strong>{t.wrongAssetWarnPrefix} {state.asset} {t.wrongAssetWarnMid} {networkDisplay}</strong>
                                {contractTail ? <> ({t.wrongAssetWarnTail} <code className="mono">{contractTail}</code>)</> : null}
                                . {t.exchangeWarn}
                              </>
                            )}
                          </span>
                        </div>
                      </div>
                    </CollapsibleSection>
                  </>
                ) : state.chain_family === 'solana' ? (
                  <div className="qr-stage" style={{ alignItems: 'stretch', gap: 14 }}>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                      {t.solanaPayDesc}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'center' }}>
                      <div className="qr-frame">
                        <QRCodeSVG
                          value={`solana:${state.receive_address}?amount=${encodeURIComponent(state.expected_amount)}&spl-token=${encodeURIComponent(state.contract_address || '')}&label=${encodeURIComponent(merchantTitle)}`}
                          size={172}
                        />
                      </div>
                    </div>
                    <a
                      href={`solana:${state.receive_address}?amount=${encodeURIComponent(state.expected_amount)}&spl-token=${encodeURIComponent(state.contract_address || '')}&label=${encodeURIComponent(merchantTitle)}`}
                      className="btn btn-primary btn-lg"
                      style={{ width: '100%', textDecoration: 'none' }}
                    >
                      <IconWallet size={16} />
                      {t.connectAndPaySolana}
                    </a>
                  </div>
                ) : (
                  <div className="qr-stage" style={{ alignItems: 'stretch', gap: 14 }}>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                      {t.walletDesc}
                    </div>
                    <div className="copy-field" style={{ background: 'var(--surface)' }}>
                      <div style={{ minWidth: 0 }}>
                        <div className="copy-field-label">{networkDisplay} · {state.asset}</div>
                        <div className="copy-field-val mono" style={{ fontSize: 12 }}>
                          {state.receive_address}
                        </div>
                      </div>
                    </div>
                    {contractDisclosure}
                    <button
                      className="btn btn-primary btn-lg"
                      disabled={walletBusy}
                      onClick={payWithWallet}
                      style={{ width: '100%' }}
                    >
                      <IconWallet size={16} />
                      {walletBusy
                        ? t.walletPaying
                        : state.chain_family === 'tron'
                          ? t.connectAndPayTron
                          : t.connectAndPayEVM}
                    </button>
                    {walletErr && (
                      <div className="callout callout-warn" style={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                          <IconAlert size={15} />
                          <span>{walletErr}</span>
                        </span>
                        <button className="btn btn-secondary btn-sm" onClick={() => setPayMode('transfer')}>
                          {t.modeTransfer}
                        </button>
                      </div>
                    )}
                    {walletTxHash && (
                      <div className="callout callout-success" style={{ flexDirection: 'column', gap: 4 }}>
                        <strong>{t.walletBroadcasted}</strong>
                        <span className="mono" style={{ fontSize: 11.5, wordBreak: 'break-all' }}>{walletTxHash}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Connection / Live Listening Status */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 12, color: connMode === 'offline' ? 'var(--danger)' : connMode === 'polling' ? 'var(--warn)' : 'var(--muted)' }}>
                  {connMode === 'live' && (
                    <>
                      <span className="pulse-dot" />
                      <span>{t.listening}</span>
                    </>
                  )}
                  {connMode === 'polling' && (
                    <>
                      <IconRefresh size={13} className="spin" />
                      <span>{t.connPolling}</span>
                    </>
                  )}
                  {connMode === 'offline' && (
                    <>
                      <IconWifiOff size={13} />
                      <span>{t.connOffline}</span>
                      <button className="btn btn-ghost btn-sm" style={{ height: 24, padding: '0 8px' }} onClick={() => setReloadNonce((n) => n + 1)}>
                        {t.retryBtn}
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Confirming State */}
            {isConfirming && (
              <div className="qr-stage" style={{ alignItems: 'stretch', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13.5 }}>
                  <span style={{ fontWeight: 600 }}>{t.confirming}</span>
                  <span className="badge badge-primary mono">
                    {state.confirmations} / {state.required_confirmations}
                  </span>
                </div>
                <div style={{ height: 8, borderRadius: 999, background: 'var(--border)', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${progressPct}%`,
                      height: '100%',
                      background: 'var(--primary)',
                      transition: 'width 0.35s ease',
                    }}
                  />
                </div>
                {state.tx_hash && (
                  <div className="mono" style={{ fontSize: 12, color: 'var(--muted)', wordBreak: 'break-all' }}>
                    Tx: {state.tx_hash}
                  </div>
                )}
                {safeHttpUrl(state.explorer_tx_url) && (
                  <a
                    href={safeHttpUrl(state.explorer_tx_url)}
                    target="_blank"
                    rel="noreferrer"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12.5, fontWeight: 500 }}
                  >
                    {t.viewExplorer} <IconExternal size={13} />
                  </a>
                )}
              </div>
            )}

            {/* Paid / Overpaid State */}
            {isPaid && (
              <div className="qr-stage" style={{ gap: 10, padding: '26px 20px', textAlign: 'center' }}>
                <div
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: '999px',
                    background: 'var(--success-soft)',
                    color: 'var(--success)',
                    border: '1px solid var(--success-border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <IconCheck size={24} />
                </div>
                <div style={{ fontSize: 17, fontWeight: 700 }}>{t.paidTitle}</div>
                <div style={{ fontSize: 13, color: 'var(--muted)' }}>{t.paidSub}</div>
                {isOverpaid && state.paid_amount && (
                  <div className="callout callout-success" style={{ width: '100%', justifyContent: 'center', fontSize: 12 }}>
                    <span>
                      {lang === 'zh' ? (
                        <>
                          {t.overpaidNote}（<strong className="mono">{state.paid_amount} {state.asset}</strong>）
                        </>
                      ) : (
                        <>
                          {t.overpaidNote} (<strong className="mono">{state.paid_amount} {state.asset}</strong>)
                        </>
                      )}
                    </span>
                  </div>
                )}
                {safeHttpUrl(state.explorer_tx_url) && (
                  <a
                    href={safeHttpUrl(state.explorer_tx_url)}
                    target="_blank"
                    rel="noreferrer"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12.5 }}
                  >
                    {t.viewExplorer} <IconExternal size={13} />
                  </a>
                )}
                {safeHttpUrl(state.redirect_url) && (
                  <a href={safeHttpUrl(state.redirect_url)} className="btn btn-primary btn-lg" style={{ marginTop: 6, width: '100%', textDecoration: 'none' }}>
                    {t.returnMerchant}
                  </a>
                )}
              </div>
            )}

            {/* Underpaid State */}
            {isUnderpaid && (
              <div className="callout callout-warn" style={{ flexDirection: 'column', gap: 6, padding: 16 }}>
                <strong style={{ fontSize: 14 }}>{t.underpaidTitle}</strong>
                <span>{t.underpaidHint}</span>
                {state.paid_amount && (
                  <div className="mono" style={{ fontSize: 12, marginTop: 4 }}>
                    {lang === 'zh' ? '已收到' : 'Received'}: <strong>{state.paid_amount} {state.asset}</strong> / {lang === 'zh' ? '应付' : 'Expected'}: <strong>{state.expected_amount} {state.asset}</strong>
                  </div>
                )}
              </div>
            )}

            {/* Expired State */}
            {isExpired && (
              <div className="callout callout-danger" style={{ flexDirection: 'column', gap: 6, padding: 16 }}>
                <strong style={{ fontSize: 14 }}>{t.expiredTitle}</strong>
                <span>{t.expiredHint}</span>
              </div>
            )}

            {/* Cancelled State */}
            {isCancelled && (
              <div className="callout callout-danger" style={{ flexDirection: 'column', gap: 6, padding: 16 }}>
                <strong style={{ fontSize: 14 }}>{t.cancelledTitle}</strong>
                <span>{t.cancelledHint}</span>
              </div>
            )}
          </div>
        </div>

        {demoMode && (
          <Suspense fallback={null}>
            <DemoCheckoutPanel
              orderId={state.order_id}
              checkoutToken={token}
              orderStatus={state.status}
              lang={lang}
            />
          </Suspense>
        )}

        <div className="checkout-footer">
          <IconLogo size={16} />
          <span>{t.trustFooter}</span>
        </div>
      </div>
    </div>
  );
}
