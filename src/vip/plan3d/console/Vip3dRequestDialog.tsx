/**
 * « Demander mon plan 3D » / « Demander la mise à jour de ma 3D » (maquette, fenêtre de `p1` et `p4`) : contact
 * pré-rempli (nom, téléphone avec le pays, e-mail), message facultatif, résumé du plan envoyé. Organisateur (D7) : il
 * choisit le plan envoyé, celui de la soirée de l'en-tête ou un de ses plans enregistrés.
 */
import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { PhoneInputWithCountry } from '@/components/PhoneInputWithCountry';
import { toPlanV2 } from '../../lib/plan';
import { BORDER, INK } from '../../plan/format';
import { Btn, Field, TextInput } from '../../plan/ui';
import { useSavedPlans } from '../../plan/usePlanData';
import type { VipScope } from '../../lib/types';
import { requestVip3d, vip3dErrorCode } from '../api';
import type { Vip3dState } from '../types';
import { contactReady, vip3dErrorKey } from './model';
import { usePlan3dT } from './i18n';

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

  const inputStyle = { background: INK(0.04), color: INK(0.95), border: `1px solid ${INK(0.1)}` };

  return (
    <Dialog open={p.open} onOpenChange={(o) => { if (!busy) p.onOpenChange(o); }}>
      <DialogContent className="max-h-[92vh] max-w-md overflow-y-auto">
        <DialogTitle className="text-[18px] font-semibold leading-tight">{t(p.update ? 'vip.plan3d.ask.titleUpdate' : 'vip.plan3d.ask.title')}</DialogTitle>
        <DialogDescription className="text-[13px]">{t(p.update ? 'vip.plan3d.ask.leadUpdate' : 'vip.plan3d.ask.lead')}</DialogDescription>

        <div>
          <Field label={t('vip.plan3d.ask.contact')}>
            <TextInput value={name} maxLength={120} autoComplete="name" onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t('vip.plan3d.ask.phone')}>
            <PhoneInputWithCountry value={phone} onChange={setPhone} />
          </Field>
          <Field label={t('vip.plan3d.ask.email')}>
            <TextInput type="email" value={email} maxLength={200} autoComplete="email" onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label={t('vip.plan3d.ask.message')}>
            <textarea value={message} maxLength={2000} rows={3} placeholder={t('vip.plan3d.ask.messagePh')} onChange={(e) => setMessage(e.target.value)}
              className="w-full resize-none rounded-[10px] px-3 py-2 text-[14px] outline-none" style={inputStyle} />
          </Field>

          {isOrg && (eventPlan || savedPlans.length > 0) && (
            <Field label={t('vip.plan3d.req.planSent')}>
              <select value={source ? `${source.kind}:${source.id}` : ''} onChange={(e) => { const [kind, id] = e.target.value.split(':'); setSource({ kind: kind as Source['kind'], id }); }}
                className="h-10 w-full rounded-[10px] px-2 text-[13.5px]" style={inputStyle}>
                {eventPlan && p.event && <option value={`event:${p.event.id}`}>{t('vip.plan3d.ask.planEvent', { title: p.event.title })}</option>}
                {savedPlans.map((sp) => <option key={sp.id} value={`saved:${sp.id}`}>{t('vip.plan3d.ask.planSaved', { name: sp.name })}</option>)}
              </select>
            </Field>
          )}

          <div className="mt-4 rounded-[12px] px-3.5 py-2.5 text-[13px]" style={{ background: INK(0.04), border: `1px solid ${BORDER}` }}>
            {noPlan ? (
              <span style={{ color: 'var(--acc-fbbf24)' }}>{t('vip.plan3d.intro.noPlan')}</span>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <span style={{ color: INK(0.55) }}>{t('vip.plan3d.req.planSent')}</span>
                <b className="text-right" style={{ color: INK(0.95) }}>{planLine}</b>
              </div>
            )}
          </div>

          {error && <p role="alert" className="mt-3 text-[12.5px]" style={{ color: 'var(--acc-ff5c63)' }}>{error}</p>}

          <div className="mt-5 flex justify-end gap-2">
            <Btn tone="ghost" disabled={busy} onClick={() => p.onOpenChange(false)}>{t('vip.plan3d.ask.cancel')}</Btn>
            <Btn tone="primary" disabled={busy || noPlan} onClick={() => void send()}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}{t('vip.plan3d.ask.send')}
            </Btn>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
