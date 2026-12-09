import type { CSSProperties } from 'react';

export const INK = (a: number) => `rgb(var(--ink)/${a})`;
export const CARD: CSSProperties = { background: 'var(--sf-0a0a0c)', border: `1px solid ${INK(0.085)}` };
export const RED_TEXT = 'var(--acc-ff5c63)';
export const AMBER_TEXT = 'var(--acc-fbbf24)';
