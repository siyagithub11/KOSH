import type { SVGProps } from 'react';

const base = { width: 18, height: 18, viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };

export const Logo = ({ size = 30 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true">
    <rect x="2" y="2" width="32" height="32" rx="9" fill="var(--action)" />
    <path d="M11 11v14M11 18l9-7M14 16l7 9" stroke="var(--action-ink)" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
export const Eye = (p: SVGProps<SVGSVGElement>) => (<svg {...base} {...p}><path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z" /><circle cx="10" cy="10" r="2.5" /></svg>);
export const Lock = (p: SVGProps<SVGSVGElement>) => (<svg {...base} {...p}><rect x="4" y="9" width="12" height="8" rx="2" /><path d="M7 9V6.5a3 3 0 016 0V9" /></svg>);
export const Warn = (p: SVGProps<SVGSVGElement>) => (<svg {...base} {...p}><path d="M10 3l8 14H2z" /><path d="M10 8v4M10 14.5v.5" /></svg>);
export const Clock = (p: SVGProps<SVGSVGElement>) => (<svg {...base} {...p}><circle cx="10" cy="10" r="7" /><path d="M10 6v4l3 2" /></svg>);
export const Check = (p: SVGProps<SVGSVGElement>) => (<svg {...base} width={14} height={14} {...p}><path d="M4 10.5l3.5 3.5L16 5.5" /></svg>);
export const Info = (p: SVGProps<SVGSVGElement>) => (<svg {...base} {...p}><circle cx="10" cy="10" r="7" /><path d="M10 9v5M10 6.5v.5" /></svg>);
export const Pause = (p: SVGProps<SVGSVGElement>) => (<svg {...base} width={14} height={14} {...p}><path d="M7 5v10M13 5v10" /></svg>);
export const Dot = (p: SVGProps<SVGSVGElement>) => (<svg {...base} width={14} height={14} {...p}><circle cx="10" cy="10" r="5" /></svg>);
