/**
 * Les champs de « Vos infos » (réservation en 3D), dessinés comme l'écran `c6` de la maquette : un libellé en mono
 * capitales au-dessus de chaque case pleine de 48 px (coins 12), Prénom | Nom côte à côte, e-mail, téléphone (le pays
 * ouvre la liste cherchable, le numéro se met en forme : `PhoneInputWithCountry`), date de naissance en trois cases,
 * puis une seule case d'accord, jamais précochée.
 *
 * Les RÈGLES restent celles du paiement d'aujourd'hui : le nom complet se recompose (`composeFullName`), les erreurs
 * viennent de `buyerFormErrors` (passées par la page), la date suit `readBirthDate` et la porte des 18 ans
 * d'`AdultBirthGate` (même lecture du profil, même enregistrement d'une date saisie par un compte connecté).
 */
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { AlertCircle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { PhoneInputWithCountry } from '@/components/PhoneInputWithCountry';
import { CHECKOUT_ERROR } from '@/components/checkout/checkoutFieldStyle';
import { cleanNamePart, composeFullName, splitFullName } from '@/lib/guestName';
import {
  ageOn, clampDigits, partsFromPaste, readBirthDate, splitIsoBirthDate,
  type BirthDateField, type BirthDateParts, type BirthDateState,
} from '@/lib/birthDate';
import { cn } from '@/lib/utils';

type Word = (key: import('./words').Table3dWordKey, vars?: Record<string, string | number>) => string;

const BOX = 'h-12 w-full min-w-0 rounded-xl border px-3.5 text-base text-white outline-none transition-colors placeholder:text-[#5f5f64] read-only:text-[#C9C9C9]';
const boxClass = (invalid: boolean) => cn(BOX, invalid
  ? 'border-[#FF5A68] bg-[#241618]'
  : 'border-white/[0.12] bg-[#161618] focus:border-white/55 focus:bg-[#1b1b1e]');

function Label({ htmlFor, children, invalid }: { htmlFor?: string; children: ReactNode; invalid?: boolean }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block font-mono text-[9px] font-medium uppercase tracking-[0.12em]" style={{ color: invalid ? CHECKOUT_ERROR : '#7A7A7A' }}>
      {children}
    </label>
  );
}

function Err({ children }: { children: ReactNode }) {
  return (
    <p className="mt-1.5 flex items-start gap-1.5 text-[12.5px] font-medium leading-[1.4]" style={{ color: CHECKOUT_ERROR }}>
      <AlertCircle className="mt-px h-[14px] w-[14px] shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

interface Table3dFieldsProps {
  w: Word;
  fullName: string;
  email: string;
  phone: string;
  onName: (v: string) => void;
  onEmail: (v: string) => void;
  onPhone: (v: string) => void;
  onBlur: (f: 'name' | 'email' | 'phone' | 'birth') => void;
  /** Messages déjà traduits, seulement pour les champs à signaler. */
  errors: Partial<Record<'name' | 'email' | 'phone' | 'birth', string | null>>;
  emailReadOnly: boolean;
  emailSuggestion: string | null;
  onAcceptSuggestion: () => void;
  emailNotice?: ReactNode;
  defaultCountry: string | null;
  fieldRefs: { name: Ref<HTMLDivElement>; email: Ref<HTMLDivElement>; phone: Ref<HTMLDivElement> };
  birth: Table3dBirthProps;
}

export function Table3dFields(p: Table3dFieldsProps) {
  const { w } = p;
  const [parts, setParts] = useState(() => splitFullName(p.fullName));
  // Un nom qui arrive d'ailleurs (profil lu après coup) se range dans les deux cases.
  useEffect(() => {
    if (composeFullName(parts.first, parts.last) !== cleanNamePart(p.fullName)) setParts(splitFullName(p.fullName));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.fullName]);
  const setName = (next: { first: string; last: string }) => { setParts(next); p.onName(composeFullName(next.first, next.last)); };

  return (
    <div className="flex flex-col gap-3.5">
      <div ref={p.fieldRefs.name} className="scroll-mt-24">
        <div className="grid grid-cols-2 gap-2.5">
          <div className="min-w-0">
            <Label htmlFor="ck-name-first" invalid={!!p.errors.name}>{w('firstName')}</Label>
            <input id="ck-name-first" type="text" autoComplete="given-name" autoCapitalize="words" enterKeyHint="next"
              placeholder={w('firstNamePh')} value={parts.first} onChange={(e) => setName({ ...parts, first: e.target.value })}
              onBlur={() => p.onBlur('name')} aria-invalid={!!p.errors.name || undefined} className={boxClass(!!p.errors.name)} />
          </div>
          <div className="min-w-0">
            <Label htmlFor="ck-name-last" invalid={!!p.errors.name}>{w('lastName')}</Label>
            <input id="ck-name-last" type="text" autoComplete="family-name" autoCapitalize="words" enterKeyHint="next"
              placeholder={w('lastNamePh')} value={parts.last} onChange={(e) => setName({ ...parts, last: e.target.value })}
              onBlur={() => p.onBlur('name')} aria-invalid={!!p.errors.name || undefined} className={boxClass(!!p.errors.name)} />
          </div>
        </div>
        {p.errors.name && <Err>{p.errors.name}</Err>}
      </div>

      <div ref={p.fieldRefs.email} className="scroll-mt-24">
        <Label htmlFor="ck-email" invalid={!!p.errors.email}>{w('email')}</Label>
        <input id="ck-email" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off"
          spellCheck={false} enterKeyHint="next" readOnly={p.emailReadOnly} placeholder={w('emailPh')} value={p.email}
          onChange={(e) => p.onEmail(e.target.value)} onBlur={() => p.onBlur('email')}
          aria-invalid={!!p.errors.email || undefined} className={boxClass(!!p.errors.email)} />
        {p.errors.email ? <Err>{p.errors.email}</Err> : p.emailSuggestion ? (
          <p className="mt-1.5 flex items-center justify-between gap-2 text-[12.5px] text-[#E5E5E5]" role="status">
            <span className="min-w-0 [overflow-wrap:anywhere]">{w('emailFix', { email: p.emailSuggestion })}</span>
            <button type="button" onClick={p.onAcceptSuggestion} className="shrink-0 font-semibold text-amber-300 underline underline-offset-2">{w('emailFixYes')}</button>
          </p>
        ) : null}
        {p.emailNotice}
      </div>

      <div ref={p.fieldRefs.phone} className="scroll-mt-24">
        <Label htmlFor="ck-phone" invalid={!!p.errors.phone}>{w('phone')}</Label>
        <PhoneInputWithCountry
          id="ck-phone"
          value={p.phone}
          onChange={p.onPhone}
          onBlur={() => p.onBlur('phone')}
          defaultCountry={p.defaultCountry}
          triggerClassName="h-12 rounded-xl border-white/[0.12] bg-[#161618] px-3.5 text-[15px] font-semibold"
          inputClassName={boxClass(!!p.errors.phone)}
        />
        {p.errors.phone && <Err>{p.errors.phone}</Err>}
      </div>

      <Table3dBirthDate {...p.birth} w={w} error={p.errors.birth ?? null} onBlur={() => p.onBlur('birth')} />
    </div>
  );
}

interface Table3dBirthProps {
  userId?: string | null;
  onReady: (ready: boolean) => void;
  onBirthDate: (iso: string | null) => void;
  onBirthState: (state: BirthDateState | null) => void;
  invalidField?: BirthDateField | 'all' | null;
  anchorRef?: Ref<HTMLFieldSetElement>;
}

const DATE_FIELDS: { key: BirthDateField; max: number; ph: 'dayPh' | 'monthPh' | 'yearPh'; label: 'day' | 'month' | 'year'; ac: string }[] = [
  { key: 'day', max: 2, ph: 'dayPh', label: 'day', ac: 'bday-day' },
  { key: 'month', max: 2, ph: 'monthPh', label: 'month', ac: 'bday-month' },
  { key: 'year', max: 4, ph: 'yearPh', label: 'year', ac: 'bday-year' },
];

/**
 * Date de naissance en trois cases, mêmes règles qu'`AdultBirthGate` : date lue sur le profil (affichée, non
 * redemandée), moins de 18 ans refusé, une date saisie par un compte connecté gardée sur son profil.
 */
function Table3dBirthDate({ userId, onReady, onBirthDate, onBirthState, invalidField, anchorRef, w, error, onBlur }: Table3dBirthProps & { w: Word; error: string | null; onBlur: () => void }) {
  const [parts, setParts] = useState<BirthDateParts>({ day: '', month: '', year: '' });
  const [prefilled, setPrefilled] = useState(false);
  const refs = useRef<Record<BirthDateField, HTMLInputElement | null>>({ day: null, month: null, year: null });

  const state = readBirthDate(parts);
  const iso = state.status === 'valid' ? state.iso : '';
  const age = iso ? ageOn(iso) : null;
  const isAdult = age !== null && age >= 18;
  const underage = age !== null && age < 18;

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    supabase.from('profiles').select('birth_date').eq('id', userId).maybeSingle().then(({ data }) => {
      if (cancelled || !data?.birth_date) return;
      setParts(splitIsoBirthDate(data.birth_date));
      setPrefilled(true);
    });
    return () => { cancelled = true; };
  }, [userId]);

  const stateKey = JSON.stringify(state);
  useEffect(() => { onBirthState(prefilled ? null : (JSON.parse(stateKey) as BirthDateState)); }, [prefilled, stateKey, onBirthState]);
  useEffect(() => { onReady(isAdult); onBirthDate(isAdult ? iso : null); }, [iso]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!userId || prefilled || age === null) return;
    supabase.from('profiles').update({ birth_date: iso }).eq('id', userId).then(() => {});
  }, [iso]); // eslint-disable-line react-hooks/exhaustive-deps

  const focus = (f: BirthDateField) => refs.current[f]?.focus();
  const set = (f: BirthDateField, raw: string, max: number) => {
    const next = clampDigits(raw, max);
    setParts((v) => ({ ...v, [f]: next }));
    if (next.length === max && next !== parts[f]) { if (f === 'day') focus('month'); else if (f === 'month') focus('year'); }
  };
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const got = partsFromPaste(e.clipboardData.getData('text'));
    if (!got) return;
    e.preventDefault(); setParts(got); focus('year');
  };
  const onKey = (f: BirthDateField) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Backspace' || parts[f]) return;
    if (f === 'year') focus('month'); else if (f === 'month') focus('day');
  };

  const shown = underage ? w('underage') : (!prefilled ? error : null);
  const bad = (f: BirthDateField) => !!shown && (underage || !invalidField || invalidField === 'all' || invalidField === f);
  return (
    <fieldset ref={anchorRef} className="m-0 min-w-0 scroll-mt-24 border-0 p-0"
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onBlur(); }}>
      <legend className="mb-1.5 block p-0 font-mono text-[9px] font-medium uppercase tracking-[0.12em]" style={{ color: shown ? CHECKOUT_ERROR : '#7A7A7A' }}>
        {w('birth')}
      </legend>
      <div className="grid gap-2" style={{ gridTemplateColumns: '1fr 1fr 1.6fr' }}>
        {DATE_FIELDS.map((f) => (
          <input
            key={f.key}
            ref={(el) => { refs.current[f.key] = el; }}
            id={`ck-birth-${f.key}`}
            type="text"
            inputMode="numeric"
            autoComplete={f.ac}
            maxLength={f.max}
            readOnly={prefilled}
            aria-label={w(f.label)}
            placeholder={w(f.ph)}
            value={parts[f.key]}
            onChange={(e) => set(f.key, e.target.value, f.max)}
            onPaste={onPaste}
            onKeyDown={onKey(f.key)}
            aria-invalid={bad(f.key) || undefined}
            className={cn(boxClass(bad(f.key)), 'px-1.5 text-center')}
          />
        ))}
      </div>
      {shown && <Err>{shown}</Err>}
    </fieldset>
  );
}

/** La case d'accord, seule, jamais précochée (maquette : « Recevoir les prochaines soirées de … par e-mail »). */
export function Table3dOptIn({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="mt-[18px] flex cursor-pointer items-start gap-2.5 text-[13px] leading-[1.45] text-[#C9C9C9]">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-px h-[18px] w-[18px] shrink-0 accent-[#E8192C]" />
      <span>{label}</span>
    </label>
  );
}
