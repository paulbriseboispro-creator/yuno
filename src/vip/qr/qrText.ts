/** Petit gabarit `{n}` des textes de la page du QR (les textes vivent dans `vip/modules/qr.ts`, clés `vip.qr.*`). */
export type QrT = (key: string, vars?: Record<string, string | number>) => string;

export function makeQrT(t: (key: string) => string): QrT {
  return (key, vars) => {
    const raw = t(`vip.qr.${key}`);
    return vars ? raw.replace(/\{(\w+)\}/g, (_, k: string) => (k in vars ? String(vars[k]) : `{${k}}`)) : raw;
  };
}
