/**
 * Fabrication des QR à imprimer : une carte par table (QR + numéro de la table lisible de loin + logo Yuno officiel).
 * Trois livraisons : feuille A4 prête à découper (PDF, 6 par page), une page A4 par table (PDF, grand QR), un dossier
 * zippé de PNG (un par table). Le logo est le PNG officiel `public/yuno-wordmark-dark.png`, jamais le nom composé en texte.
 * Les règles (adresse, noms de fichier, découpage) sont pures et testées ; le dessin ne dépend que de jspdf / canvas.
 */
import QRCode from 'qrcode';
import { zipSync } from 'fflate';
import { publicUrl } from '@/lib/native';

export interface QrCard {
  tableId: string;
  /** Numéro lisible de la table (« 12 », « U1 »). */
  label: string;
  zoneId: string | null;
  token: string;
  /** Nom de la catégorie (« VIP »), si connu. */
  category?: string | null;
}

/** Adresse que le QR ouvre : toujours le domaine public (jamais localhost ni l'origine de l'app native). */
export function qrAddress(token: string): string {
  return publicUrl(`/q/${token}`);
}

/** Lecture tolérante de `vip_table_qr_ensure`. */
export function parseQrCards(raw: unknown, categories: Record<string, string> = {}): QrCard[] {
  if (!Array.isArray(raw)) return [];
  const out: QrCard[] = [];
  for (const r of raw) {
    const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    if (typeof o.table_id !== 'string' || typeof o.token !== 'string' || !/^[0-9a-f]{24}$/.test(o.token)) continue;
    const zone = typeof o.zone_id === 'string' && o.zone_id ? o.zone_id : null;
    out.push({
      tableId: o.table_id,
      label: typeof o.label === 'string' && o.label.trim() ? o.label.trim() : o.table_id.slice(0, 4),
      zoneId: zone,
      token: o.token,
      category: zone ? categories[zone] ?? null : null,
    });
  }
  return out;
}

/** Nom de fichier sûr : « Table U1 / bar » → « table-u1-bar ». */
export function fileSlug(label: string): string {
  const s = label.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s || 'table';
}

/** Noms de fichiers uniques (deux tables peuvent porter le même numéro dans deux zones). */
export function uniqueNames(labels: string[], ext: string): string[] {
  const seen = new Map<string, number>();
  return labels.map((l) => {
    const base = `table-${fileSlug(l)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return `${base}${n > 1 ? `-${n}` : ''}.${ext}`;
  });
}

/** Découpe en pages de `size` cartes (6 par feuille A4). */
export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Numéro de table → taille de police : un « 12 » se lit de loin, un « VIP-Terrasse 3 » se réduit pour tenir. */
export function labelFontSize(label: string, base: number): number {
  const n = [...label].length;
  if (n <= 3) return base;
  if (n <= 6) return Math.round(base * 0.72);
  return Math.max(Math.round(base * 0.45), Math.round((base * 3) / n));
}

export const SHEET = { cols: 2, rows: 3, cardW: 95, cardH: 88, marginX: 10, marginY: 16.5 } as const;

/** Les textes imprimés : le même sur chaque carte, dans les trois langues (une table est regardée par tout le monde). */
export const PRINT_TEXT = { caption: 'TABLE · MESA', scan: 'Scannez · Scan · Escanea', hint: 'la carte · the menu · la carta' } as const;

// ── Dessin ───────────────────────────────────────────────────────────────────────────────────────────────────────
export async function qrDataUrl(token: string, px = 720): Promise<string> {
  return QRCode.toDataURL(qrAddress(token), { errorCorrectionLevel: 'M', margin: 1, width: px, color: { dark: '#000000', light: '#FFFFFF' } });
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image'));
    img.src = src;
  });
}

const WORDMARK_SRC = '/yuno-wordmark-dark.png';
const WORDMARK_RATIO = 856 / 290;

/** Le logo officiel posé sur fond blanc, en JPEG : un PDF de 6 QR pèse quelques dizaines de ko, pas des mégaoctets de PNG brut. */
async function wordmarkDataUrl(): Promise<string> {
  const img = await loadImage(WORDMARK_SRC);
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0);
  return c.toDataURL('image/jpeg', 0.95);
}

/** Matrice du QR (vrai = module noir) : dessinée en vecteur dans les PDF, nette à toute taille et sans poids d'image. */
export function qrMatrix(token: string): boolean[][] {
  const q = QRCode.create(qrAddress(token), { errorCorrectionLevel: 'M' });
  const n = q.modules.size;
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => !!q.modules.get(r, c)));
}

/** Une carte en PNG (1000 × 1200 px) : logo, QR, numéro de la table. */
export async function cardPng(card: QrCard, host: string | null): Promise<Blob> {
  const W = 1000; const H = 1200;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, W, H);
  const [logo, qr] = await Promise.all([loadImage(WORDMARK_SRC), loadImage(await qrDataUrl(card.token, 760))]);
  const lh = 96; const lw = lh * WORDMARK_RATIO;
  ctx.drawImage(logo, (W - lw) / 2, 70, lw, lh);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qr, (W - 700) / 2, 230, 700, 700);
  ctx.imageSmoothingEnabled = true;
  ctx.fillStyle = '#6A6A6E'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.font = '600 32px Helvetica, Arial, sans-serif';
  ctx.fillText(PRINT_TEXT.caption, W / 2, 990);
  ctx.fillStyle = '#0A0A0A';
  ctx.font = `800 ${labelFontSize(card.label, 190)}px Helvetica, Arial, sans-serif`;
  ctx.fillText(card.label, W / 2, 1130);
  if (host) { ctx.fillStyle = '#9A9AA0'; ctx.font = '500 28px Helvetica, Arial, sans-serif'; ctx.fillText(host, W / 2, 1176); }
  return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));
}

/** Dossier zippé : un PNG par table. */
export async function zipOfPngs(cards: QrCard[], host: string | null): Promise<Blob> {
  const names = uniqueNames(cards.map((c) => c.label), 'png');
  const files: Record<string, Uint8Array> = {};
  for (let i = 0; i < cards.length; i++) {
    const blob = await cardPng(cards[i], host);
    files[names[i]] = new Uint8Array(await blob.arrayBuffer());
  }
  const zipped = zipSync(files, { level: 0 });
  return new Blob([zipped as BlobPart], { type: 'application/zip' });
}

type Pdf = import('jspdf').jsPDF;

function drawCard(pdf: Pdf, card: QrCard, logo: string, x: number, y: number, w: number, h: number, host: string | null) {
  const lh = h * 0.08; const lw = lh * WORDMARK_RATIO;
  pdf.addImage(logo, 'JPEG', x + (w - lw) / 2, y + h * 0.07, lw, lh, 'yuno-wordmark');
  const q = Math.min(w * 0.56, h * 0.56);
  const m = qrMatrix(card.token);
  const quiet = 2; // zone de silence, en modules
  const cell = q / (m.length + quiet * 2);
  pdf.setFillColor(0, 0, 0);
  for (let r = 0; r < m.length; r++) for (let c = 0; c < m.length; c++) if (m[r][c]) pdf.rect(x + (w - q) / 2 + (c + quiet) * cell, y + h * 0.2 + (r + quiet) * cell, cell + 0.02, cell + 0.02, 'F');
  pdf.setTextColor(106, 106, 110); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(h * 0.085);
  pdf.text(PRINT_TEXT.caption, x + w / 2, y + h * 0.2 + q + h * 0.075, { align: 'center' });
  pdf.setTextColor(10, 10, 10); pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(labelFontSize(card.label, h * 0.42));
  pdf.text(card.label, x + w / 2, y + h * 0.2 + q + h * 0.19, { align: 'center' });
  const sub = [card.category, host].filter(Boolean).join(' · ');
  if (sub) { pdf.setTextColor(150, 150, 156); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(h * 0.07); pdf.text(sub, x + w / 2, y + h - h * 0.045, { align: 'center', maxWidth: w - 6 }); }
}

/** Feuille A4 prête à découper : 6 cartes par page, traits de coupe en pointillés. */
export async function sheetPdf(cards: QrCard[], host: string | null): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  const logo = await wordmarkDataUrl();
  const per = SHEET.cols * SHEET.rows;
  const pages = chunk(cards, per);
  for (let p = 0; p < pages.length; p++) {
    if (p > 0) pdf.addPage();
    pdf.setDrawColor(170, 170, 175); pdf.setLineWidth(0.2); pdf.setLineDashPattern([1.5, 1.5], 0);
    for (let c = 0; c <= SHEET.cols; c++) pdf.line(SHEET.marginX + c * SHEET.cardW, SHEET.marginY - 4, SHEET.marginX + c * SHEET.cardW, SHEET.marginY + SHEET.rows * SHEET.cardH + 4);
    for (let r = 0; r <= SHEET.rows; r++) pdf.line(SHEET.marginX - 4, SHEET.marginY + r * SHEET.cardH, SHEET.marginX + SHEET.cols * SHEET.cardW + 4, SHEET.marginY + r * SHEET.cardH);
    pdf.setLineDashPattern([], 0);
    for (let i = 0; i < pages[p].length; i++) {
      const col = i % SHEET.cols; const row = Math.floor(i / SHEET.cols);
      const card = pages[p][i];
      drawCard(pdf, card, logo, SHEET.marginX + col * SHEET.cardW, SHEET.marginY + row * SHEET.cardH, SHEET.cardW, SHEET.cardH, host);
    }
  }
  return pdf.output('blob');
}

/** Une page A4 par table : grand QR, pour un chevalet ou un cadre. */
export async function pagesPdf(cards: QrCard[], host: string | null): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  const logo = await wordmarkDataUrl();
  for (let i = 0; i < cards.length; i++) {
    if (i > 0) pdf.addPage();
    drawCard(pdf, cards[i], logo, 15, 20, 180, 257, host);
    pdf.setTextColor(106, 106, 110); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(13);
    pdf.text(`${PRINT_TEXT.scan} - ${PRINT_TEXT.hint}`, 105, 282, { align: 'center' });
  }
  return pdf.output('blob');
}
