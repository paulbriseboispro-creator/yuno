import { describe, expect, it } from 'vitest';
import {
  buildJournal, entryKind, entryNote, entryTitle, filterJournal, formatChange, rowsFromDirectRead,
  stepNote, stepsLabel, type JournalFormat, type JournalRow,
} from '@/lib/supportJournal';

// Dictionnaire de test : une poignée de clés réelles (R9-i18n.json, en français).
const DICT: Record<string, string> = {
  'supj.q': ' « {name} »',
  'supj.t.ticket_rounds.update': 'Billet{q} modifié',
  'supj.t.events.update': 'Soirée{q} modifiée',
  'supj.t.guest_lists.insert': 'Guest list{q} créée',
  'supj.t.guest_list_entries.insert': 'Invité ajouté à la liste{q}',
  'supj.t.email_campaigns.update': 'Campagne{q} modifiée',
  'supj.a.session': 'Session ouverte par Yuno',
  'supj.a.sessionAgent': "Session ouverte par l'assistant de Yuno",
  'supj.a.sessionEnded': 'Yuno a fermé la session',
  'supj.a.granted': "Vous avez accordé l'accès",
  'supj.a.read': 'Yuno a consulté : {obj}',
  'supj.a.refused': 'Geste refusé',
  'supj.s.closed': 'Fermée à {time} · {min} minutes',
  'supj.s.closed.one': 'Fermée à {time} · {min} minute',
  'supj.s.revertedTo': '{col} : changé puis remis à {v}',
  'supj.s.revertedName': '{col} : changé puis remis comme avant',
  'supj.s.confirm': 'Fait à votre demande : « {words} »',
  'supj.times': 'Modifié {n} fois',
  'supj.s.places.one': '{n} place',
  'supj.s.live': 'En cours',
  'supj.s.places': '{n} places',
  'supj.s.more': 'et le contenu',
  'supj.n.email_campaigns': 'Campagnes e-mail',
  'supj.n.events': 'Soirée',
  'supj.n._other': 'Réglage',
  'supj.col.price': 'prix',
  'supj.col.end_at': 'heure de fin',
  'supj.col.description': 'description',
  'supj.col.is_active': 'en vente',
  'supj.col.status': 'statut',
  'supj.col._other': 'un réglage',
  'supj.v.on': 'oui',
  'supj.v.off': 'non',
  'supj.v.empty': 'vide',
  'supj.st.scheduled': 'programmée',
  'supj.st.draft': 'brouillon',
  'supportAccess.log.updated': 'Modifié',
};
const tr = (k: string) => DICT[k] ?? k;
const fmt: JournalFormat = {
  money: (n) => `${n.toFixed(2).replace('.', ',')} €`,
  dateTime: (iso) => iso.slice(0, 16),
  time: (iso) => iso.slice(11, 16),
  num: (n) => String(n),
  plural: (n) => (n === 1 ? 'one' : 'other'),
};

const row = (p: Partial<JournalRow>): JournalRow => ({
  id: p.id ?? Math.random().toString(36),
  action: 'update',
  table_name: null,
  created_at: '2026-12-16T15:42:00Z',
  detail: null,
  actor: 'yuno',
  session_id: null,
  ...p,
});

describe('entryTitle / entryNote', () => {
  it('un prix de billet : nom, soirée, avant → après', () => {
    const e = buildJournal([row({
      table_name: 'ticket_rounds',
      detail: { v: 2, label: 'First Release', event: { title: 'House Of Masquerade' }, changes: [{ c: 'price', from: 12, to: 15 }] },
    })])[0];
    expect(entryTitle(e, tr)).toBe('Billet « First Release » modifié');
    expect(entryNote(e, tr, fmt)).toBe('House Of Masquerade · Prix 12,00 € → 15,00 €');
  });

  it("au-delà de deux changements, seulement les noms ; un texte long ne montre jamais sa valeur", () => {
    const e = buildJournal([row({
      table_name: 'events',
      detail: { v: 2, label: 'HoM', event: { title: 'HoM' }, changes: [
        { c: 'end_at', from: 'a', to: 'b' }, { c: 'description', from: 'x', to: 'y' }, { c: 'is_active', from: true, to: false },
      ] },
    })])[0];
    expect(entryTitle(e, tr)).toBe('Soirée « HoM » modifiée');
    // « en vente » est une mise en vente : sa valeur se montre toujours.
    expect(entryNote(e, tr, fmt)).toBe('Heure de fin, description, en vente oui → non');
  });

  it('une création dit un fait court ; un invité ne porte aucun nom', () => {
    const gl = buildJournal([row({ action: 'insert', table_name: 'guest_lists', detail: { v: 2, label: 'Liste principale', event: { title: 'HoM' }, values: { quota: 50 } } })])[0];
    expect(entryTitle(gl, tr)).toBe('Guest list « Liste principale » créée');
    expect(entryNote(gl, tr, fmt)).toBe('HoM · 50 places');
    const inv = buildJournal([row({ action: 'insert', table_name: 'guest_list_entries', detail: { v: 2, label: 'Liste principale', event: { title: 'HoM' }, values: { status: 'confirmed' } } })])[0];
    expect(entryTitle(inv, tr)).toBe('Invité ajouté à la liste « Liste principale »');
  });

  it("une ancienne ligne sans détail garde la phrase d'avant", () => {
    const e = buildJournal([row({ table_name: 'events' })])[0];
    expect(entryTitle(e, tr)).toBe('Modifié · Soirée');
    expect(entryNote(e, tr, fmt)).toBe('');
  });

  it("une lecture de l'agent n'est pas une modification ; un refus se dit refusé", () => {
    const read = buildJournal([row({ action: 'agent_read', table_name: 'email_campaigns', actor: 'agent' })])[0];
    expect(read.kind).not.toBe('change');
    expect(entryTitle(read, tr)).toBe('Yuno a consulté : Campagnes e-mail');
    const ref = buildJournal([row({ action: 'agent_refused', actor: 'agent', detail: { what: 'rpc foo' } })])[0];
    expect(entryTitle(ref, tr)).toBe('Geste refusé');
    expect(entryNote(ref, tr, fmt)).toBe('rpc foo');
  });

  it("une écriture de l'agent : statut traduit et « et le contenu »", () => {
    const e = buildJournal([row({ action: 'agent_write', table_name: 'email_campaigns', actor: 'agent', detail: { op: 'update', label: 'Line-up', changes: [{ c: 'status', from: 'draft', to: 'scheduled' }], more: true } })])[0];
    expect(entryTitle(e, tr)).toBe('Campagne « Line-up » modifiée');
    expect(entryNote(e, tr, fmt)).toBe('Statut brouillon → programmée · et le contenu');
  });

  it('les mots du titulaire qui ont autorisé un geste se lisent en clair', () => {
    const e = buildJournal([row({ action: 'agent_rpc', actor: 'agent', detail: { fn: 'crm_sms_schedule', confirm: 'programme-la pour vendredi' } })])[0];
    expect(entryNote(e, tr, fmt)).toBe('Fait à votre demande : « programme-la pour vendredi »');
  });
});

describe('sessions', () => {
  it('une session et sa fermeture font une seule entrée, avec la durée', () => {
    const rows = [
      row({ id: 'e', action: 'session_ended', session_id: 's1', created_at: '2026-12-16T15:58:00Z' }),
      row({ id: 'o', action: 'session_opened', session_id: 's1', created_at: '2026-12-16T15:30:00Z' }),
    ];
    const j = buildJournal(rows);
    expect(j).toHaveLength(1);
    expect(entryTitle(j[0], tr)).toBe('Session ouverte par Yuno');
    expect(entryNote(j[0], tr, fmt)).toBe('Fermée à 15:58 · 28 minutes');
  });

  it('une minute se dit au singulier', () => {
    const j = buildJournal([
      row({ action: 'session_ended', session_id: 's9', created_at: '2026-12-16T15:31:00Z' }),
      row({ action: 'session_opened', session_id: 's9', created_at: '2026-12-16T15:30:00Z' }),
    ]);
    expect(entryNote(j[0], tr, fmt)).toBe('Fermée à 15:31 · 1 minute');
  });

  it("une fermeture seule reste ; une session vivante dit « En cours »", () => {
    expect(buildJournal([row({ action: 'session_ended', session_id: 'x' })])).toHaveLength(1);
    const live = buildJournal(
      [row({ action: 'session_opened', session_id: 's2', actor: 'agent' })],
      [{ id: 's2', status: 'active', ended_at: null, expires_at: '2099-01-01T00:00:00Z' }],
    )[0];
    expect(entryTitle(live, tr)).toBe("Session ouverte par l'assistant de Yuno");
    expect(entryNote(live, tr, fmt)).toBe('En cours');
  });
});

describe('filtres et repli', () => {
  it('Modifications / Sessions se partagent tout', () => {
    const j = buildJournal([
      row({ action: 'update', table_name: 'events' }),
      row({ action: 'grant_approved', actor: 'you' }),
      row({ action: 'session_opened', session_id: 'z' }),
      row({ action: 'agent_read', table_name: 'events' }),
    ]);
    expect(filterJournal(j, 'changes')).toHaveLength(1);
    expect(filterJournal(j, 'sessions')).toHaveLength(3);
    expect(filterJournal(j, 'all')).toHaveLength(4);
    expect(entryKind('campaign_send')).toBe('change');
  });

  it('formatChange : booléen, vide, heure', () => {
    expect(formatChange({ c: 'is_active', from: false, to: true }, tr, fmt)).toBe('en vente non → oui');
    expect(formatChange({ c: 'entry_deadline', from: null, to: '01:00:00' }, tr, fmt)).toBe('un réglage vide → 01:00');
  });

  it('repli sans la RPC : auteur déduit, aucun détail', () => {
    const r = rowsFromDirectRead([
      { id: '1', action: 'grant_revoked', table_name: null, created_at: 'x', actor_id: 'me' },
      { id: '2', action: 'grant_revoked', table_name: null, created_at: 'x', actor_id: 'admin' },
      { id: '3', action: 'agent_write', table_name: 'email_campaigns', created_at: 'x' },
    ], 'me');
    expect(r.map((x) => x.actor)).toEqual(['you', 'yuno', 'agent']);
    expect(r.every((x) => x.detail === null)).toBe(true);
  });
});

describe('regroupement à la lecture', () => {
  const price = (id: string, at: string, from: number, to: number, extra: Partial<JournalRow> = {}) => row({
    id, table_name: 'ticket_rounds', row_pk: 'r1', session_id: 's', created_at: at,
    detail: { v: 2, label: 'First Release', event: { title: 'HoM' }, changes: [{ c: 'price', from, to }] }, ...extra,
  });

  it('fenêtre FIXE de 2 minutes à partir de la première, heure de la première', () => {
    // Plus récente d'abord, comme la RPC.
    const rows = [
      price('c', '2026-12-16T15:03:30Z', 18, 20), // hors fenêtre (3 min 30 après la 1re) : nouvelle entrée
      price('b', '2026-12-16T15:01:50Z', 15, 18),
      price('a', '2026-12-16T15:00:00Z', 12, 15),
    ];
    const j = buildJournal(rows);
    expect(j).toHaveLength(2);
    expect(j[1].row.id).toBe('a');
    expect(j[1].steps?.map((r) => r.id)).toEqual(['a', 'b']);
    expect(j[1].row.created_at).toBe('2026-12-16T15:00:00Z');
    expect(stepsLabel(j[1], tr)).toBe('Modifié 2 fois');
    // Argent : chaque étape dans la ligne, jamais seulement départ → fin.
    expect(entryNote(j[1], tr, fmt)).toBe('HoM · Prix 12,00 € → 15,00 € → 18,00 €');
    expect(j[0].steps).toBeUndefined();
  });

  it('la fenêtre ne glisse pas : des gestes toutes les 90 s ne font pas une seule entrée', () => {
    const rows = [
      price('d', '2026-12-16T15:04:30Z', 18, 19),
      price('c', '2026-12-16T15:03:00Z', 17, 18),
      price('b', '2026-12-16T15:01:30Z', 16, 17),
      price('a', '2026-12-16T15:00:00Z', 15, 16),
    ];
    const j = buildJournal(rows);
    expect(j.map((e) => e.steps?.map((r) => r.id) ?? [e.row.id])).toEqual([['c', 'd'], ['a', 'b']]);
  });

  it('un aller-retour de prix reste visible, avec ses étapes', () => {
    const j = buildJournal([price('b', '2026-12-16T15:01:30Z', 15, 12), price('a', '2026-12-16T15:00:00Z', 12, 15)]);
    expect(j).toHaveLength(1);
    expect(entryNote(j[0], tr, fmt)).toBe('HoM · Prix : changé puis remis à 12,00 € (12,00 € → 15,00 € → 12,00 €)');
    expect(j[0].steps?.map((s) => stepNote(s, tr, fmt))).toEqual(['Prix 12,00 € → 15,00 €', 'Prix 15,00 € → 12,00 €']);
  });

  it("l'argent garde ses valeurs même au milieu de trois colonnes ; un texte se résume", () => {
    const j = buildJournal([
      row({ id: 'b', table_name: 'events', row_pk: 'e', session_id: 's', created_at: '2026-12-16T15:01:00Z',
        detail: { v: 2, label: 'HoM', changes: [{ c: 'description', from: 'x', to: 'y' }, { c: 'is_active', from: false, to: true }] } }),
      row({ id: 'a', table_name: 'events', row_pk: 'e', session_id: 's', created_at: '2026-12-16T15:00:00Z',
        detail: { v: 2, label: 'HoM', changes: [{ c: 'description', from: 'w', to: 'x' }, { c: 'end_at', from: null, to: 'z' }] } }),
    ]);
    expect(j).toHaveLength(1);
    expect(entryNote(j[0], tr, fmt)).toBe('Description, heure de fin, en vente non → oui');
  });

  it('deux lignes différentes, ou deux sessions, ne se regroupent pas', () => {
    const j = buildJournal([
      price('b', '2026-12-16T15:00:30Z', 15, 18, { row_pk: 'r2' }),
      price('c', '2026-12-16T15:00:20Z', 15, 18, { session_id: 'autre' }),
      price('a', '2026-12-16T15:00:00Z', 12, 15),
    ]);
    expect(j).toHaveLength(3);
  });
});
