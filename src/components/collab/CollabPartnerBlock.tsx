import { useEffect, useState } from 'react';
import { Check, Eye, Loader2, Mail, Plus, Search, TriangleAlert, X } from 'lucide-react';
import { DarkInput, RED, T1, T2, T3, BORDER, INNER_BG } from '@/components/org-ui';
import { searchCoorgPartners, type CoorgPartnerCandidate } from '@/lib/coorg';
import {
  emailInviteKinds, partnerAsksMoney, principalKindFor,
  type CollabHandles, type InviteContext, type MoneyTo, type PartnerDraft,
} from '@/lib/collabInvite';
import { PartyAvatar, useCoorgT } from '@/components/coorg/coorgUi';
import type { GuestSpaceLanguage } from '@/lib/guestSpace';

/** Le second ensemble (page, affiche, line-up, promoteurs) : « Promotion », choisi par Paul le 30/11. */
const SECOND_SET: [string, string, string] = ['Promotion', 'Promotion', 'Promoción'];

const AMBER = 'var(--acc-f2b23c)';

/**
 * « Avec quel club ? » / « Avec quel organisateur ? » — parcours v3 (décisions
 * de Paul du 30/11). Trois questions et rien d'autre : avec qui (sur Yuno, ou
 * par email en compte complet / espace invité), ce que le partenaire gère, qui
 * reçoit l'argent. Pas de rôle, pas de mode, pas de contrat, pas de pourcentage.
 * Les règles sont dans `collabInvite.ts` (parcours v3), testées.
 */
export function CollabPartnerBlock({
  lead, ctx, partner, onPartner, handles, onHandles, moneyTo, onMoneyTo, excludeKeys = [], guestLanguage = 'fr', onAddOther,
}: {
  lead: 'organizer' | 'venue';
  ctx: InviteContext;
  partner: PartnerDraft | null;
  onPartner: (d: PartnerDraft | null) => void;
  handles: CollabHandles;
  onHandles: (h: CollabHandles) => void;
  moneyTo: MoneyTo;
  onMoneyTo: (m: MoneyTo) => void;
  excludeKeys?: string[];
  guestLanguage?: GuestSpaceLanguage;
  /** « Ajouter une autre organisation » : la co-organisation à plusieurs, inchangée. */
  onAddOther?: () => void;
}) {
  const { t } = useCoorgT();
  const kind = principalKindFor(lead);
  const isClub = kind === 'venue';
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CoorgPartnerCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [emailMode, setEmailMode] = useState(false);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [emailChoice, setEmailChoice] = useState<'full' | 'guest'>('full');
  const kinds = emailInviteKinds(lead, ctx);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || emailMode) { setResults([]); setSearching(false); return; }
    let cancelled = false;
    setSearching(true);
    const h = setTimeout(async () => {
      try {
        const rows = await searchCoorgPartners(q);
        if (!cancelled) setResults((rows ?? []).filter((r) => r.kind === kind && !excludeKeys.includes(`${r.kind}:${r.id}`)));
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 250);
    return () => { cancelled = true; clearTimeout(h); };
  }, [query, emailMode, kind, excludeKeys]);

  // Un choix « compte complet » impossible (soirée privée) retombe sur l'espace invité.
  useEffect(() => {
    if (!kinds.full && kinds.guest) setEmailChoice('guest');
  }, [kinds.full, kinds.guest]);

  const pName = partner ? (partner.name || (partner.source === 'email' ? partner.email : '')) : '';
  const second = t(...SECOND_SET);
  const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  const noMatch = query.trim().length >= 2 && !searching && results.length === 0;

  const pickYuno = (r: CoorgPartnerCandidate) => {
    if (!ctx.principalOpen) return;
    onPartner({ source: 'yuno', kind: r.kind, id: r.id, name: r.name, avatar_url: r.avatar_url, city: r.city, role: 'principal' });
    setQuery(''); setResults([]);
  };
  const pickEmail = () => {
    const role = emailChoice === 'full' && kinds.full ? 'principal' : 'guest';
    onPartner({
      source: 'email', kind, email: email.trim(), name: name.trim(), role,
      // Espace invité : montants toujours montrés (transparence), pas de contrat, porte aux deux.
      guestLang: guestLanguage, guestRevenue: true, guestPlaces: 0, guestContract: null,
      guestDoor: kind === 'venue' ? 'both' : undefined,
    });
    setEmailMode(false); setQuery(''); setEmail(''); setName('');
  };
  const openEmail = () => {
    setEmailMode(true);
    if (query.includes('@')) setEmail(query.trim()); else setName(query.trim());
  };

  // ── Partenaire choisi ───────────────────────────────────────────────────
  if (partner) {
    const asks = partnerAsksMoney(partner);
    const chip = (key: keyof CollabHandles, text: string) => {
      const on = handles[key];
      return (
        <button type="button" onClick={() => onHandles({ ...handles, [key]: !on })}
          className="inline-flex h-9 items-center gap-2 rounded-full px-3.5 transition-colors"
          style={{ border: `1px solid ${on ? 'rgba(232,25,44,0.45)' : BORDER}`, background: on ? 'rgba(232,25,44,0.08)' : INNER_BG, color: on ? T1 : T2, fontSize: 13, fontWeight: 560 }}>
          <span className="flex h-4 w-4 items-center justify-center rounded-[5px]"
            style={on ? { background: RED, border: `1px solid ${RED}` } : { border: `1.5px solid ${T3}` }}>
            {on && <Check className="h-3 w-3 text-snow" />}
          </span>
          {text}
        </button>
      );
    };
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3 rounded-xl px-3 py-2.5" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
          {partner.source === 'yuno'
            ? <PartyAvatar name={partner.name} url={partner.avatar_url} kind={partner.kind} size={34} />
            : <PartyAvatar name={pName} kind={partner.kind} size={34} />}
          <div className="min-w-0 flex-1">
            <p className="truncate" style={{ color: T1, fontSize: 13.5, fontWeight: 600 }}>{pName}</p>
            <p className="truncate" style={{ color: T3, fontSize: 11.5 }}>
              {partner.source === 'yuno'
                ? [isClub ? t('Club', 'Club', 'Club') : t('Organisateur', 'Organizer', 'Organizador'), partner.city, t('sur Yuno', 'on Yuno', 'en Yuno')].filter(Boolean).join(' · ')
                : `${partner.role === 'guest' ? t('Espace invité', 'Guest space', 'Espacio invitado') : t('Compte complet', 'Full account', 'Cuenta completa')} · ${partner.email}`}
            </p>
          </div>
          <button type="button" onClick={() => onPartner(null)} className="rounded-lg p-1.5" style={{ color: T3 }} aria-label={t('Retirer', 'Remove', 'Quitar')}>
            <X className="h-4 w-4" />
          </button>
        </div>

        {asks ? (
          <>
            <div className="space-y-2">
              <p style={{ color: T1, fontSize: 12.5, fontWeight: 600 }}>{t(`${pName} s’occupe de`, `${pName} handles`, `${pName} se encarga de`)}</p>
              <div className="flex flex-wrap gap-2">
                {chip('operations', t('Opérations', 'Operations', 'Operaciones'))}
                {chip('design', second)}
              </div>
              <p style={{ color: T3, fontSize: 11.5, lineHeight: 1.5 }}>
                {t('Opérations : billets, tables VIP, porte.', 'Operations: tickets, VIP tables, door.', 'Operaciones: entradas, mesas VIP, puerta.')}<br />
                {t(`${second} : page, affiche, line-up, promoteurs.`, `${second}: page, poster, line-up, promoters.`, `${second}: página, cartel, line-up, promotores.`)}<br />
                {t('Tu gardes la main sur tout.', 'You keep control of everything.', 'Tú mantienes el control de todo.')}
              </p>
            </div>
            <div className="space-y-2">
              <p style={{ color: T1, fontSize: 12.5, fontWeight: 600 }}>{t('Qui reçoit l’argent ?', 'Who receives the money?', '¿Quién recibe el dinero?')}</p>
              <div className="grid grid-cols-2 gap-1 rounded-xl p-1" role="radiogroup" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
                {([['creator', t('Toi', 'You', 'Tú')], ['partner', pName]] as const).map(([v, txt]) => (
                  <button key={v} type="button" role="radio" aria-checked={moneyTo === v} onClick={() => onMoneyTo(v)}
                    className="h-9 truncate rounded-lg px-3 transition-colors"
                    style={{ background: moneyTo === v ? 'rgb(var(--ink)/0.1)' : 'transparent', color: moneyTo === v ? T1 : T2, fontSize: 13, fontWeight: moneyTo === v ? 600 : 500 }}>
                    {txt}
                  </button>
                ))}
              </div>
              <p className="flex items-center gap-1.5" style={{ color: 'var(--acc-34d399)', fontSize: 11.5 }}>
                <Eye className="h-3.5 w-3.5 flex-none" />
                {moneyTo === 'creator'
                  ? t(`${pName} voit toutes les ventes et les revenus.`, `${pName} sees every sale and all revenue.`, `${pName} ve todas las ventas e ingresos.`)
                  : t('Tu vois toutes les ventes et les revenus.', 'You see every sale and all revenue.', 'Ves todas las ventas e ingresos.')}
              </p>
              {moneyTo === 'partner' && (
                <p className="flex items-start gap-1.5" style={{ color: AMBER, fontSize: 11.5, lineHeight: 1.45 }}>
                  <TriangleAlert className="mt-0.5 h-3.5 w-3.5 flex-none" />
                  {t(`Jusqu’à son acceptation, les ventes te reviennent. Ensuite, la vente en ligne ouvre quand ${pName} a relié son compte bancaire (Stripe). Les tables réglées sur place se vendent sans attendre.`,
                    `Until they accept, sales come to you. After that, online sales open once ${pName} has connected a bank account (Stripe). Tables paid on site sell right away.`,
                    `Hasta que acepte, las ventas son para ti. Después, la venta online se abre cuando ${pName} conecte su cuenta bancaria (Stripe). Las mesas pagadas en el local se venden sin esperar.`)}
                </p>
              )}
            </div>
          </>
        ) : (
          <div className="space-y-1.5 rounded-xl px-3 py-2.5" style={{ background: INNER_BG, border: `1px solid ${BORDER}` }}>
            <p style={{ color: T2, fontSize: 12, lineHeight: 1.5 }}>
              <span style={{ color: T1, fontWeight: 600 }}>{t('L’argent', 'Money', 'El dinero')} · </span>
              {t(`Tu reçois tout. ${pName} voit toutes les ventes et les revenus dans son espace.`,
                `You receive everything. ${pName} sees every sale and all revenue in their space.`,
                `Tú lo recibes todo. ${pName} ve todas las ventas e ingresos en su espacio.`)}
            </p>
            <p style={{ color: T2, fontSize: 12, lineHeight: 1.5 }}>
              <span style={{ color: T1, fontWeight: 600 }}>{t(`${pName} pourra`, `${pName} can`, `${pName} podrá`)} · </span>
              {t('suivre les ventes, scanner à la porte, partager ses liens.', 'follow sales, scan at the door, share their links.', 'seguir las ventas, escanear en la puerta, compartir sus enlaces.')}
            </p>
          </div>
        )}
        {onAddOther && <AddOther onClick={onAddOther} />}
      </div>
    );
  }

  // ── Pas encore de partenaire ────────────────────────────────────────────
  if (!kinds.full && !kinds.guest && !ctx.principalOpen) {
    return (
      <p style={{ color: T3, fontSize: 12, lineHeight: 1.5 }}>
        {isClub
          ? t('Une soirée privée n’a pas de club partenaire.', 'A private event has no partner club.', 'Un evento privado no tiene club socio.')
          : t('Une soirée privée n’a pas d’organisateur partenaire.', 'A private event has no partner organizer.', 'Un evento privado no tiene organizador socio.')}
      </p>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: T3 }} />
        <DarkInput value={query} onChange={(v) => { setQuery(v); if (emailMode) setEmailMode(false); }} className="pl-9"
          placeholder={isClub ? t('Nom du club', 'Club name', 'Nombre del club') : t('Nom de l’organisateur', 'Organizer name', 'Nombre del organizador')} />
      </div>

      {searching && <div className="flex justify-center py-1.5"><Loader2 className="h-4 w-4 animate-spin" style={{ color: T3 }} /></div>}
      {!emailMode && results.length > 0 && (
        <div className="max-h-60 space-y-1.5 overflow-y-auto">
          {results.map((r) => (
            <button key={`${r.kind}:${r.id}`} type="button" onClick={() => pickYuno(r)} disabled={!ctx.principalOpen}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-[rgb(var(--ink)/0.05)] disabled:opacity-50"
              style={{ border: `1px solid ${BORDER}` }}>
              <PartyAvatar name={r.name} url={r.avatar_url} kind={r.kind} size={30} />
              <span className="min-w-0 flex-1">
                <span className="block truncate" style={{ color: T1, fontSize: 13, fontWeight: 600 }}>{r.name}</span>
                <span className="block truncate" style={{ color: T3, fontSize: 11 }}>{[r.city, t('sur Yuno', 'on Yuno', 'en Yuno')].filter(Boolean).join(' · ')}</span>
              </span>
              <Plus className="h-4 w-4 flex-none" style={{ color: T3 }} />
            </button>
          ))}
        </div>
      )}

      {emailMode ? (
        <div className="space-y-2.5">
          <p style={{ color: T3, fontSize: 12 }}>
            {t(`${name || query.trim() || (isClub ? 'Ce club' : 'Cet organisateur')} n’est pas encore sur Yuno. Son e-mail :`,
              `${name || query.trim() || (isClub ? 'This club' : 'This organizer')} isn’t on Yuno yet. Their email:`,
              `${name || query.trim() || (isClub ? 'Este club' : 'Este organizador')} aún no está en Yuno. Su email:`)}
          </p>
          <DarkInput type="email" value={email} onChange={setEmail} placeholder={isClub ? 'contact@club.fr' : 'contact@collectif.fr'} />
          {!name && <DarkInput value={name} onChange={setName} placeholder={isClub ? t('Nom du club', 'Club name', 'Nombre del club') : t('Nom de l’organisateur', 'Organizer name', 'Nombre del organizador')} />}
          {kinds.full && (
            <Choice on={emailChoice === 'full'} onClick={() => setEmailChoice('full')}
              title={t('Compte complet', 'Full account', 'Cuenta completa')}
              text={isClub
                ? t('Il a sa Console : billets, tables, porte, staff. Il crée son compte en acceptant.', 'They get their Console: tickets, tables, door, staff. They create their account when accepting.', 'Tiene su Consola: entradas, mesas, puerta, staff. Crea su cuenta al aceptar.')
                : t('Il a sa Console : page, billets, promoteurs. Il crée son compte en acceptant.', 'They get their Console: page, tickets, promoters. They create their account when accepting.', 'Tiene su Consola: página, entradas, promotores. Crea su cuenta al aceptar.')} />
          )}
          {kinds.guest && (
            <Choice on={emailChoice === 'guest'} onClick={() => setEmailChoice('guest')}
              title={t('Espace invité', 'Guest space', 'Espacio invitado')}
              text={t('Une page privée pour suivre les ventes et scanner à la porte. Pas de Console.', 'A private page to follow sales and scan at the door. No Console.', 'Una página privada para seguir las ventas y escanear en la puerta. Sin Consola.')} />
          )}
          <div className="flex gap-2 pt-0.5">
            <button type="button" disabled={!emailOk || !(name.trim() || query.trim())} onClick={() => { if (!name.trim()) setName(query.trim()); pickEmail(); }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 disabled:opacity-40"
              style={{ background: RED, color: '#fff', fontSize: 13, fontWeight: 600 }}>
              <Plus className="h-3.5 w-3.5" /> {t('Ajouter', 'Add', 'Añadir')}
            </button>
            <button type="button" onClick={() => setEmailMode(false)} className="h-9 rounded-lg px-3" style={{ color: T2, fontSize: 13 }}>{t('Annuler', 'Cancel', 'Cancelar')}</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={openEmail} className="flex items-center gap-1.5 px-1" style={{ color: T2, fontSize: 12, fontWeight: 560 }}>
          <Mail className="h-3.5 w-3.5" />
          {noMatch
            ? t(`« ${query.trim()} » n’est pas sur Yuno : l’inviter par e-mail`, `“${query.trim()}” isn’t on Yuno: invite by email`, `«${query.trim()}» no está en Yuno: invitar por email`)
            : t('Pas sur Yuno ? Inviter par e-mail', 'Not on Yuno? Invite by email', '¿No está en Yuno? Invitar por email')}
        </button>
      )}
      {onAddOther && !emailMode && <AddOther onClick={onAddOther} />}
    </div>
  );
}

function Choice({ on, onClick, title, text }: { on: boolean; onClick: () => void; title: string; text: string }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-start gap-3 rounded-xl p-3 text-left transition-colors"
      style={{ border: `1px solid ${on ? 'rgba(232,25,44,0.5)' : BORDER}`, background: on ? 'rgba(232,25,44,0.06)' : INNER_BG }}>
      <span className="mt-0.5 h-[18px] w-[18px] flex-none rounded-full" style={on ? { border: `5px solid ${RED}` } : { border: `1.5px solid ${T3}` }} />
      <span>
        <span className="block" style={{ color: T1, fontSize: 13.5, fontWeight: 600 }}>{title}</span>
        <span className="mt-0.5 block" style={{ color: T2, fontSize: 12, lineHeight: 1.45 }}>{text}</span>
      </span>
    </button>
  );
}

function AddOther({ onClick }: { onClick: () => void }) {
  const { t } = useCoorgT();
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-1.5 px-1" style={{ color: T3, fontSize: 12 }}>
      <Plus className="h-3.5 w-3.5" /> {t('Ajouter une autre organisation', 'Add another organization', 'Añadir otra organización')}
    </button>
  );
}

