import { useCallback, useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { withOrgVipHostRole } from '@/lib/orgVipHostRole';
import { User, Session } from '@supabase/supabase-js';
import { Role } from '@/types';
import { clearStaffSession } from '@/components/RequireStaffSession';
import { clearMFASession } from '@/components/RequireMFA';
import { publicUrl } from '@/lib/native';
import { readStoredSessionSync } from '@/lib/sessionVault';
import { releasePushTokenForUser } from '@/lib/pushToken';

/**
 * État d'authentification PARTAGÉ par toute l'app. `useAuth()` est appelé depuis
 * ~130 composants : un état par composant voudrait dire autant d'abonnements
 * `onAuthStateChange` (chacun prend le verrou de session de auth-js) et autant de
 * requêtes `user_roles` identiques à chaque événement. Un seul magasin en
 * module : un abonnement, une lecture des rôles, une seule vérité.
 *
 * Effet de bord bienvenu : un composant monté tardivement voit tout de suite
 * `loading: false` au lieu de repartir d'un `true` et d'afficher un spinner
 * fantôme le temps de reconverger.
 */

type AuthSnapshot = {
  user: User | null;
  session: Session | null;
  loading: boolean;
  roles: Role[];
};

const EMPTY_ROLES: Role[] = [];

let snapshot: AuthSnapshot = { user: null, session: null, loading: true, roles: EMPTY_ROLES };

const listeners = new Set<() => void>();

/**
 * Deux objets `user` décrivent-ils le même compte, à l'identique ?
 *
 * auth-js réémet un OBJET tout neuf à chaque rafraîchissement de token, alors
 * que le compte, lui, n'a pas bougé. Et il rafraîchit précisément au retour sur
 * l'onglet (`_onVisibilityChanged` → `_recoverAndRefresh`). Sans ce recollage
 * d'identité, les dizaines d'effets branchés sur `[user]` se redéclenchent tous
 * dès qu'on revient d'Instagram — et ceux qui rechargent un formulaire depuis
 * la base ÉCRASENT la saisie en cours. C'est le « je reviens, tout est vide ».
 *
 * On compare le contenu : si quoi que ce soit a réellement changé (email,
 * user_metadata…), le nouvel objet passe et les effets se redéclenchent, comme
 * ils le doivent.
 */
function sameUser(a: User | null, b: User | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.id !== b.id) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false; // objet non sérialisable : on ne prend pas le risque de figer
  }
}

function emit(patch: Partial<AuthSnapshot>) {
  const next: AuthSnapshot = { ...snapshot, ...patch };
  // Même compte, contenu identique : on garde la référence précédente.
  if (sameUser(next.user, snapshot.user)) next.user = snapshot.user;
  if (
    next.user === snapshot.user &&
    next.session === snapshot.session &&
    next.loading === snapshot.loading &&
    next.roles === snapshot.roles
  ) {
    return; // rien n'a bougé : pas de re-render inutile sur 130 composants
  }
  snapshot = next;
  listeners.forEach((l) => l());
}

/**
 * Filet de sécurité de démarrage. auth-js peut, sur un réseau capricieux, ne
 * jamais émettre `INITIAL_SESSION` ; sans ce délai, `loading` resterait à `true`
 * et l'app tournerait indéfiniment sur son spinner. On préfère rendre la main
 * (quitte à passer brièvement pour déconnecté, ce que l'écouteur corrigera dès
 * que la session arrive) plutôt que de bloquer l'utilisateur devant un écran mort.
 */
const BOOT_WATCHDOG_MS = 8_000;
/** Au déclenchement du filet, on laisse encore ce délai à `getSession()`. */
const BOOT_LAST_CHANCE_MS = 4_000;

async function loadRoles(userId: string) {
  try {
    const { data, error } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', userId);

    if (error) throw error;
    // Serveur VIP d'un organisateur : poste org_staff, sans rôle global (voir orgVipHostRole.ts).
    const roles = await withOrgVipHostRole(userId, data?.map((r) => r.role as Role) ?? []);
    // Une réponse tardive ne doit pas écraser les rôles d'un AUTRE compte.
    if (snapshot.user?.id !== userId) return;
    emit({ roles: roles.length ? roles : EMPTY_ROLES });
  } catch (error) {
    console.error('Error fetching roles:', error);
    if (snapshot.user?.id !== userId) return;
    emit({ roles: EMPTY_ROLES });
  }
}

let started = false;

function start() {
  if (started) return;
  started = true;

  // 1. L'écouteur D'ABORD : il capte la session initiale, les rafraîchissements
  //    de token et les connexions/déconnexions. Tous les événements portent
  //    l'état courant, il n'y a donc rien à filtrer.
  supabase.auth.onAuthStateChange((_event, newSession) => {
    const nextUser = newSession?.user ?? null;

    if (nextUser) {
      // Relu à CHAQUE événement porteur d'une session, comme avant ce magasin
      // partagé : un compte qui vient d'accepter une invitation staff doit voir
      // son nouveau rôle sans redémarrer l'app. Le coût est celui d'UNE requête
      // par événement, contre une par composant monté auparavant.
      // Différé : appeler Supabase depuis le callback tient le verrou de session.
      setTimeout(() => { void loadRoles(nextUser.id); }, 0);
      // Changement de COMPTE (switch démo / bannière d'aperçu) : les rôles du
      // compte précédent ne valent rien pour le nouveau. Les garder le temps de
      // la relecture fait croire aux gardes (RequireRole) que les rôles sont
      // chargés → redirection accueil au lieu du dashboard visé. On les vide
      // dans la MÊME émission que le nouveau user : les gardes attendent.
      if (snapshot.user && snapshot.user.id !== nextUser.id) {
        emit({ session: newSession, user: nextUser, roles: EMPTY_ROLES, loading: false });
      } else {
        emit({ session: newSession, user: nextUser, loading: false });
      }
    } else {
      emit({ session: null, user: null, roles: EMPTY_ROLES, loading: false });
    }
  });

  // 2. Filet de sécurité — voir BOOT_WATCHDOG_MS.
  setTimeout(() => {
    if (!snapshot.loading) return;

    let settled = false;
    const release = () => {
      if (settled) return;
      settled = true;
      // Le réseau traîne mais une session est connue sur l'appareil : on
      // montre CE compte (les gardes ne renvoient pas vers la connexion), et
      // l'écouteur corrigera si le rafraîchissement échoue pour de vrai.
      // Sans ça, un simple réseau lent au lancement passait pour une
      // déconnexion — le « je suis déconnecté de mon app » du terrain.
      const stored = readStoredSessionSync();
      if (stored?.user?.id) {
        const storedUser = stored.user as unknown as User;
        emit({ loading: false, user: storedUser, session: stored as unknown as Session });
        void loadRoles(storedUser.id); // après l'émission : loadRoles vérifie snapshot.user
        return;
      }
      emit({ loading: false });
    };

    // Dernière tentative de lecture, bornée : `getSession()` commence par
    // `await initializePromise`, qui est précisément ce qui peut traîner.
    const lastChance = setTimeout(release, BOOT_LAST_CHANCE_MS);

    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (settled) return; // l'écouteur ou le délai a déjà tranché
        settled = true;
        const existing = data.session ?? null;
        const existingUser = existing?.user ?? null;
        if (existingUser) void loadRoles(existingUser.id);
        emit({ session: existing, user: existingUser, loading: false });
      })
      .catch(release)
      .finally(() => clearTimeout(lastChance));
  }, BOOT_WATCHDOG_MS);
}

function subscribe(onChange: () => void) {
  start();
  listeners.add(onChange);
  return () => { listeners.delete(onChange); };
}

function getSnapshot() {
  return snapshot;
}

export function useAuth() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const signUp = useCallback(async (email: string, password: string) => {
    // Lien envoyé par email : domaine public obligatoire (dans l'app native,
    // `window.location.origin` vaut `capacitor://localhost`, injoignable).
    const redirectUrl = publicUrl('/');
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: redirectUrl },
    });
    return { error };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error };
  }, []);

  const signOut = useCallback(async () => {
    // Clear all persistent session markers
    clearStaffSession();
    clearMFASession();
    // Déconnexion VOLONTAIRE : ce téléphone ne reçoit plus les push de ce
    // compte (la ligne push_subscriptions est retirée AVANT de perdre le JWT).
    const uid = snapshot.user?.id;
    if (uid) await releasePushTokenForUser(uid);
    const { error } = await supabase.auth.signOut();
    emit({ roles: EMPTY_ROLES });
    return { error };
  }, []);

  const { roles } = state;
  const hasRole = useCallback((role: Role) => roles.includes(role), [roles]);

  return {
    user: state.user,
    session: state.session,
    loading: state.loading,
    roles,
    hasRole,
    signUp,
    signIn,
    signOut,
  };
}
