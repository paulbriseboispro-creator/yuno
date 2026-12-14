/**
 * « Demander mon plan 3D » / « Demander la mise à jour de ma 3D » (maquette, fenêtre de `p1` et `p4`) : contact
 * pré-rempli (nom, téléphone avec le pays, e-mail), message facultatif, résumé du plan envoyé. Organisateur (D7) : il
 * choisit le plan envoyé, celui de la soirée de l'en-tête ou un de ses plans enregistrés.
 */
import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { PhoneInputWithCountry } from '@/components/PhoneInputWithCountry';
import { toPlanV2 } from '../../lib/plan';
import { useSavedPlans } from '../../plan/usePlanData';
import type { VipScope } from '../../lib/types';
import { requestVip3d, vip3dErrorCode } from '../api';
import type { Vip3dState } from '../types';
import { contactReady, vip3dErrorKey } from './model';
import { usePlan3dT } from './i18n';
import { fieldClass, fieldStyle, Modal, ModalActions, ModalField, ModalSum, PBtn } from './ui3d';

export interface Vip3dRequestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scope: VipScope;
  state: Vip3dState | null;
  update: boolean;
  /** Organisateur : la soirée de l'en-tête (son plan est proposé en premier). */
  event: { id: string; title: string } | null;
  onSent: () => void;
}

type Source = { kind: 'event'; id: string } | { kind: 'saved'; id: string };

function summary(layout: unknown) {
  const plan = toPlanV2(layout);
  return { tables: plan.tables.length, categories: new Set(plan.tables.map((x) => x.zoneId).filter(Boolean)).size };
}

export function Vip3dRequestDialog(p: Vip3dRequestDialogProps) {
  const { t, date } = usePlan3dT();
  const isOrg = !p.scope.venueId;
  const saved = useSavedPlans(p.scope);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [source, setSource] = useState<Source | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Pré-remplissage à chaque ouverture (profil de la personne connectée, rendu par la base).
  useEffect(() => {
    if (!p.open) return;
    setName(p.state?.contact.name ?? '');
    setPhone(p.state?.contact.phone ?? '');
    setEmail(p.state?.contact.email ?? '');
    setMessage('');
    setError(null);
  }, [p.open, p.state?.contact.name, p.state?.contact.phone, p.state?.contact.email]);

  const eventPlan = isOrg && p.event && p.state?.plan && p.state.plan.tables > 0 ? p.state.plan : null;
  const savedPlans = useMemo(() => (isOrg ? (saved.data ?? []).filter((sp) => summary(sp.layout).tables > 0) : []), [isOrg, saved.data]);
  useEffect(() => {
    if (!p.open || !isOrg) return;
    setSource((s) => s ?? (eventPlan && p.event ? { kind: 'event', id: p.event.id } : savedPlans[0] ? { kind: 'saved', id: savedPlans[0].id } : null));
  }, [p.open, isOrg, eventPlan, p.event, savedPlans]);
  useEffect(() => { if (!p.open) setSource(null); }, [p.open]);

  // Résumé « Plan envoyé ».
  let planLine: string | null = null;
  if (!isOrg && p.state?.plan) {
    planLine = t('vip.plan3d.req.planLine', { date: date(p.state.plan.updated_at), n: p.state.plan.tables, c: p.state.plan.categories });
  } else if (source?.kind === 'event' && eventPlan) {
    planLine = t('vip.plan3d.req.planLine', { date: date(eventPlan.updated_at), n: eventPlan.tables, c: eventPlan.categories });
  } else if (source?.kind === 'saved') {
    const sp = savedPlans.find((x) => x.id === source.id);
    if (sp) { const s = summary(sp.layout); planLine = t('vip.plan3d.req.planLine', { date: date(sp.updated_at), n: s.tables, c: s.categories }); }
  }
  const noPlan = !planLine;

  const send = async () => {
    setError(null);
    if (!contactReady({ name, phone, email })) { setError(t('vip.plan3d.ask.contactMissing')); return; }
    setBusy(true);
    try {
      await requestVip3d(
        { venueId: p.scope.venueId, organizerUserId: p.scope.organizerUserId },
        {
          eventId: source?.kind === 'event' ? source.id : null,
          savedPlanId: source?.kind === 'saved' ? source.id : null,
          contactName: name.trim(),
          contactPhone: phone.trim() || null,
          contactEmail: email.trim() || null,
          message: message.trim() || null,
        },
      );
      toast.success(t('vip.plan3d.ask.sent'));
      p.onSent();
      p.onOpenChange(false);
    } catch (e) {
      setError(t(vip3dErrorKey(vip3dErrorCode(e), e instanceof Error ? e.message : null)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={p.open} onOpenChange={(o) => { if (!busy) p.onOpenChange(o); }}
      title={t(p.update ? 'vip.plan3d.ask.titleUpdate' : 'vip.plan3d.ask.title')} lead={t(p.update ? 'vip.plan3d.ask.leadUpdate' : 'vip.plan3d.ask.lead')}>
      <ModalField label={t('vip.plan3d.ask.contact')}>
        <input value={name} maxLength={120} autoComplete="name" onChange={(e) => setName(e.target.value)} className={fieldClass} style={fieldStyle} />
      </ModalField>
      <ModalField label={t('vip.plan3d.ask.phone')}>
        <PhoneInputWithCountry value={phone} onChange={setPhone} />
      </ModalField>
      <ModalField label={t('vip.plan3d.ask.email')}>
        <input type="email" value={email} maxLength={200} autoComplete="email" onChange={(e) => setEmail(e.target.value)} className={fieldClass} style={fieldStyle} />
      </ModalField>
      <ModalField label={t('vip.plan3d.ask.message')}>
        <textarea value={message} maxLength={2000} placeholder={t('vip.plan3d.ask.messagePh')} onChange={(e) => setMessage(e.target.value)}
          className={`${fieldClass} h-[70px] resize-none`} style={fieldStyle} />
      </ModalField>
      {/* Organisateur (D7) : quel plan envoyer. Hors maquette, qui ne montre que le club. */}
      {isOrg && (eventPlan || savedPlans.length > 0) && (
        <ModalField label={t('vip.plan3d.req.planSent')}>
          <select value={source ? `${source.kind}:${source.id}` : ''} onChange={(e) => { const [kind, id] = e.target.value.split(':'); setSource({ kind: kind as Source['kind'], id }); }}
            className={fieldClass} style={fieldStyle}>
            {eventPlan && p.event && <option value={`event:${p.event.id}`}>{t('vip.plan3d.ask.planEvent', { title: p.event.title })}</option>}
            {savedPlans.map((sp) => <option key={sp.id} value={`saved:${sp.id}`}>{t('vip.plan3d.ask.planSaved', { name: sp.name })}</option>)}
          </select>
        </ModalField>
      )}
      {noPlan
        ? <p className="mt-[14px] text-[13px]" style={{ color: 'var(--acc-fbbf24)' }}>{t('vip.plan3d.intro.noPlan')}</p>
        : <ModalSum rows={[{ label: t('vip.plan3d.req.planSent'), value: planLine }]} />}
      {error && <p role="alert" className="mt-3 text-[12.5px]" style={{ color: 'var(--acc-ff5c63)' }}>{error}</p>}
      <ModalActions>
        <PBtn tone="ghost" disabled={busy} onClick={() => p.onOpenChange(false)}>{t('vip.plan3d.ask.cancel')}</PBtn>
        <PBtn tone="pri" disabled={busy || noPlan} onClick={() => void send()}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}{t('vip.plan3d.ask.send')}
        </PBtn>
      </ModalActions>
    </Modal>
  );
}
