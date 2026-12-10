import React from 'react';

type IconProps = { size?: number; className?: string };

const svg = (size: number, body: React.ReactNode) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {body}
  </svg>
);

export const IconLogo = ({ size = 22, className }: IconProps) => {
  const uid = React.useId().replace(/:/g, '');
  const bgId = `opg-bg-${uid}`;
  const maskId = `opg-mask-${uid}`;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} style={{ flexShrink: 0, display: 'inline-block' }} aria-hidden="true">
      <defs>
        <linearGradient id={bgId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#4F46E5" />
          <stop offset="100%" stopColor="#312E81" />
        </linearGradient>
        <mask id={maskId}>
          <rect width="24" height="24" fill="#FFFFFF" />
          <polygon points="4.31,15.82 19.69,7.48 19.69,10.44 4.31,18.77" fill="#4A4A4A" />
        </mask>
      </defs>
      <rect width="24" height="24" rx="6" fill={`url(#${bgId})`} />
      <g mask={`url(#${maskId})`} fill="#FFFFFF">
        <polygon points="7.41,5.58 9.98,4.18 9.98,18.71 7.41,20.11" />
        <polygon points="10.59,3.89 16.59,7.14 16.59,15.13 14.02,16.52 14.02,8.53 10.59,6.68" />
      </g>
      <polygon points="4.78,16.17 19.22,8.35 19.22,10.08 4.78,17.91" fill="#FFFFFF" fillOpacity="0.96" />
    </svg>
  );
};

export const IconOverview = ({ size = 16 }: IconProps) => svg(size, <><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>);
export const IconFolder = ({ size = 16 }: IconProps) => svg(size, <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />);
export const IconWallet = ({ size = 16 }: IconProps) => svg(size, <><path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" /><path d="M21 12a2 2 0 0 0-2-2h-5a2 2 0 0 0 0 4h5a2 2 0 0 0 2-2z" /></>);
export const IconReceipt = ({ size = 16 }: IconProps) => svg(size, <><path d="M4 3v18l3-2 2.5 2 2.5-2 2.5 2 2.5-2 3 2V3l-3 2-2.5-2-2.5 2-2.5-2-2.5 2L4 3z" /><path d="M8 9h8M8 13h6" /></>);
export const IconAlert = ({ size = 16 }: IconProps) => svg(size, <><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></>);
export const IconWebhook = ({ size = 16 }: IconProps) => svg(size, <><path d="M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2" /><path d="m6 17 3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 1 1 6.89-4.06" /><path d="m12 6 3.13 5.73C15.66 12.7 16.9 13 18 13a4 4 0 0 1 0 8" /></>);
export const IconCopy = ({ size = 15 }: IconProps) => svg(size, <><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>);
export const IconCheck = ({ size = 15 }: IconProps) => svg(size, <polyline points="20 6 9 17 4 12" />);
export const IconQr = ({ size = 16 }: IconProps) => svg(size, <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3h-3zM20 14v3h-3M14 20h7" /></>);
export const IconShield = ({ size = 15 }: IconProps) => svg(size, <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></>);
export const IconRefresh = ({ size = 15 }: IconProps) => svg(size, <><path d="M21 12a9 9 0 1 1-2.64-6.36" /><polyline points="21 3 21 9 15 9" /></>);
export const IconDownload = ({ size = 15 }: IconProps) => svg(size, <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></>);
export const IconPlus = ({ size = 15 }: IconProps) => svg(size, <><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></>);
export const IconExternal = ({ size = 14 }: IconProps) => svg(size, <><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" /></>);
export const IconSun = ({ size = 15 }: IconProps) => svg(size, <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></>);
export const IconMoon = ({ size = 15 }: IconProps) => svg(size, <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />);
export const IconLogOut = ({ size = 15 }: IconProps) => svg(size, <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></>);
export const IconClose = ({ size = 16 }: IconProps) => svg(size, <><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></>);
export const IconClock = ({ size = 14 }: IconProps) => svg(size, <><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></>);
export const IconSearch = ({ size = 15 }: IconProps) => svg(size, <><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></>);
export const IconChevronDown = ({ size = 14 }: IconProps) => svg(size, <polyline points="6 9 12 15 18 9" />);
export const IconChevronRight = ({ size = 14 }: IconProps) => svg(size, <polyline points="9 18 15 12 9 6" />);
export const IconUndo = ({ size = 14 }: IconProps) => svg(size, <><path d="M3 7v6h6" /><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" /></>);
export const IconCommand = ({ size = 14 }: IconProps) => svg(size, <path d="M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z" />);
export const IconSparkles = ({ size = 15 }: IconProps) => svg(size, <><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3z" /></>);
export const IconWifiOff = ({ size = 14 }: IconProps) => svg(size, <><line x1="2" y1="2" x2="22" y2="22" /><path d="M8.5 16.5a5 5 0 0 1 7 0" /><path d="M2 8.82a15 15 0 0 1 4.17-2.65" /><path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76" /><path d="M16.85 11.25a10 10 0 0 1 2.22 1.68" /><path d="M5 13a10 10 0 0 1 5.24-2.76" /><line x1="12" y1="20" x2="12.01" y2="20" /></>);

export const CHAIN_COLORS: Record<string, string> = {
  tron: '#eb0029', solana: '#9945ff', bsc: '#f0b90b',
  base: '#0052ff', ethereum: '#627eea', polygon: '#8247e5', arbitrum: '#28a0f0',
};

export function ChainDot({ chain }: { chain: string }) {
  return (
    <span
      style={{
        display: 'inline-block', width: 8, height: 8, borderRadius: '999px',
        background: CHAIN_COLORS[chain?.toLowerCase()] || '#6366f1', flexShrink: 0,
      }}
    />
  );
}
