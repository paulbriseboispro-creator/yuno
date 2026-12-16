import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ExternalLink, Globe, Loader2, MapPin, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { fetchMyVenuePrivate } from '@/lib/venuePrivate';
import { useLanguage } from '@/contexts/LanguageContext';
import { useDashboardMode } from '@/contexts/DashboardModeContext';
import { useVenueContext } from '@/hooks/useVenueContext';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useTabParam } from '@/hooks/useTabParam';
import { isPreviewActive } from '@/contexts/PreviewModeContext';
import { OwnerPageSkeleton } from '@/components/DashboardSkeleton';
import { GalleryPhotosEditor } from '@/components/gallery/GalleryPhotosEditor';
import { parseGalleryCrops, parseGalleryImages, galleryCropsToJson, type GalleryCrops } from '@/lib/galleryCrop';
import { PhoneInputWithCountry } from '@/components/PhoneInputWithCountry';
import TrackedLinksManager from '@/components/tracking/TrackedLinksManager';
import RenameConfirmDialog from '@/components/RenameConfirmDialog';
import { nextRenameAt, parseRenameCooldownError, slugifyName } from '@/lib/renameGuard';
import { MUSIC_GENRES } from '@/lib/musicGenres';
import { capturePosthog } from '@/lib/posthog';
import { marketProps } from '@/lib/geo';
import { OrgButton, DarkInput, DarkTextarea, RED, T2, T3 } from '@/components/org-ui';
import { SettingsShell, UnderlineTabs, Card, Field, Opt, Chips, SaveButton, Note } from './ui';
import { PublicHero } from './PublicHero';
import { PageLinkRow } from './PageLinkRow';
import { GoLiveFrise } from './GoLiveFrise';
import { VenueDrinksSettings } from './VenueDrinksSettings';
import { useGoLiveSignals } from './useGoLiveSignals';
import { goLiveState } from './goLive';
import { useOrphanUploads } from './orphanUploads';
import {
  ESTABLISHMENT_TABS, type EstablishmentTab, DESCRIPTION_MAX, descriptionBlocksSave, splitVenueRow, venuePublicPayload, venueLegalPayload, isPublicProfileComplete,
  type VenuePublicForm, type VenueLegalForm,
} from './fields';

const BASE_URL = (import.meta.env.VITE_APP_BASE_URL as string | undefined) || 'https://yunoapp.eu';
const MIN_AGES = [18, 20, 21, 23, 25] as const;

const EMPTY_PUB: VenuePublicForm = splitVenueRow({}).pub;
const EMPTY_LEGAL: VenueLegalForm = splitVenueRow({}).legal;

/**
 * « Mon établissement » d'un club (V1 Console, R2 + R3) : la frise de mise en
 * ligne, puis deux sous-pages adressables (`?tab=public|legal`), chacune avec
 * UN bouton « Enregistrer » et sa garde « modifications non enregistrées ».
 * Servie sur /owner/venue et /manager/venue.
 */
export function VenueEstablishment() {
  const { t } = useLanguage();
  const { basePath } = useDashboardMode();
  const { venueId, mode } = useVenueContext();
  // Le nom du club (adresse de la page, SEO) : propriétaire seulement, jamais
  // depuis la Console Manager, quels que soient les droits du manager.
  const canRename = mode === 'owner';
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTabState] = useTabParam<EstablishmentTab>('public', ESTABLISHMENT_TABS);
  const setTab = (v: EstablishmentTab) => {
    setTabState(v);
    const next = new URLSearchParams(searchParams);
    next.set('tab', v);
    setSearchParams(next, { replace: true });
  };

  // Retours Stripe / abonnement : mêmes toasts qu'avant la V1.
  useEffect(() => {
    const stripeParam = searchParams.get('stripe');
    const subParam = searchParams.get('subscription');
    if (!stripeParam && !subParam) return;
    if (stripeParam === 'success') toast.success(t('plan.stripeOnboardingSuccess'));
    else if (stripeParam === 'refresh') toast.error(t('plan.stripeOnboardingIncomplete'));
    if (subParam === 'success') toast.success(t('plan.subscriptionActivated'));
    else if (subParam === 'canceled') toast.info(t('plan.subscriptionCanceled'));
    const next = new URLSearchParams(searchParams);
    next.delete('stripe'); next.delete('subscription');
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const [loading, setLoading] = useState(true);
  const [pub, setPub] = useState<VenuePublicForm>(EMPTY_PUB);
  const [legal, setLegal] = useState<VenueLegalForm>(EMPTY_LEGAL);
  const [savedPub, setSavedPub] = useState<VenuePublicForm>(EMPTY_PUB);
  const [savedLegal, setSavedLegal] = useState<VenueLegalForm>(EMPTY_LEGAL);
  const [coords, setCoords] = useState<{ lat: number | null; lng: number | null }>({ lat: null, lng: null });
  const [gallery, setGallery] = useState<string[]>([]);
  const [galleryCrops, setGalleryCrops] = useState<GalleryCrops>({});
  const [slug, setSlug] = useState('');
  const [isHidden, setIsHidden] = useState(false);
  const [decommissioned, setDecommissioned] = useState(false);
  const [nameChangedAt, setNameChangedAt] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [savingPub, setSavingPub] = useState(false);
  const [savingLegal, setSavingLegal] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const renameConfirmedRef = useRef(false);

  const signals = useGoLiveSignals({ venueId });
  const uploads = useOrphanUploads('venue-assets', [savedPub.logoUrl, savedPub.coverUrl]);

  const load = useCallback(async () => {
    if (!venueId) return;
    try {
      // Liste explicite : les colonnes Stripe/facturation sont retirées du rôle
      // authenticated (20260823180003), un select('*') prendrait un 403.
      const { data, error } = await supabase.from('venues').select(
        'id, name, city, address, logo_url, cover_url, cover_position, latitude, longitude, gallery_images, gallery_crops, instagram_url, facebook_url, tiktok_url, twitter_url, whatsapp_number, description, music_genre, min_age, legal_name, siret, vat_number, legal_address, is_hidden, slug, decommissioned_at, name_changed_at',
      ).eq('id', venueId).single();
      if (error) throw error;
      const priv = await fetchMyVenuePrivate(venueId);
      const split = splitVenueRow(data, priv?.invoice_prefix);
      setPub(split.pub); setSavedPub(split.pub);
      setLegal(split.legal); setSavedLegal(split.legal);
      setCoords({ lat: data.latitude, lng: data.longitude });
      setGallery(parseGalleryImages(data.gallery_images));
      setGalleryCrops(parseGalleryCrops((data as { gallery_crops?: unknown }).gallery_crops));
      setSlug((data.slug as string | null) || data.id);
      setIsHidden(data.is_hidden === true);
      setDecommissioned(!!data.decommissioned_at);
      setNameChangedAt((data as { name_changed_at?: string | null }).name_changed_at ?? null);
    } catch {
      toast.error(t('owner.errorLoadingVenue'));
    } finally {
      setLoading(false);
    }
  }, [venueId, t]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [venueId]);

  // ─── Images : envoyées tout de suite au stockage, écrites en base à « Enregistrer ».
  const uploadVenueImage = async (file: File, kind: 'logo' | 'cover'): Promise<string | null> => {
    if (!file.type.startsWith('image/')) { toast.error(t('est.err.format')); return null; }
    const set = kind === 'logo' ? setUploadingLogo : setUploadingCover;
    set(true);
    try {
      const ext = file.name.split('.').pop() || 'jpg';
      const filePath = kind === 'logo' ? `logos/logo-${Date.now()}.${ext}` : `covers/cover-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from('venue-assets').upload(filePath, file);
      if (error) throw error;
      const url = supabase.storage.from('venue-assets').getPublicUrl(filePath).data.publicUrl;
      uploads.track(url);
      return url;
    } catch {
      toast.error(t('owner.errorSaving'));
      return null;
    } finally {
      set(false);
    }
  };

  // ─── Enregistrer : profil public ───────────────────────────────────────────
  const savePublic = async (): Promise<boolean> => {
    if (!venueId) return false;
    const name = pub.name.trim();
    if (!name) { toast.error(t('est.err.nameRequired')); return false; }
    if (descriptionBlocksSave(pub.description, savedPub.description)) {
      toast.error(t('est.err.descTooLong').replace('{max}', String(DESCRIPTION_MAX)));
      return false;
    }
    const renaming = canRename && name !== savedPub.name.trim();
    if (renaming && !renameConfirmedRef.current) {
      const lockedUntil = nextRenameAt(nameChangedAt);
      if (lockedUntil) {
        toast.error(t('est.err.renameLocked').replace('{date}', lockedUntil.toLocaleDateString()));
        return false;
      }
      setRenameOpen(true);
      return false;
    }
    renameConfirmedRef.current = false;
    setSavingPub(true);
    try {
      const { data, error } = await supabase.from('venues')
        .update(venuePublicPayload(canRename ? pub : { ...pub, name: savedPub.name }, savedPub.name)).eq('id', venueId).select('id, slug');
      if (error) throw error;
      if (!data || data.length === 0) throw new Error('not_saved');
      const saved = { ...pub, name };
      setPub(saved); setSavedPub(saved);
      pubGuard.markSaved(saved);
      uploads.settle([saved.logoUrl, saved.coverUrl]);
      if (renaming) {
        setNameChangedAt(new Date().toISOString());
        const nextSlug = (data[0] as { slug?: string | null }).slug;
        if (nextSlug) setSlug(nextSlug);
      }
      toast.success(t('est.saved'));
      return true;
    } catch (e) {
      const lockedUntil = parseRenameCooldownError(e);
      toast.error(lockedUntil ? t('est.err.renameLocked').replace('{date}', lockedUntil.toLocaleDateString()) : t('owner.errorSaving'));
      return false;
    } finally {
      setSavingPub(false);
      setRenameOpen(false);
    }
  };

  // ─── Enregistrer : adresse et informations légales ─────────────────────────
  const saveLegal = async (): Promise<boolean> => {
    if (!venueId) return false;
    setSavingLegal(true);
    try {
      let { lat, lng } = coords;
      if (legal.address && legal.address.trim().length >= 5) {
        try {
          const { data, error } = await supabase.functions.invoke('geocode-address', { body: { address: legal.address } });
          if (!error && data?.latitude && data?.longitude) { lat = data.latitude; lng = data.longitude; }
        } catch { /* géocodage best-effort : on garde les coordonnées connues */ }
      }
      const { data, error } = await supabase.from('venues')
        .update(venueLegalPayload(legal, { lat, lng })).eq('id', venueId).select('id');
      if (error) throw error;
      if (!data || data.length === 0) throw new Error('not_saved');
      const saved = { ...legal, invoicePrefix: legal.invoicePrefix.trim().toUpperCase() || 'FAC' };
      setCoords({ lat, lng });
      setLegal(saved); setSavedLegal(saved);
      legalGuard.markSaved(saved);
      toast.success(lat && lng ? t('owner.infoGpsUpdated') : t('est.saved'));
      return true;
    } catch {
      toast.error(t('owner.errorSaving'));
      return false;
    } finally {
      setSavingLegal(false);
    }
  };

  const guardReady = !loading && Boolean(venueId);
  const pubGuard = useUnsavedGuard({
    scope: `venue-public:${venueId ?? 'none'}`,
    label: t('est.tab.public'),
    ready: guardReady,
    value: pub,
    onRestore: setPub,
    onSave: savePublic,
  });
  const legalGuard = useUnsavedGuard({
    scope: `venue-legal:${venueId ?? 'none'}`,
    label: t('est.tab.legal'),
    ready: guardReady,
    value: legal,
    onRestore: setLegal,
    onSave: saveLegal,
  });

  /** Galerie : chaque photo passe par le cadrage, écrite à chaque geste (comme avant). */
  const writeGallery = async (next: string[], crops: GalleryCrops): Promise<boolean> => {
    if (!venueId) return false;
    const { data, error } = await supabase.from('venues')
      .update({ gallery_images: next, gallery_crops: galleryCropsToJson(crops) })
      .eq('id', venueId).select('id');
    if (error || !data || data.length === 0) return false;
    setGallery(next); setGalleryCrops(crops);
    return true;
  };

  // Publication : même écriture, même événement et même toast qu'avant la V1.
  // Elle n'exige PAS Stripe (les ventes restent gatées par venue_payments_ready).
  const handlePublish = async () => {
    if (!venueId || publishing) return;
    if (isPreviewActive()) { toast.error(t('owner.publishReadOnly')); return; }
    setPublishing(true);
    try {
      const { error } = await supabase.from('venues').update({ is_hidden: false }).eq('id', venueId);
      if (error) throw error;
      capturePosthog('venue_went_live', { scope: 'venue', source: 'venue_page', ...marketProps({ city: savedLegal.city, venueId }) });
      setIsHidden(false);
      toast.success(t('owner.publishSuccess'));
    } catch { toast.error(t('owner.errorSaving')); }
    finally { setPublishing(false); }
  };

  if (loading) return <OwnerPageSkeleton variant="form" />;

  const pageUrl = `${BASE_URL}/club/${slug}`;
  const pagePath = `/club/${slug}`;
  const profileComplete = isPublicProfileComplete({
    logoUrl: savedPub.logoUrl, coverUrl: savedPub.coverUrl, city: savedLegal.city, description: savedPub.description,
  });
  const go = goLiveState({
    live: !isHidden,
    decommissioned,
    loading: signals.loading,
    profileComplete,
    hasEvent: signals.hasEvent,
    saleOpen: signals.saleOpen,
    paymentsReady: signals.payments,
  });
  const onlyCityMissing = !!savedPub.logoUrl && !!savedPub.coverUrl && !!savedPub.description.trim() && !savedLegal.city.trim();

  const saving = tab === 'public' ? savingPub : savingLegal;
  const actions = (
    <div className="flex items-center gap-2">
      <OrgButton size="sm" href={pagePath}><ExternalLink className="h-4 w-4" /><span className="hidden sm:inline">{t('est.viewPage')}</span></OrgButton>
      <SaveButton onClick={() => { void (tab === 'public' ? savePublic() : saveLegal()); }} saving={saving} label={t('est.save')} />
    </div>
  );

  const subline = [
    pageUrl.replace(/^https?:\/\//, ''),
    savedPub.musicGenre || null,
    savedPub.minAge ? `${savedPub.minAge}+` : null,
    savedLegal.city || null,
  ].filter(Boolean).join(' · ');

  return (
    <SettingsShell
      shell="owner"
      title={t('est.title.club')}
      subtitle={tab === 'public' ? t('est.sub.public') : t('est.sub.legal')}
      actions={actions}
      tabs={<UnderlineTabs value={tab} onChange={setTab} items={[{ value: 'public', label: t('est.tab.public') }, { value: 'legal', label: t('est.tab.legal') }]} />}
    >
      <GoLiveFrise
        state={go}
        scope="venue"
        featuredTitle={signals.featuredTitle}
        saleKinds={signals.saleKinds}
        hiddenHint={t('est.go.subHidden')}
        onRetry={signals.retry}
        retrying={signals.retrying}
        actions={{
          profile: { label: t('est.go.cta.profile'), onClick: () => setTab(onlyCityMissing ? 'legal' : 'public') },
          event: { label: t('est.go.cta.event'), to: `${basePath}/events?new=1` },
          sale: { label: t('est.go.cta.sale'), to: signals.saleEventId ? `${basePath}/events?edit=${signals.saleEventId}` : `${basePath}/events?new=1` },
          payments: basePath === '/owner' ? { label: t('est.go.cta.payments'), to: '/owner/billing' } : null,
        }}
        publish={isHidden && !decommissioned ? (
          <div className="flex flex-col items-end gap-1.5">
            <OrgButton variant="primary" onClick={handlePublish} disabled={publishing}>
              {publishing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
              {t('owner.publishButton')}
            </OrgButton>
            <a href={pagePath} target="_blank" rel="noopener noreferrer" className="text-[12px] underline" style={{ color: T2 }}>
              {t('owner.publishPreviewLink')}
            </a>
          </div>
        ) : undefined}
      />

      {tab === 'public' ? (
        // Colonne de gauche plafonnée à 600 px : la bannière 4:3 garde le format
        // client sans rendre la page interminable sur grand écran.
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,600px)_minmax(0,1fr)]">
          <div className="flex w-full min-w-0 max-w-[600px] flex-col gap-4">
            <Card pad={false}>
              <PublicHero
                coverUrl={pub.coverUrl}
                coverPosition={pub.coverPosition}
                onCoverPosition={(p) => setPub((s) => ({ ...s, coverPosition: p }))}
                onPickCover={async (f) => { const url = await uploadVenueImage(f, 'cover'); if (url) setPub((s) => ({ ...s, coverUrl: url })); }}
                onPickLogo={async (f) => { const url = await uploadVenueImage(f, 'logo'); if (url) setPub((s) => ({ ...s, logoUrl: url })); }}
                logoUrl={pub.logoUrl}
                uploadingCover={uploadingCover}
                uploadingLogo={uploadingLogo}
                name={pub.name}
                onName={(v) => { if (canRename) setPub((s) => ({ ...s, name: v })); }}
                nameReadOnly={!canRename}
                nameNote={canRename ? undefined : t('est.pub.nameOwnerOnly')}
                nameLabel={t('est.pub.nameClub')}
                namePlaceholder={t('est.pub.nameClub')}
                subline={subline}
              />
              <div className="px-5 pb-5 pt-2 sm:px-[22px]">
                <Field
                  label={t('est.pub.description')}
                  hint={pub.description.length > DESCRIPTION_MAX ? (
                    <span style={{ color: RED }}>
                      {pub.description.length}/{DESCRIPTION_MAX} · {(descriptionBlocksSave(pub.description, savedPub.description) ? t('est.pub.descTooLong') : t('est.pub.descLongKept')).replace('{max}', String(DESCRIPTION_MAX))}
                    </span>
                  ) : `${pub.description.length}/${DESCRIPTION_MAX}`}
                >
                  {/* Jamais de coupe : un texte existant plus long reste intact tant qu'on n'y touche pas. */}
                  <DarkTextarea value={pub.description} onChange={(v) => setPub((s) => ({ ...s, description: v }))} rows={4} placeholder={t('owner.venueDescPlaceholder')} />
                </Field>
                <Field label={t('owner.musicGenre')}>
                  <Chips options={MUSIC_GENRES} value={(MUSIC_GENRES as readonly string[]).includes(pub.musicGenre) ? pub.musicGenre : ''} onChange={(v) => setPub((s) => ({ ...s, musicGenre: String(v) }))} />
                  <div className="mt-2">
                    <DarkInput value={pub.musicGenre} onChange={(v) => setPub((s) => ({ ...s, musicGenre: v }))} placeholder={t('owner.musicGenrePlaceholder')} maxLength={40} />
                  </div>
                </Field>
                <Field label={t('owner.minAgeLabel')}>
                  <Chips options={MIN_AGES} value={pub.minAge === '' ? '' : (pub.minAge as (typeof MIN_AGES)[number])} onChange={(v) => setPub((s) => ({ ...s, minAge: v === '' ? '' : Number(v) }))} render={(a) => `${a}+`} />
                </Field>
              </div>
            </Card>
            <Card title={t('owner.galleryImages')} aside={t('est.pub.galleryMax')}>
              <Note className="mb-3">{t('owner.galleryImagesDesc')}</Note>
              {venueId && (
                <GalleryPhotosEditor images={gallery} crops={galleryCrops} max={8} storage={{ bucket: 'venue-assets', folder: `${venueId}/gallery` }} persist={writeGallery} />
              )}
            </Card>
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <Card title={t('est.pub.socials')}>
              <Field label="Instagram"><DarkInput value={pub.instagramUrl} onChange={(v) => setPub((s) => ({ ...s, instagramUrl: v }))} placeholder="https://instagram.com/…" /></Field>
              <Field label="TikTok"><DarkInput value={pub.tiktokUrl} onChange={(v) => setPub((s) => ({ ...s, tiktokUrl: v }))} placeholder="https://tiktok.com/@…" /></Field>
              <Field label="Facebook"><DarkInput value={pub.facebookUrl} onChange={(v) => setPub((s) => ({ ...s, facebookUrl: v }))} placeholder="https://facebook.com/…" /></Field>
              <Field label="X"><DarkInput value={pub.twitterUrl} onChange={(v) => setPub((s) => ({ ...s, twitterUrl: v }))} placeholder="https://x.com/…" /></Field>
              <Field label={<>WhatsApp<Opt>{t('owner.optional')}</Opt></>} hint={t('owner.whatsappDesc')}>
                <PhoneInputWithCountry value={pub.whatsappNumber} onChange={(v) => setPub((s) => ({ ...s, whatsappNumber: v }))} size="sm" />
              </Field>
            </Card>
            <Card title={t('est.pub.linkTitle')}>
              <PageLinkRow url={pageUrl} />
              {venueId && (
                <details className="group mt-3">
                  <summary className="flex cursor-pointer list-none items-center justify-between text-[12.5px] font-semibold" style={{ color: T2 }}>
                    {t('est.pub.trackedLinks')}
                    <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
                  </summary>
                  <Note className="mb-3 mt-2">{t('tlink.venueDesc')}</Note>
                  <TrackedLinksManager ownerKind="venue" venueId={venueId} targetKind="venue" targetVenueId={venueId} />
                </details>
              )}
            </Card>
          </div>
          <div className="lg:col-span-2">
            {venueId && <VenueDrinksSettings venueId={venueId} />}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-4">
            <Card title={t('est.legal.venueAddress')}>
              <Field label={t('est.legal.fullAddress')}>
                <DarkInput value={legal.address} onChange={(v) => setLegal((s) => ({ ...s, address: v }))} placeholder={t('owner.addressPlaceholder')} />
              </Field>
              <Field label={t('owner.cityLabel')}>
                <DarkInput value={legal.city} onChange={(v) => setLegal((s) => ({ ...s, city: v }))} placeholder={t('owner.cityPlaceholder')} />
              </Field>
              <Note className="mt-3">{t('est.legal.gpsHint')}</Note>
              {(coords.lat || coords.lng) && (
                <p className="mt-2 flex items-center gap-1.5 text-[12px]" style={{ color: T3 }}>
                  <MapPin className="h-3.5 w-3.5" />GPS {coords.lat?.toFixed(4)}, {coords.lng?.toFixed(4)}
                </p>
              )}
            </Card>
            <Card title={t('est.legal.company')}>
              <Field label={t('est.legal.legalName')}>
                <DarkInput value={legal.legalName} onChange={(v) => setLegal((s) => ({ ...s, legalName: v }))} placeholder={t('owner.legalNamePlaceholder')} />
              </Field>
              <Field label={t('est.legal.hqAddress')}>
                <DarkInput value={legal.legalAddress} onChange={(v) => setLegal((s) => ({ ...s, legalAddress: v }))} placeholder={t('owner.legalAddressPlaceholder')} />
              </Field>
              <Field label="SIRET">
                <DarkInput value={legal.siret} onChange={(v) => setLegal((s) => ({ ...s, siret: v }))} placeholder={t('owner.siretPlaceholder')} />
              </Field>
            </Card>
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <Card title={t('est.legal.vatInvoices')}>
              <Field label={<>{t('est.legal.vatNumber')}<Opt>{t('est.legal.vatEmpty')}</Opt></>}>
                <DarkInput value={legal.vatNumber} onChange={(v) => setLegal((s) => ({ ...s, vatNumber: v }))} placeholder={t('owner.vatPlaceholder')} />
              </Field>
              <Field label={<>{t('owner.invoicePrefix')}<Opt>{t('est.legal.prefixMax')}</Opt></>} hint={t('owner.invoicePrefixHint')}>
                <div className="flex items-center gap-3">
                  <div className="w-[120px]"><DarkInput value={legal.invoicePrefix} onChange={(v) => setLegal((s) => ({ ...s, invoicePrefix: v.toUpperCase() }))} placeholder="FAC" maxLength={5} /></div>
                  <span className="font-mono text-[12.5px]" style={{ color: T2 }}>{(legal.invoicePrefix || 'FAC')}-{new Date().getFullYear()}-00001</span>
                </div>
              </Field>
            </Card>
            <Card title={t('est.legal.whyTitle')}>
              <Note>{t('est.legal.whyBody')}</Note>
            </Card>
          </div>
        </div>
      )}

      <RenameConfirmDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        currentName={savedPub.name}
        newName={pub.name.trim()}
        links={[{ from: `${BASE_URL}/club/${slug}`, to: `${BASE_URL}/club/${slugifyName(pub.name)}` }]}
        onConfirm={async () => { renameConfirmedRef.current = true; await savePublic(); }}
        confirming={savingPub}
      />
    </SettingsShell>
  );
}
