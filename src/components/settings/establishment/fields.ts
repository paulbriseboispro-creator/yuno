import type { TablesUpdate } from '@/integrations/supabase/types';

// « Mon établissement » (club) et « Mon organisation » (organisateur) : les
// règles pures de la page commune à deux sous-pages (V1 Console, R3).
//
//   Profil public                    → ce que les clients voient
//   Adresse et informations légales  → l'adresse, la société, la TVA, les factures
//
// Chaque sous-page a son propre bouton « Enregistrer » et sa propre garde
// « modifications non enregistrées » : ce module dit quel champ va où, ce qu'on
// écrit en base pour chacune, et quand un profil public est « rempli ».

/** Les deux sous-pages, adressables par `?tab=` (useTabParam). */
export const ESTABLISHMENT_TABS = ['public', 'legal'] as const;
export type EstablishmentTab = (typeof ESTABLISHMENT_TABS)[number];

/** Longueur maximale d'une description de club saisie dans la Console. */
export const DESCRIPTION_MAX = 500;

/**
 * Une description trop longue n'est JAMAIS coupée : l'enregistrement est refusé
 * tant que le texte modifié dépasse la limite. Un texte déjà plus long en base
 * (écrit avant la limite, ou par l'API) passe tant qu'on n'y touche pas.
 */
export function descriptionBlocksSave(next: string, saved: string, max = DESCRIPTION_MAX): boolean {
  return next.length > max && next !== saved;
}

/** Extrait court d'une description (page club, SEO) : jamais coupé au milieu d'un mot si on peut l'éviter. */
export function descriptionExcerpt(text: string | null | undefined, max = 140): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  const base = lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${base.replace(/[\s,.;:!?-]+$/, '')}…`;
}

const blankToNull = (v: string | null | undefined): string | null => {
  const s = (v ?? '').trim();
  return s ? s : null;
};

// ─── Format de la page client (bannière + logo) ──────────────────────────────
// Lu dans la vraie page, jamais déduit : VenuePage.tsx (« Hero image —
// full-bleed 4:3 », aspectRatio '4/3', object-cover, objectPosition du point
// focal ; logo 92 px, borderRadius 14, bord 3 px, marginTop -62) et
// OrganizerPublicProfile.tsx (mêmes valeurs, sans point focal). Un seul rendu,
// sans variante ordinateur : la page client est pleine largeur partout.
export const CLIENT_COVER_RATIO = '4 / 3';
export const CLIENT_COVER_GRADIENT = 'linear-gradient(to top, rgba(10,10,10,0.97) 0%, rgba(10,10,10,0.05) 45%, rgba(10,10,10,0.50) 100%)';
export const CLIENT_LOGO = { size: 92, radius: 14, overlap: 62 } as const;

/** `object-position` de la bannière, identique à la page client (centre sans point focal). */
export function coverObjectPosition(p?: { x: number; y: number } | null): string {
  return p ? `${p.x}% ${p.y}%` : 'center';
}

// ─── Club ─────────────────────────────────────────────────────────────────────

export interface CoverPoint { x: number; y: number }

/** Sous-page « Profil public » d'un club. */
export interface VenuePublicForm {
  name: string;
  logoUrl: string;
  coverUrl: string;
  coverPosition: CoverPoint;
  description: string;
  musicGenre: string;
  /** '' = aucun âge minimum affiché. */
  minAge: number | '';
  instagramUrl: string;
  facebookUrl: string;
  tiktokUrl: string;
  twitterUrl: string;
  whatsappNumber: string;
}

/** Sous-page « Adresse et informations légales » d'un club. */
export interface VenueLegalForm {
  address: string;
  city: string;
  legalName: string;
  siret: string;
  vatNumber: string;
  legalAddress: string;
  invoicePrefix: string;
}

/** Ligne `venues` telle que la page la lit (liste explicite, jamais `*`). */
export interface VenueRow {
  name?: string | null;
  logo_url?: string | null;
  cover_url?: string | null;
  cover_position?: unknown;
  description?: string | null;
  music_genre?: string | null;
  min_age?: number | null;
  instagram_url?: string | null;
  facebook_url?: string | null;
  tiktok_url?: string | null;
  twitter_url?: string | null;
  whatsapp_number?: string | null;
  address?: string | null;
  city?: string | null;
  legal_name?: string | null;
  siret?: string | null;
  vat_number?: string | null;
  legal_address?: string | null;
}

function readCoverPoint(raw: unknown): CoverPoint {
  if (raw && typeof raw === 'object') {
    const p = raw as { x?: unknown; y?: unknown };
    const x = Number(p.x);
    const y = Number(p.y);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      return { x: Math.max(0, Math.min(100, x)), y: Math.max(0, Math.min(100, y)) };
    }
  }
  return { x: 50, y: 50 };
}

/** Découpe une ligne `venues` en ses deux sous-pages. `invoicePrefix` vient de la RPC privée (repli FAC). */
export function splitVenueRow(row: VenueRow, invoicePrefix?: string | null): { pub: VenuePublicForm; legal: VenueLegalForm } {
  return {
    pub: {
      name: row.name ?? '',
      logoUrl: row.logo_url ?? '',
      coverUrl: row.cover_url ?? '',
      coverPosition: readCoverPoint(row.cover_position),
      description: row.description ?? '',
      musicGenre: row.music_genre ?? '',
      minAge: typeof row.min_age === 'number' && row.min_age > 0 ? row.min_age : '',
      instagramUrl: row.instagram_url ?? '',
      facebookUrl: row.facebook_url ?? '',
      tiktokUrl: row.tiktok_url ?? '',
      twitterUrl: row.twitter_url ?? '',
      whatsappNumber: row.whatsapp_number ?? '',
    },
    legal: {
      address: row.address ?? '',
      city: row.city ?? '',
      legalName: row.legal_name ?? '',
      siret: row.siret ?? '',
      vatNumber: row.vat_number ?? '',
      legalAddress: row.legal_address ?? '',
      invoicePrefix: (invoicePrefix ?? '').trim() || 'FAC',
    },
  };
}

/**
 * Ce que « Enregistrer » écrit pour le profil public d'un club. Le nom n'est
 * écrit que s'il a changé (un UPDATE OF name réveille le verrou de 30 jours et
 * la régénération du lien public). `short_description` n'est plus jamais écrit :
 * une seule description depuis la V1 Console (la colonne reste, inutilisée).
 */
export function venuePublicPayload(form: VenuePublicForm, savedName: string): TablesUpdate<'venues'> {
  const out: TablesUpdate<'venues'> = {
    logo_url: blankToNull(form.logoUrl),
    cover_url: blankToNull(form.coverUrl),
    cover_position: { x: Math.round(form.coverPosition.x), y: Math.round(form.coverPosition.y) },
    description: blankToNull(form.description),
    music_genre: blankToNull(form.musicGenre),
    min_age: form.minAge === '' ? null : Number(form.minAge),
    instagram_url: blankToNull(form.instagramUrl),
    facebook_url: blankToNull(form.facebookUrl),
    tiktok_url: blankToNull(form.tiktokUrl),
    twitter_url: blankToNull(form.twitterUrl),
    whatsapp_number: blankToNull(form.whatsappNumber),
  };
  const name = form.name.trim();
  if (name && name !== savedName.trim()) out.name = name;
  return out;
}

/** Ce que « Enregistrer » écrit pour l'adresse et la société d'un club (coordonnées issues du géocodage). */
export function venueLegalPayload(
  form: VenueLegalForm,
  coords: { lat: number | null; lng: number | null },
): TablesUpdate<'venues'> {
  return {
    address: form.address.trim(),
    city: form.city.trim(),
    latitude: coords.lat,
    longitude: coords.lng,
    legal_name: blankToNull(form.legalName),
    siret: blankToNull(form.siret),
    vat_number: blankToNull(form.vatNumber),
    legal_address: blankToNull(form.legalAddress),
    invoice_prefix: form.invoicePrefix.trim().toUpperCase() || 'FAC',
  };
}

// ─── Organisateur ─────────────────────────────────────────────────────────────

export type OrgVatRegime = '' | 'subject' | 'franchise' | 'exempt_association';

/** Sous-page « Profil public » d'un organisateur. */
export interface OrgPublicForm {
  displayName: string;
  avatarUrl: string;
  coverUrl: string;
  bio: string;
  instagramUrl: string;
  websiteUrl: string;
  isPublic: boolean;
  /** Pilier boissons en pause : champ masqué mais conservé tel quel. */
  canSellAlcohol: boolean;
  canSellAlcoholConfirmedAt: string | null;
}

/** Sous-page « Adresse et informations légales » d'un organisateur. */
export interface OrgLegalForm {
  city: string;
  legalName: string;
  legalAddress: string;
  siret: string;
  rnaNumber: string;
  vatNumber: string;
  vatRegime: OrgVatRegime;
  billingEmail: string;
}

/** Colonnes légales : lues et écrites seulement si `get_organizer_legal_identity` a répondu. */
export const ORG_LEGAL_COLUMNS = ['legal_name', 'legal_address', 'siret', 'vat_number', 'rna_number', 'vat_regime', 'billing_email'] as const;

/** N° RNA nettoyé (W + 9 chiffres), '' si vide. */
export function normalizeRna(v: string | null | undefined): string {
  return (v ?? '').replace(/\s+/g, '').toUpperCase();
}

/** Un N° RNA saisi est-il valide ? Vide = valide (facultatif). */
export function isValidRna(v: string | null | undefined): boolean {
  const rna = normalizeRna(v);
  return !rna || /^W\d{9}$/.test(rna);
}

/** Ce que « Enregistrer » écrit pour le profil public d'un organisateur (`now` pour l'attestation alcool). */
export function orgPublicPayload(form: OrgPublicForm, now: string): TablesUpdate<'organizer_profiles'> {
  return {
    display_name: form.displayName.trim(),
    bio: blankToNull(form.bio),
    avatar_url: blankToNull(form.avatarUrl),
    cover_url: blankToNull(form.coverUrl),
    instagram_url: blankToNull(form.instagramUrl),
    website_url: blankToNull(form.websiteUrl),
    is_public: form.isPublic,
    can_sell_alcohol: form.canSellAlcohol,
    // Date d'attestation posée au premier allumage, gardée tant que c'est allumé, effacée sinon.
    can_sell_alcohol_confirmed_at: form.canSellAlcohol ? (form.canSellAlcoholConfirmedAt ?? now) : null,
  };
}

/**
 * Ce que « Enregistrer » écrit pour l'adresse et la société d'un organisateur.
 * Sans lecture réussie de l'identité légale, seules les colonnes non légales
 * partent : des champs restés vides effaceraient les vraies valeurs.
 */
export function orgLegalPayload(form: OrgLegalForm, legalLoaded: boolean): TablesUpdate<'organizer_profiles'> {
  const all: TablesUpdate<'organizer_profiles'> = {
    city: blankToNull(form.city),
    legal_name: blankToNull(form.legalName),
    legal_address: blankToNull(form.legalAddress),
    siret: blankToNull(form.siret),
    vat_number: blankToNull(form.vatNumber),
    rna_number: normalizeRna(form.rnaNumber) || null,
    vat_regime: form.vatRegime || null,
    billing_email: blankToNull(form.billingEmail),
  };
  if (legalLoaded) return all;
  const kept: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(all)) {
    if (!(ORG_LEGAL_COLUMNS as readonly string[]).includes(k)) kept[k] = v;
  }
  return kept as TablesUpdate<'organizer_profiles'>;
}

// ─── Profil public « rempli » (étape 1 de la frise) ───────────────────────────

/**
 * Le profil public est rempli quand le client y voit un logo, une bannière, une
 * ville et une description : c'est ce que la frise demande (maquette R2). Lu
 * sur les valeurs ENREGISTRÉES, jamais sur une saisie en cours.
 */
export function isPublicProfileComplete(p: { logoUrl: string; coverUrl: string; city: string; description: string }): boolean {
  return Boolean(p.logoUrl.trim() && p.coverUrl.trim() && p.city.trim() && p.description.trim());
}
