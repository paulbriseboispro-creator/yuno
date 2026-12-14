/**
 * « Vos infos » de la réservation en 3D (lot B), écran `c6` de la maquette validée : un billet en tête (affiche 1:1,
 * jamais recadrée, « TABLE N », zone, « N personnes · Changer », « Changer de table »), une perforation, le reçu, puis
 * les champs, et un bas fixe « Continuer vers le paiement ».
 *
 * Rendu seulement par `TableCheckout` quand l'adresse porte `table=…&from=3d` et que la table est encore choisissable.
 * Ce composant ne calcule AUCUN montant (`receipt.ts` range ceux de `calculatePricing`) et ne tient aucun état de
 * formulaire : les champs, la date de naissance, les cases et l'envoi restent ceux de `TableCheckout`, passés en
 * emplacements. Le même corps part donc à `create-table-checkout`.
 */
import { useCallback, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft, ChevronDown } from 'lucide-react';
import { motion } from 'framer-motion';
import { CHECKOUT_ERROR } from '@/components/checkout/checkoutFieldStyle';
import { formatReceiptMoney, type Table3dReceipt } from './receipt';
import { useLanguage } from '@/contexts/LanguageContext';
import { DEFAULT_TERMS_URL, useTermsSettings } from '@/lib/termsAcceptance';
import { table3dWord, type Table3dWordKey } from './words';

function useTable3dWords() {
  const { language } = useLanguage();
  return useCallback((key: Table3dWordKey, vars?: Record<string, string | number>) => table3dWord(language, key, vars), [language]);
}

interface Table3dInfosProps {
  /** En-tête : nom de la soirée, puis « date · lieu ». */
  title: string;
  headerLine: string;
  /** Billet : « date · heure · lieu ». */
  ticketLine: string;
  posterUrl: string | null;
  /** Nom de la table tel que le plan le porte (« Table 3 »). */
  tableName: string;
  zoneName: string | null;
  zoneColor: string | null;
  receipt: Table3dReceipt;
  /** Code de la remise appliquée (code promo ou promoteur), affiché sur sa ligne. */
  discountCode: string | null;
  arrivalDeadline: string | null;
  locale: string;
  onBack: () => void;
  onChangeGroup: () => void;
  onChangeTable: () => void;
  /** Connecté : le prénom, sinon null (« Déjà un compte ? Se connecter »). */
  loggedName: string | null;
  onLogin: () => void;
  /** Code promo, remarque, bouteilles : repliés sous le reçu (Q2). Rien = pas de section. */
  extras: ReactNode;
  /** Les champs (nom, e-mail, téléphone, date de naissance). */
  fields: ReactNode;
  /** La case marketing, jamais précochée. */
  optIn: ReactNode;
  submitting: boolean;
  onSubmit: () => void;
  /** Ligne rouge au-dessus du bouton (combien d'infos à revoir, ou complet). */
  alert: string | null;
  /** La phrase sous le bouton (18 ans + conditions). */
  terms: ReactNode;
}

const CARD = '#151515';
const NOTCH = 13;
const topMask: CSSProperties = {
  WebkitMask: `radial-gradient(circle ${NOTCH}px at 0 100%,#0000 98%,#000),radial-gradient(circle ${NOTCH}px at 100% 100%,#0000 98%,#000)`,
  mask: `radial-gradient(circle ${NOTCH}px at 0 100%,#0000 98%,#000),radial-gradient(circle ${NOTCH}px at 100% 100%,#0000 98%,#000)`,
  WebkitMaskComposite: 'source-in',
  maskComposite: 'intersect',
};
const bottomMask: CSSProperties = {
  WebkitMask: `radial-gradient(circle ${NOTCH}px at 0 0,#0000 98%,#000),radial-gradient(circle ${NOTCH}px at 100% 0,#0000 98%,#000)`,
  mask: `radial-gradient(circle ${NOTCH}px at 0 0,#0000 98%,#000),radial-gradient(circle ${NOTCH}px at 100% 0,#0000 98%,#000)`,
  WebkitMaskComposite: 'source-in',
  maskComposite: 'intersect',
};
const MONO_SMALL = 'font-mono text-[9.5px] font-medium uppercase tracking-[0.12em] text-[#9A9A9A]';

export function Table3dInfos(p: Table3dInfosProps) {
  const w = useTable3dWords();
  const r = p.receipt;
  const money = (v: number) => formatReceiptMoney(v, p.locale);
  const [moreOpen, setMoreOpen] = useState(false);

  return (
    // Pas de fondu ici : c'est la forme de la page (`Table3dInfosSkeleton`, montée dès l'adresse) qui arrive en fondu
    // par-dessus la salle ; la page remplie la remplace sans second fondu.
    <div className="min-h-screen bg-[#0A0A0A] text-white">
      <header
        className="sticky top-0 z-20 flex items-center gap-3 bg-[#0A0A0A]/95 px-4 pb-2.5 backdrop-blur"
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
      >
        <button
          type="button"
          onClick={p.onBack}
          aria-label={w('back')}
          className="grid h-10 w-10 shrink-0 place-items-center rounded border border-white/[0.14] transition-colors hover:bg-white/[0.06]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
        </button>
        <div className="min-w-0">
          <p className="truncate font-display text-[15px] font-bold uppercase">{p.title}</p>
          <p className={`mt-0.5 truncate ${MONO_SMALL} !text-[9px] !tracking-[0.14em]`}>{p.headerLine}</p>
        </div>
      </header>

      <main className="mx-auto max-w-lg px-4 pb-[190px] pt-1">
        {/* Le billet : deux moitiés, encoches à la perforation, tirets entre les deux. */}
        <section aria-label={p.tableName} style={{ filter: 'drop-shadow(0 0 0.5px rgba(255,255,255,.35))' }}>
          <div className="rounded-t-lg" style={{ background: CARD, ...topMask }}>
            <div className="flex items-center gap-3.5 p-3">
              <div
                className="h-[104px] w-[104px] shrink-0 self-start overflow-hidden rounded"
                style={{ background: 'radial-gradient(120% 90% at 50% 110%,#3a0710,#0b0b0d 70%)' }}
              >
                {p.posterUrl && <img src={p.posterUrl} alt={w('posterAlt')} className="block h-full w-full object-contain" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className={MONO_SMALL}>{p.ticketLine}</p>
                <h1 className="mb-0.5 mt-1.5 font-display text-[26px] font-bold uppercase leading-none tracking-[-0.02em] [overflow-wrap:anywhere]">
                  {p.tableName}
                </h1>
                {p.zoneName && (
                  <p className="flex items-center gap-1.5 text-[13px] text-[#C9C9C9]">
                    <i className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ background: p.zoneColor || '#9A9A9A' }} aria-hidden />
                    <span className="truncate">{p.zoneName}</span>
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2.5 px-3 pb-3.5">
              <button
                type="button"
                onClick={p.onChangeGroup}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/[0.08] px-3 text-[13px] font-semibold transition-colors hover:bg-white/[0.12]"
              >
                <b>{r.guests}</b> {r.guests > 1 ? w('personMany') : w('personOne')}
                <span className="ml-0.5 text-[12px] font-medium text-[#9A9A9A]">{w('change')}</span>
              </button>
              <button type="button" onClick={p.onChangeTable} className="text-[12px] text-[#9A9A9A] underline underline-offset-2 hover:text-white">
                {w('changeTable')}
              </button>
            </div>
          </div>

          {/* Le reçu */}
          <div className="relative rounded-b-lg px-3.5 pb-3.5 pt-4" style={{ background: CARD, ...bottomMask }}>
            <span className="absolute left-[18px] right-[18px] top-0 border-t-2 border-dashed border-white/[0.13]" aria-hidden />
            <Line label={w('minimum')} value={money(r.minimum)} />
            {r.extraGuests > 0 && <Line label={w('extra', { n: r.extraGuests })} value={money(r.extraAmount)} />}
            {r.discount > 0 && <Line label={w('discount', { code: p.discountCode ?? '' })} value={`−${money(r.discount)}`} />}
            {r.fee > 0 && <Line label={w('fee')} value={money(r.fee)} />}
            <div className="mt-2 flex justify-between border-t border-white/[0.08] pt-2.5 text-base font-bold">
              <span>{w('total')}</span>
              <span className="tabular-nums">{money(r.total)}</span>
            </div>
            <p className="mt-0.5 text-right text-[11.5px] text-[#9A9A9A]">
              {w('perPerson', { n: r.guests, amount: money(r.perPerson) })}
            </p>
            <div className="mt-2.5 border-t border-dashed border-white/[0.12] pt-2">
              {r.onSite ? (
                <>
                  <Dots label={w('atClub')} value={money(r.atClub)} on />
                  <p className="mt-1.5 text-[12.5px] leading-[1.45] text-[#9A9A9A]">{w('onSite')}</p>
                </>
              ) : (
                <>
                  <Dots label={r.fullOnline ? w('paidOnline') : w('deposit')} value={money(r.online)} on />
                  {!r.fullOnline && <Dots label={w('atClub')} value={money(r.atClub)} />}
                </>
              )}
            </div>
            {p.arrivalDeadline && (
              <p className="mt-2 text-[12px] text-[#9A9A9A]">{w('arrival', { time: p.arrivalDeadline })}</p>
            )}
          </div>
        </section>

        {/* Code promo, remarque, bouteilles : repliés sous le reçu (Q2). */}
        {p.extras && (
          <div className="mt-3 overflow-hidden rounded-lg border border-white/[0.08] bg-[#111]">
            <button
              type="button"
              onClick={() => setMoreOpen((o) => !o)}
              aria-expanded={moreOpen}
              className="flex h-11 w-full items-center justify-between px-3.5 text-left text-[13px] text-[#C9C9C9]"
            >
              {w('more')}
              <ChevronDown className={`h-4 w-4 transition-transform ${moreOpen ? 'rotate-180' : ''}`} aria-hidden />
            </button>
            {moreOpen && <div className="flex flex-col gap-3 border-t border-white/[0.07] p-3">{p.extras}</div>}
          </div>
        )}

        {/* Vos infos */}
        <section className="mt-5" aria-labelledby="t3d-infos">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="t3d-infos" className="font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-[#9A9A9A]">{w('infos')}</h2>
            {p.loggedName ? (
              <span className="truncate text-[12px] text-[#9A9A9A]">
                {w('connected', { name: '\u0000' }).split('\u0000')[0]}<b className="font-semibold text-white">{p.loggedName}</b>{w('connected', { name: '\u0000' }).split('\u0000')[1]}
              </span>
            ) : (
              <button type="button" onClick={p.onLogin} className="text-[12px] text-[#9A9A9A] hover:text-white">
                {w('haveAccount')} <u className="underline-offset-2">{w('logIn')}</u>
              </button>
            )}
          </div>
          <div className="mt-3.5">{p.fields}</div>
          {p.optIn}
        </section>
      </main>

      {/* Bas fixe : un bouton, puis ce que le tap engage. */}
      <div
        className="fixed inset-x-0 bottom-0 z-30 px-4 pt-3.5"
        style={{
          paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 18px)',
          background: 'linear-gradient(rgba(10,10,10,0), #0A0A0A 22%)',
        }}
      >
        <div className="mx-auto max-w-lg">
          {p.alert && (
            <p role="alert" className="mb-2 text-center text-[13px] font-medium" style={{ color: CHECKOUT_ERROR }}>{p.alert}</p>
          )}
          <button
            type="button"
            onClick={p.onSubmit}
            disabled={p.submitting}
            aria-busy={p.submitting || undefined}
            className="flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-[#E8192C] font-display text-[15px] font-bold uppercase tracking-[0.06em] text-white transition-opacity disabled:opacity-70"
          >
            {p.submitting ? (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden />
            ) : null}
            {r.onSite ? w('ctaOnSite') : w('cta')}
          </button>
          <p className="mt-1.5 text-center text-[10.5px] leading-[1.4] text-[#7A7A7A]">{p.terms}</p>
        </div>
      </div>
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 py-[3px] text-[13.5px] text-[#C9C9C9]">
      <span className="min-w-0">{label}</span>
      <span className="shrink-0 tabular-nums">{value}</span>
    </div>
  );
}

/** Ligne d'addition à points de conduite : « Acompte en ligne …… 416 € ». */
function Dots({ label, value, on = false }: { label: string; value: string; on?: boolean }) {
  return (
    <div className={`flex items-baseline gap-1.5 py-[3px] text-[13.5px] ${on ? 'text-white' : 'text-[#9A9A9A]'}`}>
      <span className="shrink-0">{label}</span>
      <i className="min-w-3 flex-1 -translate-y-[3px] border-b border-dotted border-white/20" aria-hidden />
      <b className={`shrink-0 tabular-nums ${on ? 'font-bold' : 'font-semibold'}`}>{value}</b>
    </div>
  );
}

/** « En continuant, vous certifiez avoir 18 ans ou plus et acceptez les conditions de vente et la politique de confidentialité. » */
export function Table3dTerms() {
  const w = useTable3dWords();
  const settings = useTermsSettings();
  const link = 'text-[#C9C9C9] underline underline-offset-2 hover:text-white';
  return (
    <>
      {w('termsBefore')}
      <a href={settings?.url ?? DEFAULT_TERMS_URL} target="_blank" rel="noopener noreferrer" className={link}>{w('termsLink')}</a>
      {w('termsAnd')}
      <a href="/legal/privacy" target="_blank" rel="noopener noreferrer" className={link}>{w('privacyLink')}</a>
      {w('termsEnd')}
    </>
  );
}

const bar = (w: string, h = 12) => <span className="block animate-pulse rounded bg-white/[0.08]" style={{ width: w, height: h }} aria-hidden />;

/**
 * La forme de « Vos infos », montée dès l'adresse `table=…&from=3d`, avant toute lecture : en-tête, billet, reçu,
 * champs (avec leurs vrais libellés) et bouton. C'est elle qui arrive en fondu (0,32 s) par-dessus la salle ; la page
 * remplie prend sa place sans saut. Aucun montant n'y figure (ils attendent le calcul).
 */
export function Table3dInfosSkeleton({ onBack }: { onBack: () => void }) {
  const w = useTable3dWords();
  const label = 'mb-1.5 block font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-[#7A7A7A]';
  const box = 'h-12 rounded-xl border border-white/[0.12] bg-[#161618]';
  return (
    <motion.div className="min-h-screen bg-[#0A0A0A] text-white" aria-busy initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.32, ease: 'easeOut' }}>
      <header className="flex items-center gap-3 px-4 pb-2.5" style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}>
        <button type="button" onClick={onBack} aria-label={w('back')} className="grid h-10 w-10 shrink-0 place-items-center rounded border border-white/[0.14]">
          <ArrowLeft className="h-4 w-4" aria-hidden />
        </button>
        <div className="flex flex-col gap-1.5">{bar('150px', 14)}{bar('110px', 8)}</div>
      </header>
      <main className="mx-auto max-w-lg px-4 pb-[190px] pt-1">
        <div style={{ filter: 'drop-shadow(0 0 0.5px rgba(255,255,255,.35))' }}>
          <div className="rounded-t-lg" style={{ background: CARD, ...topMask }}>
            <div className="flex items-center gap-3.5 p-3">
              <span className="h-[104px] w-[104px] shrink-0 animate-pulse rounded bg-white/[0.06]" aria-hidden />
              <div className="flex flex-1 flex-col gap-2">{bar('70%', 8)}{bar('55%', 24)}{bar('40%', 12)}</div>
            </div>
            <div className="flex items-center justify-between px-3 pb-3.5">{bar('150px', 32)}{bar('96px', 12)}</div>
          </div>
          <div className="relative flex flex-col gap-3 rounded-b-lg px-3.5 pb-4 pt-5" style={{ background: CARD, ...bottomMask }}>
            <span className="absolute left-[18px] right-[18px] top-0 border-t-2 border-dashed border-white/[0.13]" aria-hidden />
            <div className="flex justify-between">{bar('55%')}{bar('48px')}</div>
            <div className="flex justify-between">{bar('35%')}{bar('36px')}</div>
            <div className="flex justify-between border-t border-white/[0.08] pt-3">{bar('22%', 16)}{bar('64px', 16)}</div>
            <div className="flex justify-between border-t border-dashed border-white/[0.12] pt-3">{bar('40%')}{bar('56px')}</div>
            <div className="flex justify-between">{bar('50%')}{bar('48px')}</div>
          </div>
        </div>
        <section className="mt-5">
          <p className="font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-[#9A9A9A]">{w('infos')}</p>
          <div className="mt-3.5 flex flex-col gap-3.5">
            <div className="grid grid-cols-2 gap-2.5">
              <div><span className={label}>{w('firstName')}</span><div className={box} /></div>
              <div><span className={label}>{w('lastName')}</span><div className={box} /></div>
            </div>
            <div><span className={label}>{w('email')}</span><div className={box} /></div>
            <div><span className={label}>{w('phone')}</span><div className={box} /></div>
          </div>
        </section>
      </main>
      <div className="fixed inset-x-0 bottom-0 z-30 px-4 pt-3.5" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 18px)', background: 'linear-gradient(rgba(10,10,10,0), #0A0A0A 22%)' }}>
        <div className="mx-auto max-w-lg">
          <div className="flex h-[52px] w-full items-center justify-center rounded-full bg-[#E8192C] font-display text-[15px] font-bold uppercase tracking-[0.06em] opacity-70">{w('cta')}</div>
          <p className="mt-1.5 text-center text-[10.5px] leading-[1.4] text-[#7A7A7A]"><Table3dTerms /></p>
        </div>
      </div>
    </motion.div>
  );
}
