import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { TablesInsert, TablesUpdate } from '@/integrations/supabase/types';
import { useAuth } from '@/hooks/useAuth';
import { useLanguage } from '@/contexts/LanguageContext';
import { useUnsavedGuard } from '@/hooks/useUnsavedGuard';
import { useTabParam } from '@/hooks/useTabParam';
import { useOrganizerStripe } from '@/hooks/useOrganizerStripe';
import { OwnerPageSkeleton } from '@/components/DashboardSkeleton';
import { Switch } from '@/components/ui/switch';
import RenameConfirmDialog from '@/components/RenameConfirmDialog';
import { nextRenameAt, parseRenameCooldownError, slugifyName } from '@/lib/renameGuard';
import { GalleryPhotosEditor } from '@/components/gallery/GalleryPhotosEditor';
import { parseGalleryCrops, galleryCropsToJson, type GalleryCrops } from '@/lib/galleryCrop';
import { ImageCropperDialog } from '@/components/ImageCropperDialog';
import { ProfileTrackedLinksCard } from '@/components/tracking/ProfileTrackedLinksCard';
import { DRINKS_PILLAR_LIVE } from '@/lib/drinksPillar';
import { OrgButton, DarkInput, DarkTextarea, DarkSelect, RED, T1, T3, BORDER, INNER_BG } from '@/components/org-ui';
import { SettingsShell, UnderlineTabs, Card, Field, Opt, SaveButton, Note } from './ui';
import { PublicHero } from './PublicHero';
import { PageLinkRow } from './PageLinkRow';
import { GoLiveFrise } from './GoLiveFrise';
import { useGoLiveSignals } from './useGoLiveSignals';
import { goLiveState } from './goLive';
import { useOrphanUploads } from './orphanUploads';
import {
  ESTABLISHMENT_TABS, type EstablishmentTab, orgPublicPayload, orgLegalPayload, isValidRna, normalizeRna, isPublicProfileComplete,
  type OrgPublicForm, type OrgLegalForm, type OrgVatRegime,
} from './fields';

const BASE_URL = (import.meta.env.VITE_APP_BASE_URL as string | undefined) || 'https://yunoapp.eu';
const GALLERY_MAX = 8;

const EMPTY_PUB: OrgPublicForm = {
  displayName: '', avatarUrl: '', coverUrl: '', bio: '', instagramUrl: '', websiteUrl: '',
  isPublic: true, canSellAlcohol: false, canSellAlcoholConfirmedAt: null,
};
const EMPTY_LEGAL: OrgLegalForm = {
  city: '', legalName: '', legalAddress: '', siret: '', rnaNumber: '', vatNumber: '', vatRegime: '', billingEmail: '',
};

/**
 * « Mon organisation » (V1 Console, R2 + R3) : remplace le hub de liens
 * `/organizer-app/organization` ET la page `/organizer-app/profile`. Même
 * structure que le club : frise, puis « Profil public » et « Adresse et
 * informations légales » (`?tab=public|legal`), un « Enregistrer » par sous-page.
 * Route réservée au fondateur (`manageOrganization`) : la portée est `user.id`,
 * comme avant. Identité légale lue par `get_organizer_legal_identity`, jamais
 * d'upsert (les colonnes légales ne sont pas lisibles en direct).
 */
export function OrgEstablishment() {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTabState] = useTabParam<EstablishmentTab>('public', ESTABLISHMENT_TABS);
  const setTab = (v: EstablishmentTab) => {
    setTabState(v);
    const next = new URLSearchParams(searchParams);
    next.set('tab', v);
    setSearchParams(next, { replace: true });
  };

  const [loading, setLoading] = useState(true);
  const [pub, setPub] = useState<OrgPublicForm>(EMPTY_PUB);
  const [legal, setLegal] = useState<OrgLegalForm>(EMPTY_LEGAL);
  const [savedPub, setSavedPub] = useState<OrgPublicForm>(EMPTY_PUB);
  const [savedLegal, setSavedLegal] = useState<OrgLegalForm>(EMPTY_LEGAL);
  const [slug, setSlug] = useState<string | null>(null);
  const [hasRow, setHasRow] = useState(false);
  const [gallery, setGallery] = useState<string[]>([]);
  const [galleryCrops, setGalleryCrops] = useState<GalleryCrops>({});
  const [isAssociation, setIsAssociation] = useState(false);
  const [nameChangedAt, setNameChangedAt] = useState<string | null>(null);
  const legalLoadedRef = useRef(false);
  const [legalUnavailable, setLegalUnavailable] = useState(false);
  const [savingPub, setSavingPub] = useState(false);
  const [savingLegal, setSavingLegal] = useState(false);
  const [uploading, setUploading] = useState<'avatar' | 'cover' | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [cropperType, setCropperType] = useState<'avatar' | 'cover' | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const renameConfirmedRef = useRef(false);

  const stripe = useOrganizerStripe(user?.id);
  const signals = useGoLiveSignals({ organizerUserId: user?.id ?? null });
  const uploads = useOrphanUploads('profile-photos', [savedPub.avatarUrl, savedPub.coverUrl]);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const [{ data }, { data: legalRows, error: legalErr }] = await Promise.all([
        supabase
          .from('organizer_profiles')
          .select('user_id, display_name, slug, bio, city, avatar_url, cover_url, instagram_url, website_url, is_public, can_sell_alcohol, can_sell_alcohol_confirmed_at, bde_verified, name_changed_at, gallery_images, gallery_crops')
          .eq('user_id', user.id)
          .maybeSingle(),
        supabase.rpc('get_organizer_legal_identity', { p_organizer_user_id: user.id }),
      ]);
      const lg = (Array.isArray(legalRows) ? legalRows[0] : legalRows) ?? null;
      legalLoadedRef.current = !legalErr;
      setLegalUnavailable(!!legalErr);

      let p: OrgPublicForm = { ...EMPTY_PUB };
      let l: OrgLegalForm = { ...EMPTY_LEGAL };
      if (data) {
        p = {
          displayName: data.display_name || '',
          avatarUrl: data.avatar_url || '',
          coverUrl: data.cover_url || '',
          bio: data.bio || '',
          instagramUrl: data.instagram_url || '',
          websiteUrl: data.website_url || '',
          isPublic: data.is_public ?? true,
          canSellAlcohol: data.can_sell_alcohol ?? false,
          canSellAlcoholConfirmedAt: data.can_sell_alcohol_confirmed_at ?? null,
        };
        l = {
          city: data.city || '',
          legalName: lg?.legal_name || '',
          legalAddress: lg?.legal_address || '',
          siret: lg?.siret || '',
          rnaNumber: lg?.rna_number || '',
          vatNumber: lg?.vat_number || '',
          vatRegime: (lg?.vat_regime || '') as OrgVatRegime,
          billingEmail: lg?.billing_email || '',
        };
        setSlug(data.slug);
        setIsAssociation((data as { bde_verified?: boolean }).bde_verified === true);
        setGallery(Array.isArray(data.gallery_images) ? data.gallery_images : []);
        setGalleryCrops(parseGalleryCrops((data as { gallery_crops?: unknown }).gallery_crops));
        setNameChangedAt((data as { name_changed_at?: string | null }).name_changed_at ?? null);
        setHasRow(true);
      } else {
        const { data: prof } = await supabase.from('profiles')
          .select('organization_name, organization_logo_url').eq('id', user.id).maybeSingle();
        p = { ...p, displayName: prof?.organization_name || '', avatarUrl: prof?.organization_logo_url || '' };
      }
      setPub(p); setSavedPub(data ? p : { ...p, displayName: '' });
      setLegal(l); setSavedLegal(l);
      setLoading(false);
    })();
  }, [user?.id]);

  const renameLockedMsg = (d: Date) => t('est.err.renameLocked').replace('{date}', d.toLocaleDateString(language));

  /** Écrit la ligne : UPDATE d'abord, INSERT si elle manque (jamais d'upsert). */
  const writeRow = async (patch: TablesUpdate<'organizer_profiles'>, insertRow: () => TablesInsert<'organizer_profiles'>) => {
    if (!user) throw new Error('no_user');
    const { data: updated, error: updErr } = await supabase.from('organizer_profiles')
      .update(patch).eq('user_id', user.id).select('user_id');
    if (updErr) throw updErr;
    if (!updated || updated.length === 0) {
      const { error: insErr } = await supabase.from('organizer_profiles').insert(insertRow());
      if (insErr) throw insErr;
    }
    setHasRow(true);
  };

  const savePublic = async (): Promise<boolean> => {
    if (!user) return false;
    const name = pub.displayName.trim();
    if (!name) { toast.error(t('est.err.nameRequired')); return false; }
    const renaming = savedPub.displayName !== '' && name !== savedPub.displayName.trim();
    if (renaming && !renameConfirmedRef.current) {
      const lockedUntil = nextRenameAt(nameChangedAt);
      if (lockedUntil) { toast.error(renameLockedMsg(lockedUntil)); return false; }
      setRenameOpen(true);
      return false;
    }
    renameConfirmedRef.current = false;
    setSavingPub(true);
    try {
      const payload = orgPublicPayload(pub, new Date().toISOString());
      await writeRow(payload, () => ({ ...payload, ...orgLegalPayload(legal, legalLoadedRef.current), user_id: user.id, display_name: name }));
      const { error: profErr } = await supabase.from('profiles')
        .update({ organization_name: payload.display_name as string, organization_logo_url: (payload.avatar_url as string | null) })
        .eq('id', user.id);
      if (profErr) throw profErr;
      const { data: refreshed } = await supabase.from('organizer_profiles').select('slug').eq('user_id', user.id).maybeSingle();
      if (refreshed?.slug) setSlug(refreshed.slug);
      const saved: OrgPublicForm = {
        ...pub,
        displayName: name,
        canSellAlcoholConfirmedAt: (payload.can_sell_alcohol_confirmed_at as string | null) ?? null,
      };
      setPub(saved); setSavedPub(saved);
      pubGuard.markSaved(saved);
      uploads.settle([saved.avatarUrl, saved.coverUrl]);
      if (renaming) setNameChangedAt(new Date().toISOString());
      toast.success(t('est.saved'));
      return true;
    } catch (e) {
      const lockedUntil = parseRenameCooldownError(e);
      toast.error(lockedUntil ? renameLockedMsg(lockedUntil) : ((e as Error).message || t('owner.errorSaving')));
      return false;
    } finally {
      setSavingPub(false);
      setRenameOpen(false);
    }
  };

  const saveLegal = async (): Promise<boolean> => {
    if (!user) return false;
    if (!isValidRna(legal.rnaNumber)) { toast.error(t('est.err.rna')); return false; }
    if (!hasRow && !pub.displayName.trim()) {
      // La ligne n'existe pas encore : il faut un nom pour la créer.
      toast.error(t('est.err.nameFirst'));
      setTab('public');
      return false;
    }
    setSavingLegal(true);
    try {
      const payload = orgLegalPayload(legal, legalLoadedRef.current);
      await writeRow(payload, () => ({ ...orgPublicPayload(pub, new Date().toISOString()), ...payload, user_id: user.id, display_name: pub.displayName.trim() }));
      // Ligne créée par cette sous-page : elle a aussi écrit logo et bannière.
      if (!hasRow) uploads.settle([pub.avatarUrl, pub.coverUrl]);
      const saved: OrgLegalForm = { ...legal, rnaNumber: normalizeRna(legal.rnaNumber) };
      setLegal(saved); setSavedLegal(saved);
      legalGuard.markSaved(saved);
      toast.success(t('est.saved'));
      return true;
    } catch (e) {
      toast.error((e as Error).message || t('owner.errorSaving'));
      return false;
    } finally {
      setSavingLegal(false);
    }
  };

  const pubGuard = useUnsavedGuard({
    scope: 'org-public',
    label: t('est.tab.public'),
    ready: !loading,
    value: pub,
    onRestore: setPub,
    onSave: savePublic,
  });
  const legalGuard = useUnsavedGuard({
    scope: 'org-legal',
    label: t('est.tab.legal'),
    ready: !loading,
    value: legal,
    onRestore: setLegal,
    onSave: saveLegal,
  });

  const uploadImage = async (file: File, type: 'avatar' | 'cover'): Promise<string | null> => {
    if (!user) return null;
    if (!file.type.startsWith('image/')) { toast.error(t('est.err.format')); return null; }
    if (file.size > 8 * 1024 * 1024) { toast.error(t('est.err.tooHeavy')); return null; }
    setUploading(type);
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const path = `${user.id}/org-${type}-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from('profile-photos').upload(path, file, { upsert: true, contentType: file.type });
      if (error) throw error;
      // Chemin unique : pas de ?t= (il casserait les paramètres d'optimisation d'image).
      const url = supabase.storage.from('profile-photos').getPublicUrl(path).data.publicUrl;
      uploads.track(url);
      return url;
    } catch (e) {
      toast.error((e as Error).message || t('owner.errorSaving'));
      return null;
    } finally {
      setUploading(null);
    }
  };

  const writeGallery = async (next: string[], crops: GalleryCrops): Promise<boolean> => {
    if (!user) return false;
    const { data, error } = await supabase.from('organizer_profiles')
      .update({ gallery_images: next, gallery_crops: galleryCropsToJson(crops) })
      .eq('user_id', user.id).select('user_id');
    if (error || !data || data.length === 0) return false;
    setGallery(next); setGalleryCrops(crops);
    return true;
  };

  if (loading || !user) return <OwnerPageSkeleton variant="form" />;

  const pagePath = slug ? `/o/${slug}` : null;
  const pageUrl = slug ? `${BASE_URL}/o/${slug}` : null;
  const go = goLiveState({
    live: hasRow && savedPub.isPublic,
    loading: signals.loading || stripe.loading,
    profileComplete: isPublicProfileComplete({
      logoUrl: savedPub.avatarUrl, coverUrl: savedPub.coverUrl, city: savedLegal.city, description: savedPub.bio,
    }),
    hasEvent: signals.hasEvent,
    saleOpen: signals.saleOpen,
    // La lecture du profil a échoué : impossible à vérifier, jamais « Relier Stripe » à tort.
    paymentsReady: signals.payments === null ? (stripe.canSell ? true : null) : stripe.canSell,
  });
  const onlyCityMissing = !!savedPub.avatarUrl && !!savedPub.coverUrl && !!savedPub.bio.trim() && !savedLegal.city.trim();
  const saving = tab === 'public' ? savingPub : savingLegal;

  const actions = (
    <div className="flex items-center gap-2">
      {pagePath && <OrgButton size="sm" href={pagePath}><ExternalLink className="h-4 w-4" /><span className="hidden sm:inline">{t('est.viewPage')}</span></OrgButton>}
      <SaveButton onClick={() => { void (tab === 'public' ? savePublic() : saveLegal()); }} saving={saving} label={t('est.save')} />
    </div>
  );

  const subline = [pageUrl?.replace(/^https?:\/\//, '') ?? t('est.pub.noUrl'), savedLegal.city || null].filter(Boolean).join(' · ');

  return (
    <SettingsShell
      shell="org"
      title={t('est.title.org')}
      subtitle={tab === 'public' ? t('est.sub.public') : t('est.sub.legal')}
      actions={actions}
      tabs={<UnderlineTabs value={tab} onChange={setTab} items={[{ value: 'public', label: t('est.tab.public') }, { value: 'legal', label: t('est.tab.legal') }]} />}
    >
      <GoLiveFrise
        state={go}
        scope="organizer"
        featuredTitle={signals.featuredTitle}
        saleKinds={signals.saleKinds}
        hiddenHint={t('est.go.subHiddenOrg')}
        onRetry={() => { signals.retry(); void stripe.refresh(); }}
        retrying={signals.retrying}
        actions={{
          profile: { label: t('est.go.cta.profile'), onClick: () => setTab(onlyCityMissing ? 'legal' : 'public') },
          event: { label: t('est.go.cta.event'), to: '/organizer-app/events?new=1' },
          sale: { label: t('est.go.cta.sale'), to: signals.saleEventId ? `/organizer-app/events?edit=${signals.saleEventId}` : `/organizer-app/events?new=1` },
          payments: { label: t('est.go.cta.payments'), to: '/organizer-app/payments' },
        }}
      />

      {tab === 'public' ? (
        // Colonne de gauche plafonnée à 600 px : la bannière 4:3 garde le format
        // client sans rendre la page interminable sur grand écran.
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,600px)_minmax(0,1fr)]">
          <div className="flex w-full min-w-0 max-w-[600px] flex-col gap-4">
            <Card pad={false}>
              <PublicHero
                coverUrl={pub.coverUrl}
                onPickCover={(f) => { setPendingFile(f); setCropperType('cover'); }}
                onPickLogo={(f) => { setPendingFile(f); setCropperType('avatar'); }}
                logoUrl={pub.avatarUrl}
                uploadingCover={uploading === 'cover'}
                uploadingLogo={uploading === 'avatar'}
                name={pub.displayName}
                onName={(v) => setPub((s) => ({ ...s, displayName: v }))}
                nameLabel={t('est.pub.nameOrg')}
                namePlaceholder={t('est.pub.nameOrg')}
                subline={subline}
              />
              <div className="px-5 pb-5 pt-2 sm:px-[22px]">
                <Field label={t('est.pub.description')}>
                  <DarkTextarea value={pub.bio} onChange={(v) => setPub((s) => ({ ...s, bio: v }))} rows={4} placeholder={t('est.pub.bioPlaceholder')} />
                </Field>
                {/* Pilier boissons en pause : attestation masquée, conservée (voir src/lib/drinksPillar.ts). */}
                {DRINKS_PILLAR_LIVE && (
                  <div className="mt-3 flex items-center justify-between gap-3 rounded-xl p-3" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
                    <div>
                      <p style={{ color: T1, fontSize: 13, fontWeight: 540 }}>{t('est.pub.alcohol')}</p>
                      <p className="mt-0.5" style={{ color: T3, fontSize: 11.5 }}>{t('est.pub.alcoholDesc')}</p>
                    </div>
                    <Switch checked={pub.canSellAlcohol} onCheckedChange={(v) => setPub((s) => ({ ...s, canSellAlcohol: v }))} />
                  </div>
                )}
              </div>
            </Card>
            <Card title={t('owner.galleryImages')} aside={t('est.pub.galleryMax')}>
              <Note className="mb-3">{t('est.pub.galleryOrgDesc')}</Note>
              <GalleryPhotosEditor
                images={gallery}
                crops={galleryCrops}
                max={GALLERY_MAX}
                storage={{ bucket: 'profile-photos', folder: `${user.id}/org-gallery` }}
                persist={writeGallery}
                disabled={!hasRow}
              />
              {!hasRow && <Note className="mt-2">{t('est.pub.saveFirst')}</Note>}
            </Card>
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <Card title={t('est.pub.socials')}>
              <Field label="Instagram"><DarkInput value={pub.instagramUrl} onChange={(v) => setPub((s) => ({ ...s, instagramUrl: v }))} placeholder="https://instagram.com/…" /></Field>
              <Field label={t('est.pub.website')}><DarkInput value={pub.websiteUrl} onChange={(v) => setPub((s) => ({ ...s, websiteUrl: v }))} placeholder="https://…" /></Field>
            </Card>
            <Card title={t('est.pub.linkTitle')}>
              {pageUrl ? <PageLinkRow url={pageUrl} /> : <Note>{t('est.pub.noUrl')}</Note>}
            </Card>
            <Card title={t('est.pub.visibility')}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p style={{ color: T1, fontSize: 13.5, fontWeight: 600 }}>{t('est.tab.public')}</p>
                  <Note>{t('est.pub.visibilityDesc')}</Note>
                </div>
                <Switch checked={pub.isPublic} onCheckedChange={(v) => setPub((s) => ({ ...s, isPublic: v }))} />
              </div>
            </Card>
            <ProfileTrackedLinksCard organizerUserId={user.id} slug={slug} />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-4">
            {legalUnavailable && (
              <Card><p style={{ color: RED, fontSize: 12.5 }}>{t('est.legal.unavailable')}</p></Card>
            )}
            <Card title={t('owner.cityLabel')}>
              <DarkInput value={legal.city} onChange={(v) => setLegal((s) => ({ ...s, city: v }))} placeholder={t('owner.cityPlaceholder')} />
            </Card>
            <Card title={t('est.legal.company')}>
              {isAssociation && (
                <div className="mb-3 rounded-lg px-3 py-2.5" style={{ background: 'rgb(var(--ink)/0.04)', border: `1px solid ${BORDER}` }}>
                  <p style={{ color: T1, fontSize: 12.5, fontWeight: 600 }}>{t('est.legal.assoTitle')}</p>
                  <p className="mt-0.5" style={{ color: T3, fontSize: 11.5, lineHeight: 1.5 }}>{t('est.legal.assoBody')}</p>
                </div>
              )}
              <Field label={t('est.legal.legalNameOrg')}>
                <DarkInput value={legal.legalName} onChange={(v) => setLegal((s) => ({ ...s, legalName: v }))} placeholder={isAssociation ? t('est.legal.legalNameAssoPh') : 'VIDA EVENTS SAS'} />
              </Field>
              <Field label={t('est.legal.hqAddress')}>
                <DarkTextarea rows={2} value={legal.legalAddress} onChange={(v) => setLegal((s) => ({ ...s, legalAddress: v }))} placeholder="12 rue Exemple, 75001 Paris, France" />
              </Field>
              <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-2">
                <Field label="SIRET"><DarkInput value={legal.siret} onChange={(v) => setLegal((s) => ({ ...s, siret: v }))} placeholder="123 456 789 00010" /></Field>
                <Field label={<>{t('est.legal.rna')}<Opt>{t('est.legal.rnaOpt')}</Opt></>}>
                  <DarkInput value={legal.rnaNumber} onChange={(v) => setLegal((s) => ({ ...s, rnaNumber: v }))} placeholder="W801234567" />
                </Field>
              </div>
            </Card>
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <Card title={t('est.legal.vatInvoices')}>
              <Field label={<>{t('est.legal.vatNumber')}<Opt>{t('est.legal.vatEmpty')}</Opt></>}>
                <DarkInput value={legal.vatNumber} onChange={(v) => setLegal((s) => ({ ...s, vatNumber: v }))} placeholder="FR12345678901" />
              </Field>
              <Field label={t('est.legal.vatRegime')}>
                <DarkSelect value={legal.vatRegime} onChange={(v) => setLegal((s) => ({ ...s, vatRegime: v as OrgVatRegime }))}>
                  <option value="" style={{ background: 'var(--sf-0a0a0c)' }}>{isAssociation ? t('est.legal.vat.autoAsso') : t('est.legal.vat.auto')}</option>
                  <option value="subject" style={{ background: 'var(--sf-0a0a0c)' }}>{t('est.legal.vat.subject')}</option>
                  <option value="franchise" style={{ background: 'var(--sf-0a0a0c)' }}>{t('est.legal.vat.franchise')}</option>
                  <option value="exempt_association" style={{ background: 'var(--sf-0a0a0c)' }}>{t('est.legal.vat.exempt')}</option>
                </DarkSelect>
              </Field>
              <Field label={t('est.legal.billingEmail')}>
                <DarkInput type="email" value={legal.billingEmail} onChange={(v) => setLegal((s) => ({ ...s, billingEmail: v }))} placeholder="compta@exemple.com" />
              </Field>
            </Card>
            <Card title={t('est.legal.whyTitle')}>
              <Note>{t('est.legal.whyBody')}</Note>
            </Card>
          </div>
        </div>
      )}

      <ImageCropperDialog
        open={cropperType !== null}
        onOpenChange={(o) => { if (!o) { setCropperType(null); setPendingFile(null); } }}
        imageFile={pendingFile}
        aspectRatio={cropperType === 'cover' ? 4 / 3 : 1}
        shape="rect"
        outputSize={cropperType === 'avatar' ? 512 : 1500}
        title={cropperType === 'avatar' ? t('est.crop.logo') : t('est.crop.banner')}
        helperText={t('est.crop.help')}
        onCrop={async (cropped) => {
          const type = cropperType;
          setCropperType(null);
          setPendingFile(null);
          if (!type) return;
          const url = await uploadImage(cropped, type);
          if (url) setPub((s) => (type === 'avatar' ? { ...s, avatarUrl: url } : { ...s, coverUrl: url }));
        }}
      />
      <RenameConfirmDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        currentName={savedPub.displayName}
        newName={pub.displayName.trim()}
        links={slug ? [{ from: `${window.location.origin}/o/${slug}`, to: `${window.location.origin}/o/${slugifyName(pub.displayName)}` }] : undefined}
        onConfirm={async () => { renameConfirmedRef.current = true; await savePublic(); }}
        confirming={savingPub}
      />
    </SettingsShell>
  );
}
