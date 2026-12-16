import { Check, LifeBuoy, Loader2, ShieldOff, X } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { OrgButton, OrgCard, OrgPill, OrgSectionLabel, T1, T2, T3, INNER_BG, BORDER } from '@/components/org-ui';
import type { GrantRow, SessionRow } from './useSupportAccess';

/**
 * L'état de l'accès (maquette Réglages › Assistance, carte « Accès ») : aucun
 * accès, accès accordé, session en cours, et une demande en attente. Une
 * demande peut arriver PENDANT qu'un accès est actif ou qu'une session tourne
 * (rien ne l'interdit en base) : les deux cartes s'affichent alors, l'accès
 * d'abord, et « Couper l'accès » reste toujours visible tant qu'un accès vit
 * (revue I2). En session d'assistance ou en aperçu démo, les cartes se lisent
 * sans boutons : l'accord est celui du titulaire, le serveur refuserait.
 */
export function SupportAccessCard({
  pending,
  active,
  liveSession,
  acting,
  readOnly,
  fmtDate,
  onApprove,
  onRefuse,
  onRevoke,
  onAsk,
}: {
  pending: GrantRow | null;
  active: GrantRow | null;
  liveSession: SessionRow | null;
  acting: boolean;
  readOnly: boolean;
  fmtDate: (iso: string) => string;
  onApprove: (g: GrantRow) => void;
  onRefuse: (g: GrantRow) => void;
  onRevoke: (g: GrantRow) => void;
  onAsk: () => void;
}) {
  const { t } = useLanguage();

  const pendingCard = pending && (
      <OrgCard style={{ padding: 20, borderColor: 'rgba(232,25,44,0.35)' }}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <OrgSectionLabel>{t('supj.accessLab')}</OrgSectionLabel>
            <p style={{ color: T1, fontSize: 19, fontWeight: 650, marginTop: 5, letterSpacing: '-0.01em' }}>{t('supportAccess.pendingTitle')}</p>
            <p style={{ color: T2, fontSize: 13, lineHeight: 1.5, marginTop: 3 }}>{t('supportAccess.pendingDesc')}</p>
          </div>
          <OrgPill tone="warn" dot>{t('supportAccess.status.pending')}</OrgPill>
        </div>
        {pending.reason && (
          <p className="mt-3 rounded-xl px-3 py-2 text-[12.5px] italic" style={{ background: INNER_BG, border: `1px solid ${BORDER}`, color: T2 }}>
            « {pending.reason} »
          </p>
        )}
        {!readOnly && (
          <div className="mt-4 flex flex-wrap gap-2">
            <OrgButton variant="primary" onClick={() => onApprove(pending)} disabled={acting}>
              {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              {t('supportAccess.acceptCta')}
            </OrgButton>
            <OrgButton onClick={() => onRefuse(pending)} disabled={acting}>
              <X className="h-4 w-4" />
              {t('supportAccess.refuseCta')}
            </OrgButton>
          </div>
        )}
      </OrgCard>
  );

  if (active || liveSession) {
    const since = active ? fmtDate(active.approved_at ?? active.created_at) : '';
    const sub = !active ? '' : active.expires_at
      ? t('supj.activeUntil').replace('{date}', since).replace('{end}', fmtDate(active.expires_at))
      : t('supj.activeSince').replace('{date}', since);
    return (
      <>
      <OrgCard style={{ padding: 20 }}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <OrgSectionLabel>{t('supj.accessLab')}</OrgSectionLabel>
            <p style={{ color: T1, fontSize: 19, fontWeight: 650, marginTop: 5, letterSpacing: '-0.01em' }}>
              {liveSession ? t('supportAccess.stateLive') : t('supportAccess.stateActive')}
            </p>
            <p style={{ color: T2, fontSize: 13, lineHeight: 1.5, marginTop: 3 }}>
              {liveSession ? t('supportAccess.stateLiveDesc') : sub}
            </p>
          </div>
          {liveSession
            ? <OrgPill tone="warn" dot>{t('supj.tag.live')}</OrgPill>
            : <OrgPill tone="success" dot>{t('supportAccess.status.active')}</OrgPill>}
        </div>
        {!readOnly && active && (
          <div className="mt-4 flex flex-wrap gap-2">
            <OrgButton variant="danger" onClick={() => onRevoke(active)} disabled={acting}>
              <ShieldOff className="h-4 w-4" />
              {t('supportAccess.revokeCta')}
            </OrgButton>
          </div>
        )}
      </OrgCard>
      {pendingCard}
      </>
    );
  }

  if (pendingCard) return pendingCard;

  return (
    <OrgCard style={{ padding: 20 }}>
      <OrgSectionLabel>{t('supj.accessLab')}</OrgSectionLabel>
      <p style={{ color: T1, fontSize: 19, fontWeight: 650, marginTop: 5, letterSpacing: '-0.01em' }}>{t('supportAccess.stateOff')}</p>
      <p style={{ color: T2, fontSize: 13, lineHeight: 1.5, marginTop: 3 }}>{t('supj.offDesc')}</p>
      {!readOnly && (
        <div className="mt-4 flex flex-wrap gap-2">
          <OrgButton variant="primary" onClick={onAsk} disabled={acting}>
            {acting ? <Loader2 className="h-4 w-4 animate-spin" /> : <LifeBuoy className="h-4 w-4" />}
            {t('supj.ask')}
          </OrgButton>
        </div>
      )}
      <p style={{ color: T3, fontSize: 12, lineHeight: 1.5, marginTop: 12 }}>{t('supj.askHint')}</p>
    </OrgCard>
  );
}
