/**
 * TrackedLinksManager — reusable per-channel tracked-links panel.
 *
 * Lets an owner / organizer / promoter create named links (instagram, tiktok,
 * newsletter, flyer-paris…) pointing to an event, venue or organizer profile,
 * then see clicks + conversions + attributed revenue per link.
 *
 * Used across the Owner, Organizer and Promoter surfaces. Pro dark design
 * system (docs/DESIGN_SYSTEM.md).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Pencil, Plus, Check, Trash2, ExternalLink } from 'lucide-react';
import { PartnerLinkDialog, type PartnerLinkRow } from './PartnerLinkDialog';
import { PartnerLinksPanel, type PartnerStatsRow } from './PartnerLinksPanel';
import { isPartnerRole } from '@/lib/partnerLinks';
import { toPartnerLanguage } from '@/lib/partnerLinkWords';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useLanguage } from '@/contexts/LanguageContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EngagedVisits } from './EngagedVisits';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';

export type TrackedOwnerKind = 'venue' | 'organizer' | 'promoter' | 'dj';
export type TrackedTargetKind = 'event' | 'venue' | 'organizer' | 'guestlist';

interface TrackedLinksManagerProps {
  /** Onglet ouvert d'office (page d'une soirée partagée, outil « Partenaires »). */
  initialTab?: 'channels' | 'partners';
  ownerKind: TrackedOwnerKind;
  /** venue text id — required when ownerKind === 'venue' */
  venueId?: string | null;
  /** auth user id — required when ownerKind === 'organizer' */
  organizerUserId?: string | null;
  /** promoters.id — required when ownerKind === 'promoter' */
  promoterId?: string | null;
  /** djs.id — required when ownerKind === 'dj' */
  djId?: string | null;
  /** what the created links point to */
  targetKind: TrackedTargetKind;
  /** required when targetKind === 'event' */
  eventId?: string | null;
  /** required when targetKind === 'venue' */
  targetVenueId?: string | null;
  /** guest_lists.id — required when targetKind === 'guestlist' */
  guestListId?: string | null;
  /** Titre de la soirée : propose le code des liens partenaires et remplit le message. */
  eventTitle?: string | null;
}

type PartnerMeta = Omit<PartnerLinkRow, 'id' | 'code'>;

interface LinkRow {
  id: string;
  code: string;
  label: string;
  target_kind: string;
  event_id: string | null;
  is_active: boolean;
  created_at: string;
  clicks: number;
  conversions: number;
  /** NULL pour un membre d'équipe qui ne voit pas l'argent (get_tracked_link_stats). */
  revenue: number | null;
  /** Personnes arrivées sur la page de la soirée par ce lien et restées ≥ 3 s.
   *  NULL hors lien de soirée (la page d'arrivée ne se mesure pas ainsi). */
  engaged_visits?: number | null;
}

const CHANNEL_PRESETS = ['instagram', 'tiktok', 'newsletter', 'facebook', 'whatsapp', 'flyer', 'snapchat'];
/** Nom affiché d'un canal semé (le libellé stocké reste en minuscules : il sert de clé). */
const CHANNEL_NAMES: Record<string, string> = {
  instagram: 'Instagram', tiktok: 'TikTok', newsletter: 'Newsletter', facebook: 'Facebook',
  whatsapp: 'WhatsApp', flyer: 'Flyer', snapchat: 'Snapchat',
};

/**
 * Origine PUBLIQUE des liens partagés. Jamais `window.location.origin` : dans
 * la WebView Capacitor (apps Pro / B2C) celui-ci vaut `capacitor://localhost`,
 * donc le lien copié depuis le téléphone était inutilisable ailleurs.
 */
const PUBLIC_BASE_URL = (import.meta.env.VITE_APP_BASE_URL as string | undefined) || 'https://yunoapp.eu';

export default function TrackedLinksManager(props: TrackedLinksManagerProps) {
  const { ownerKind, venueId, organizerUserId, promoterId, djId, targetKind, eventId, targetVenueId, guestListId, eventTitle, initialTab } = props;
  const { t, language } = useLanguage();
  // Une guest list est gratuite : « ventes » et « CA » n'ont pas de sens, la
  // conversion utile est le nombre d'inscrits.
  const isGuestList = targetKind === 'guestlist';
  // Liens partenaires : un club ou un organisateur branche une personne sur
  // CETTE soirée, avec sa page de stats (migration 20261017200000).
  const partnersEnabled = targetKind === 'event' && !!eventId && (ownerKind === 'venue' || ownerKind === 'organizer');
  const [tab, setTab] = useState<'channels' | 'partners'>(initialTab ?? 'channels');
  const [partnerMeta, setPartnerMeta] = useState<Record<string, PartnerMeta>>({});
  const [partnerDialogOpen, setPartnerDialogOpen] = useState(false);
  const [partnerEditing, setPartnerEditing] = useState<PartnerLinkRow | null>(null);

  const [rows, setRows] = useState<LinkRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<LinkRow | null>(null);
  const [labelInput, setLabelInput] = useState('');
  const [saving, setSaving] = useState(false);
  // Self-heal: auto-seed default channels at most once per event when the list
  // comes back empty (covers events whose trigger seeding silently failed).
  const autoSeededRef = useRef<string | null>(null);

  const currency = useMemo(
    () => new Intl.NumberFormat(language === 'en' ? 'en-GB' : language, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }),
    [language],
  );

  const fetchStats = useCallback(async () => {
    return supabase.rpc('get_tracked_link_stats', {
      p_owner_kind: ownerKind,
      p_venue_id: ownerKind === 'venue' ? venueId ?? null : null,
      p_organizer_user_id: ownerKind === 'organizer' ? organizerUserId ?? null : null,
      p_promoter_id: ownerKind === 'promoter' ? promoterId ?? null : null,
      p_dj_id: ownerKind === 'dj' ? djId ?? null : null,
      p_event_id: targetKind === 'event' ? eventId ?? null : null,
      // Scope to this surface: the club/profile page only shows permanent links,
      // not the per-event links auto-seeded for every soirée.
      p_target_kind: targetKind,
      // Une part guest list a ses propres canaux, distincts de ceux de la soirée.
      p_guest_list_id: targetKind === 'guestlist' ? guestListId ?? null : null,
    });
  }, [ownerKind, venueId, organizerUserId, promoterId, djId, targetKind, eventId, guestListId]);

  const fetchRows = useCallback(async () => {
    setLoading(true);
    const { data, error } = await fetchStats();
    if (error) {
      toast.error(t('tlink.loadError'));
      setRows([]);
      setLoading(false);
      return;
    }
    let result = (data ?? []) as LinkRow[];
    // Les liens partenaires sont des liens suivis ordinaires : leurs champs
    // propres (nom, rôle, jeton de page) se lisent à part, sous la même RLS.
    const meta: Record<string, PartnerMeta> = {};
    if (partnersEnabled && result.length > 0) {
      const { data: partners } = await supabase
        .from('tracked_links')
        .select('id, partner_name, partner_role, partner_contact, partner_token, partner_shows_revenue, partner_language')
        .in('id', result.map((r) => r.id))
        .not('partner_name', 'is', null);
      for (const p of partners ?? []) {
        if (!p.partner_name || !p.partner_token) continue;
        meta[p.id] = {
          partner_name: p.partner_name,
          partner_role: isPartnerRole(p.partner_role) ? p.partner_role : 'other',
          partner_contact: p.partner_contact,
          partner_token: p.partner_token,
          partner_shows_revenue: p.partner_shows_revenue,
          partner_language: toPartnerLanguage(p.partner_language),
        };
      }
    }
    // No links for an event the owner controls → seed the defaults once, then refetch.
    // Le lien direct d'une partie (« coorg ») ne compte pas : sans canal
    // Instagram / TikTok / Newsletter / WhatsApp, on les sème quand même.
    if (
      result.filter((r) => r.label !== 'coorg' && !meta[r.id]).length === 0 &&
      targetKind === 'event' && eventId &&
      ownerKind !== 'promoter' &&
      autoSeededRef.current !== eventId
    ) {
      autoSeededRef.current = eventId;
      // Les canaux naissent au nom de CETTE portée : l'hôte garde son semis
      // historique, un partenaire ou un co-hôte reçoit les siens (jamais ceux
      // de l'hôte, qu'il ne verrait pas et qui lui voleraient ses ventes).
      const { error: seedErr } = (ownerKind === 'venue' || ownerKind === 'organizer')
        ? await supabase.rpc('seed_event_party_tracked_links' as never, {
            p_event_id: eventId,
            p_venue_id: ownerKind === 'venue' ? venueId ?? null : null,
            p_organizer_user_id: ownerKind === 'organizer' ? organizerUserId ?? null : null,
          } as never)
        : await supabase.rpc('seed_event_tracked_links', { p_event_id: eventId });
      if (!seedErr) {
        const { data: seeded, error: refetchErr } = await fetchStats();
        if (!refetchErr) result = (seeded ?? []) as LinkRow[];
      }
    }
    // Idem pour une part de guest list : les 4 canaux naissent tout seuls, le
    // détenteur n'a plus qu'à partager (même promesse que côté soirée).
    if (
      result.length === 0 &&
      targetKind === 'guestlist' && guestListId &&
      autoSeededRef.current !== guestListId
    ) {
      autoSeededRef.current = guestListId;
      const { error: seedErr } = await supabase.rpc('seed_guest_list_tracked_links', { p_guest_list_id: guestListId });
      if (!seedErr) {
        const { data: seeded, error: refetchErr } = await fetchStats();
        if (!refetchErr) result = (seeded ?? []) as LinkRow[];
      }
    }
    // Same self-heal for a club page → one permanent link per channel (one per origin).
    if (
      result.length === 0 &&
      targetKind === 'venue' && ownerKind === 'venue' && venueId &&
      autoSeededRef.current !== venueId
    ) {
      autoSeededRef.current = venueId;
      const { error: seedErr } = await supabase.rpc('seed_venue_tracked_links', { p_venue_id: venueId });
      if (!seedErr) {
        const { data: seeded, error: refetchErr } = await fetchStats();
        if (!refetchErr) result = (seeded ?? []) as LinkRow[];
      }
    }
    // Et pour la page d'un organisateur (/o/<slug>) : mêmes canaux, au nom de
    // l'organisation (fondateur ou équipe, migration 20261130130000).
    if (
      result.length === 0 &&
      targetKind === 'organizer' && ownerKind === 'organizer' && organizerUserId &&
      autoSeededRef.current !== organizerUserId
    ) {
      autoSeededRef.current = organizerUserId;
      const { error: seedErr } = await supabase.rpc('seed_organizer_tracked_links' as never, {
        p_organizer_user_id: organizerUserId,
      } as never);
      if (!seedErr) {
        const { data: seeded, error: refetchErr } = await fetchStats();
        if (!refetchErr) result = (seeded ?? []) as LinkRow[];
      }
    }
    setPartnerMeta(meta);
    setRows(result);
    setLoading(false);
  }, [fetchStats, ownerKind, targetKind, eventId, venueId, organizerUserId, guestListId, partnersEnabled, t]);

  const channelRows = useMemo(() => rows.filter((r) => !partnerMeta[r.id]), [rows, partnerMeta]);
  const partnerRows = useMemo<PartnerStatsRow[]>(
    () => rows
      .filter((r) => partnerMeta[r.id])
      .map((r) => ({
        ...partnerMeta[r.id],
        id: r.id, code: r.code, clicks: r.clicks, conversions: Number(r.conversions) || 0,
        revenue: r.revenue, is_active: r.is_active, engaged_visits: r.engaged_visits ?? null,
      }))
      .sort((a, b) => b.conversions - a.conversions || b.clicks - a.clicks),
    [rows, partnerMeta],
  );
  // Le CA ne s'ouvre au partenaire que si l'on voit soi-même l'argent.
  const canSeeMoney = rows.length > 0 ? rows.some((r) => r.revenue !== null && r.revenue !== undefined) : null;
  const showingPartners = partnersEnabled && tab === 'partners';

  useEffect(() => { fetchRows(); }, [fetchRows]);

  const linkUrl = (code: string) => `${PUBLIC_BASE_URL}/l/${code}`;

  const copyLink = async (row: LinkRow) => {
    try {
      await navigator.clipboard.writeText(linkUrl(row.code));
      setCopiedId(row.id);
      toast.success(t('tlink.copied'));
      setTimeout(() => setCopiedId((c) => (c === row.id ? null : c)), 1500);
    } catch {
      toast.error(t('tlink.copyError'));
    }
  };

  const openCreate = () => {
    if (showingPartners) { setPartnerEditing(null); setPartnerDialogOpen(true); return; }
    setEditing(null); setLabelInput(''); setDialogOpen(true);
  };
  const openEdit = (row: LinkRow) => { setEditing(row); setLabelInput(row.label); setDialogOpen(true); };

  const save = async () => {
    const label = labelInput.trim();
    if (!label) { toast.error(t('tlink.labelRequired')); return; }
    // One link per origin: block a second link for a channel that already exists.
    if (!editing && channelRows.some((r) => r.label.trim().toLowerCase() === label.toLowerCase())) {
      toast.error(t('tlink.duplicateChannel'));
      return;
    }
    setSaving(true);

    if (editing) {
      const { error } = await supabase.from('tracked_links').update({ label }).eq('id', editing.id);
      if (error) { toast.error(t('tlink.saveError')); setSaving(false); return; }
      toast.success(t('tlink.saved'));
    } else {
      const insert = {
        // Vide : la base écrit l'adresse lisible (« house-of-masquerade-insta »,
        // migration 20261103100000), elle seule voit les codes déjà pris.
        code: '',
        label,
        owner_kind: ownerKind,
        venue_id: ownerKind === 'venue' ? venueId ?? null : null,
        organizer_user_id: ownerKind === 'organizer' ? organizerUserId ?? null : null,
        promoter_id: ownerKind === 'promoter' ? promoterId ?? null : null,
        dj_id: ownerKind === 'dj' ? djId ?? null : null,
        target_kind: targetKind,
        // Une part guest list garde l'event_id (filtres + lecture), sa cible
        // réelle étant guest_list_id.
        event_id: targetKind === 'event' || targetKind === 'guestlist' ? eventId ?? null : null,
        target_venue_id: targetKind === 'venue' ? targetVenueId ?? null : null,
        guest_list_id: targetKind === 'guestlist' ? guestListId ?? null : null,
        utm_source: label.toLowerCase().replace(/\s+/g, '-'),
        utm_medium: targetKind === 'event' ? 'event_link'
          : targetKind === 'guestlist' ? 'guestlist_link'
          : 'profile_link',
      };
      const { error } = await supabase.from('tracked_links').insert(insert);
      if (error) { toast.error(t('tlink.saveError')); setSaving(false); return; }
      toast.success(t('tlink.created'));
    }
    setSaving(false);
    setDialogOpen(false);
    fetchRows();
  };

  const remove = async (row: LinkRow) => {
    const { error } = await supabase.from('tracked_links').delete().eq('id', row.id);
    if (error) { toast.error(t('tlink.deleteError')); return; }
    toast.success(t('tlink.deleted'));
    fetchRows();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        {partnersEnabled ? (
          <div role="tablist" aria-label={t('tlink.title')} className="flex items-center gap-5">
            {(['channels', 'partners'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={`-mb-px border-b-2 pb-1.5 text-xs font-semibold uppercase tracking-[0.2em] transition-colors ${
                  tab === k ? 'border-[#E8192C] text-white' : 'border-transparent text-white/45 hover:text-white/75'
                }`}
              >
                {k === 'channels' ? t('plink.tabChannels') : t('plink.tabPartners')}
                <span className="ml-1.5 font-medium text-white/40">{k === 'channels' ? channelRows.length : partnerRows.length}</span>
              </button>
            ))}
          </div>
        ) : (
          <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-white/50">{t('tlink.title')}</h3>
        )}
        <Button
          onClick={openCreate}
          variant="outline"
          size="sm"
          className="border-white/15 bg-white/5 text-white hover:bg-white/10 uppercase tracking-wider text-xs"
        >
          <Plus className="h-4 w-4 mr-1.5" />{showingPartners ? t('plink.add') : t('tlink.create')}
        </Button>
      </div>

      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 rounded-xl bg-white/5 animate-pulse" />
          ))}
        </div>
      ) : showingPartners ? (
        <PartnerLinksPanel
          rows={partnerRows}
          eventTitle={eventTitle}
          formatMoney={(n) => currency.format(n)}
          onCreate={openCreate}
          onEdit={(row) => { setPartnerEditing(row); setPartnerDialogOpen(true); }}
          onChanged={fetchRows}
        />
      ) : channelRows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/10 px-5 py-8 text-center text-sm text-white/40">
          {t('tlink.empty')}
        </div>
      ) : (
        <div className="space-y-2.5">
          {channelRows.map((row) => (
            <div
              key={row.id}
              className={`group rounded-xl border border-white/10 bg-gradient-to-br from-white/[0.04] to-transparent px-4 py-3.5 transition-colors hover:border-white/20 ${row.is_active ? '' : 'opacity-50'}`}
            >
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                {/* Le lien de vente d'une partie (co-organisation) est son lien DIRECT. */}
                <span className="max-w-full truncate font-semibold text-white">{row.label === 'coorg' ? t('tlink.directLink') : (CHANNEL_NAMES[row.label.toLowerCase()] ?? row.label)}</span>

                {/* flex-wrap : à 390px, 4 stats d'affilée (dont un montant à 4 chiffres)
                    dépassaient la carte — la ligne doit pouvoir casser. */}
                <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/55">
                  <span><span className="text-white/85 font-medium">{row.clicks}</span> {t('tlink.clicks')}</span>
                  <EngagedVisits value={row.engaged_visits} />
                  <span>
                    <span className="text-white/85 font-medium">{row.conversions}</span>{' '}
                    {isGuestList ? t('tlink.signups') : t('tlink.sales')}
                  </span>
                  {/* Le CA ne s'affiche qu'à qui voit l'argent : jamais un « 0 € » faux. */}
                  {!isGuestList && row.revenue !== null && row.revenue !== undefined && (
                    <span><span className="text-white/85 font-medium">{currency.format(Number(row.revenue) || 0)}</span> {t('tlink.revenue')}</span>
                  )}
                  <span className="text-white/35">{row.clicks > 0 ? Math.round((row.conversions / row.clicks) * 100) : 0}% {t('tlink.convRate')}</span>
                </div>

                <div className="ml-auto flex items-center gap-2">
                  {/* L'adresse se lit (« house-of-masquerade-insta ») : la fin dit le réseau, elle ne se coupe pas avant 360 px. */}
                  <code title={linkUrl(row.code)} className="hidden sm:block max-w-[360px] truncate rounded-md bg-white/[0.04] px-2 py-1 text-xs text-white/45">
                    /l/{row.code}
                  </code>
                  <button onClick={() => copyLink(row)} title={t('tlink.copy')} className="rounded-md p-1.5 text-white/50 hover:bg-white/10 hover:text-white">
                    {copiedId === row.id ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                  </button>
                  <a href={linkUrl(row.code)} target="_blank" rel="noreferrer" title={t('tlink.open')} className="rounded-md p-1.5 text-white/50 hover:bg-white/10 hover:text-white">
                    <ExternalLink className="h-4 w-4" />
                  </a>
                  <button onClick={() => openEdit(row)} title={t('tlink.edit')} className="rounded-md p-1.5 text-white/50 hover:bg-white/10 hover:text-white">
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button onClick={() => remove(row)} title={t('tlink.delete')} className="rounded-md p-1.5 text-white/50 hover:bg-red-500/15 hover:text-red-400">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {partnersEnabled && eventId && (
        <PartnerLinkDialog
          open={partnerDialogOpen}
          onOpenChange={setPartnerDialogOpen}
          editing={partnerEditing}
          ownerKind={ownerKind as 'venue' | 'organizer'}
          venueId={venueId}
          organizerUserId={organizerUserId}
          eventId={eventId}
          eventTitle={eventTitle}
          canSeeMoney={canSeeMoney}
          onSaved={fetchRows}
        />
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="bg-neutral-950 border-white/10 text-white">
          <DialogHeader>
            <DialogTitle>{editing ? t('tlink.editTitle') : t('tlink.createTitle')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Input
              autoFocus
              value={labelInput}
              onChange={(e) => setLabelInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
              placeholder={t('tlink.labelPlaceholder')}
              className="bg-white/5 border-white/15 text-white"
            />
            {!editing && (
              <div className="flex flex-wrap gap-1.5">
                {CHANNEL_PRESETS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setLabelInput(c)}
                    className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-white/70 hover:bg-white/10 hover:text-white"
                  >
                    {c}
                  </button>
                ))}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDialogOpen(false)} className="text-white/60 hover:text-white">
              {t('tlink.cancel')}
            </Button>
            <Button onClick={save} disabled={saving} className="bg-white text-paper hover:bg-white/90">
              {saving ? t('tlink.saving') : editing ? t('tlink.save') : t('tlink.create')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
