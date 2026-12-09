/**
 * Saisie du code à 3 chiffres (trois cases, clavier numérique) et du prénom. Les erreurs sont comptées et dites ;
 * après 3 erreurs le téléphone est bloqué et la page dit quoi faire : demander le code au serveur.
 */
import { useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { isCompleteCode, sanitizeCodeInput, sanitizeFirstName, typingFirstName } from './rules';
import type { CodeState } from './useTableQr';
import type { QrT } from './qrText';

interface Props {
  t: QrT;
  state: CodeState;
  initialName: string;
  onSubmit: (code: string, name: string) => void;
}

export function QrCodeEntry({ t, state, initialName, onSubmit }: Props) {
  const [digits, setDigits] = useState<string[]>(['', '', '']);
  const [name, setName] = useState(initialName);
  const [nameMissing, setNameMissing] = useState(false);
  const refs = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)];
  const code = digits.join('');
  const stopped = state.blocked || state.locked;

  const setFrom = (raw: string, from: number) => {
    const clean = sanitizeCodeInput(raw);
    if (!clean) { const next = [...digits]; next[from] = ''; setDigits(next); return; }
    const next = [...digits];
    for (let i = 0; i < clean.length && from + i < 3; i++) next[from + i] = clean[i];
    setDigits(next);
    refs[Math.min(2, from + clean.length)].current?.focus();
  };

  const submit = () => {
    if (stopped || state.checking) return;
    if (!sanitizeFirstName(name)) { setNameMissing(true); return; }
    if (!isCompleteCode(code)) return;
    onSubmit(code, name);
  };

  const message = state.blocked
    ? { tone: 'danger', title: t('code.blocked.title'), body: t('code.blocked.body') }
    : state.locked ? { tone: 'danger', title: null, body: t('code.locked') }
    : state.noSession ? { tone: 'info', title: null, body: t('code.nosession') }
    : state.error ? { tone: 'danger', title: null, body: t('code.error') }
    : state.attemptsLeft !== null ? { tone: 'danger', title: null, body: state.attemptsLeft === 1 ? t('code.wrong.one') : t('code.wrong.many', { n: state.attemptsLeft }) }
    : null;

  return (
    <form
      className="rounded-2xl border border-white/[0.08] bg-[var(--sf-141414)] p-4"
      onSubmit={(e) => { e.preventDefault(); submit(); }}
      noValidate
    >
      <div className="font-mono uppercase text-[10px] font-bold tracking-[0.14em]" style={{ color: 'var(--tx-7a7a7e)' }}>{t('code.welcome')}</div>
      <h2 className="mt-1 text-[17px] font-semibold text-white">{t('code.title')}</h2>
      <p className="mt-1 text-[13px] leading-relaxed text-white/55">{t('code.sub')}</p>

      <fieldset disabled={stopped} className="m-0 mt-4 min-w-0 border-0 p-0 disabled:opacity-40">
        <legend className="sr-only">{t('code.label')}</legend>
        <div className="flex gap-2.5" role="group" aria-label={t('code.label')}>
          {digits.map((d, i) => (
            <input
              key={i}
              ref={refs[i]}
              value={d}
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={3}
              autoComplete={i === 0 ? 'one-time-code' : 'off'}
              aria-label={t('code.digit', { n: i + 1 })}
              onChange={(e) => setFrom(e.target.value, i)}
              onKeyDown={(e) => { if (e.key === 'Backspace' && !digits[i] && i > 0) { refs[i - 1].current?.focus(); } if (e.key === 'Enter') { e.preventDefault(); submit(); } }}
              onFocus={(e) => e.currentTarget.select()}
              className="h-16 min-w-0 flex-1 rounded-xl border border-white/[0.12] bg-[var(--sf-1f1f22)] text-center font-display text-[28px] font-bold tabular-nums text-white focus:border-primary/60 focus:outline-none"
            />
          ))}
        </div>

        <label className="mt-4 block text-[12px] font-medium text-white/70" htmlFor="vipqr-name">{t('code.name')}</label>
        <input
          id="vipqr-name"
          value={name}
          onChange={(e) => { setName(typingFirstName(e.target.value)); setNameMissing(false); }}
          placeholder={t('code.name.ph')}
          autoComplete="given-name"
          autoCapitalize="words"
          maxLength={40}
          className="mt-1.5 h-12 w-full rounded-xl border border-white/[0.12] bg-[var(--sf-1f1f22)] px-3.5 text-[15px] text-white placeholder:text-white/30 focus:border-primary/60 focus:outline-none"
        />
        <p className="mt-1.5 text-[11px] leading-relaxed text-white/40">{t('code.name.help')}</p>
        {nameMissing && <p role="alert" className="mt-1.5 text-[12px] text-[#ff7684]">{t('code.name.required')}</p>}
      </fieldset>

      {message && (
        <div role="alert" className={`mt-3.5 rounded-xl border px-3.5 py-3 text-[13px] leading-relaxed ${message.tone === 'danger' ? 'border-[#ff7684]/30 bg-[#ff7684]/[0.07] text-[#ff9aa5]' : 'border-white/[0.1] bg-white/[0.04] text-white/70'}`}>
          {message.title && <div className="mb-0.5 font-semibold text-[#ff7684]">{message.title}</div>}
          {message.body}
        </div>
      )}

      <button
        type="submit"
        disabled={stopped || state.checking || !isCompleteCode(code)}
        className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full text-[14px] font-semibold text-snow transition-all active:scale-[0.98] disabled:opacity-40"
        style={{ background: '#E8192C', boxShadow: '0 8px 24px rgba(232,25,44,0.25)' }}
      >
        {state.checking ? <><Loader2 className="h-4 w-4 animate-spin" />{t('code.checking')}</> : t('code.submit')}
      </button>
    </form>
  );
}
