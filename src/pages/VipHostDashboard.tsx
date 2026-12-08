import { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useVipNight, isAlreadyHandled } from '@/hooks/useVipNight';
import { useStaffNotifications } from '@/hooks/useStaffNotifications';
import { useStaffIdentity } from '@/hooks/useStaffIdentity';
import { useLanguage } from '@/contexts/LanguageContext';
import { PublicPage } from '@/components/PublicPage';
import { StaffHeader } from '@/components/staff/StaffHeader';
import { StaffOnboardingGate } from '@/components/staff/StaffOnboardingGate';
import { StaffNightPanel } from '@/components/staff/StaffNightPanel';
import { haptics } from '@/lib/haptics';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import {
  Crown, Home, Map as MapIcon, List, Bell, BarChart3, RefreshCw, Image, DoorOpen, CalendarOff, UserPlus,
} from 'lucide-react';
import { ServiceFloorPlan } from '@/components/vip-service/ServiceFloorPlan';
import { ServiceTablesTab } from '@/components/vip-service/ServiceTablesTab';
import { ServiceOrdersTab } from '@/components/vip-service/ServiceOrdersTab';
import { ServiceNightTab } from '@/components/vip-service/ServiceNightTab';
import { TableServiceSheet } from '@/components/vip-service/TableServiceSheet';
import { SeatPickerSheet } from '@/components/vip-service/SeatPickerSheet';
import { HostAdjustmentSheet } from '@/components/vip-service/HostAdjustmentSheet';
import type { PlacementArgs } from '@/lib/vipTableApi';
import { OrderComposerSheet } from '@/components/vip-service/OrderComposerSheet';
import { VipEventBar } from '@/components/vip-service/VipEventBar';
import { VipHomeTab } from '@/components/vip-service/VipHomeTab';
import { VipLivePanel } from '@/components/vip-service/VipLivePanel';
import { OccupiedTablesList } from '@/components/vip-service/OccupiedTablesList';
import { WalkinPosSheet, WalkinTarget } from '@/components/vip-service/WalkinPosSheet';
import { WalkinSeatSheet } from '@/components/vip-service/WalkinSeatSheet';
import {
  ServiceOrder, ServiceReservation, CartLine, cartTotal, fmtAge, heldTables,
} from '@/components/vip-service/serviceTypes';

// ─── Yuno Design Tokens (pro) ────────────────────────────────────────────────
const RED = '#E8192C';
const T1 = 'rgba(255,255,255,0.96)';
const T2 = 'rgba(255,255,255,0.58)';
const T3 = 'rgba(255,255,255,0.36)';
const C_FAINT = 'rgba(255,255,255,0.06)';
const BORDER = 'rgba(255,255,255,0.085)';
const GOLD = '#E7C15A';

type Tab = 'home' | 'room' | 'tables' | 'service' | 'night';

/**
 * Outil serveur VIP — reconstruit autour de quatre onglets :
 *   Salle   : le plan interactif, écran d'accueil du service.
 *   Tables  : la liste triée par « qui a besoin de moi ».
 *   Service : le pipeline des commandes (pré-commandes → bar → servies).
 *   Soirée  : la nuit en chiffres.
 * Un seul modèle mental : Commandes = ce que le bar prépare, Consos = le
 * grand livre de ce qui est servi (c'est lui qui consomme le crédit client).
 */
export default function VipHostDashboard() {
  const { t } = useLanguage();
  const night = useVipNight();
  const {
    guestProfileVenueId, scope, loading, noScope, connectionStale, activeEvent, events, selectedEventId, selectEvent,
    isPlanning, reservations, consumptions, orders, ordersByReservation, moments, floorPlan,
    menuItems, quickItems, zones, serviceInfo, doorQueue, refresh, createWalkin,
  } = night;
  const { venueName } = useStaffIdentity();

  // Notifications du club du serveur, plus celles portées par les soirées qu'il sert (soirée sans club, organisateur).
  const servedEventIds = useMemo(() => events.map(e => e.id), [events]);
  const { notifications, markAsRead } = useStaffNotifications({
    venueId: scope.staffVenueId,
    targetRole: 'vip_host',
    eventIds: servedEventIds,
  });

  const [tab, setTab] = useState<Tab>('home');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Le sélecteur de place garde l'ID, jamais une copie de la résa : un
  // collègue peut l'installer pendant que la feuille est ouverte.
  const [seatPicker, setSeatPicker] = useState<{ reservationId: string; moveMode: boolean } | null>(null);
  const [adjustFor, setAdjustFor] = useState<{ reservationId: string; tableId: string; moveMode: boolean } | null>(null);
  const [composerId, setComposerId] = useState<string | null>(null);
  // Point de vente en table (panier → relier/walk-in → addition → paiement).
  // Démarré depuis la carte du plan live ; un article touché amorce le panier.
  const [pos, setPos] = useState<{ open: boolean; seedItemId: string | null }>({ open: false, seedItemId: null });
  const [walkinSeatOpen, setWalkinSeatOpen] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [showFloorBackground, setShowFloorBackground] = useState(true);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  // Un envoi = un identifiant, gardé tant que l'envoi n'a pas réussi : un
  // renvoi après une réponse perdue (wifi du club) ne débite pas deux fois.
  // Clé = contenu du panier : un panier modifié après un échec repart sous un
  // NOUVEL identifiant (sinon le serveur rendrait le résultat de l'ancien).
  const cartRequestId = useRef<{ key: string; id: string } | null>(null);
  const posRequestId = useRef<{ key: string; id: string } | null>(null);
  const requestIdFor = (ref: React.MutableRefObject<{ key: string; id: string } | null>, reservationId: string, lines: CartLine[], extra = '') => {
    const key = reservationId + extra + JSON.stringify(lines.map(l => [l.menuItem?.id, l.quickItem?.id, l.quantity, l.mixers.map(m => [m.item.id, m.quantity])]));
    if (!ref.current || ref.current.key !== key) ref.current = { key, id: crypto.randomUUID() };
    return ref.current.id;
  };
  // Walk-in créé par le point de vente mais dont le service a échoué : le
  // renvoi le réutilise au lieu d'en créer un second (CA compté deux fois).
  const posWalkinId = useRef<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setCurrentUserId(data.session?.user?.id ?? null));
  }, []);

  // La prise de poste vit dans StaffNightPanel (rituel d'ouverture la nuit,
  // silencieuse en journée).

  const reservationById = useMemo(() => {
    const map = new Map<string, ServiceReservation>();
    reservations.forEach(r => map.set(r.id, r));
    return map;
  }, [reservations]);

  const selected = selectedId ? reservationById.get(selectedId) || null : null;
  const composerFor = composerId ? reservationById.get(composerId) || null : null;
  const seatFor = seatPicker ? reservationById.get(seatPicker.reservationId) || null : null;

  const openSeat = (r: ServiceReservation, moveMode = false) =>
    setSeatPicker({ reservationId: r.id, moveMode });

  // Un collègue a traité la résa pendant que la feuille était ouverte
  // (installée, marquée absente, terminée) : on referme et on le dit, au lieu
  // de laisser l'hôte agir sur un état qui n'existe plus.
  useEffect(() => {
    if (!seatPicker) return;
    const r = reservationById.get(seatPicker.reservationId);
    const stillValid = !!r && (seatPicker.moveMode
      ? ['placed', 'active', 'waiting'].includes(r.vipStatus)
      : r.vipStatus === 'waiting');
    if (!stillValid && !actionBusy) {
      setSeatPicker(null);
      toast.info(t('vipnight.handledByColleague'));
    }
  }, [seatPicker, reservationById, actionBusy, t]);

  // Nouveaux identifiants d'envoi à chaque ouverture du composeur / de la caisse.
  useEffect(() => {
    if (composerId) cartRequestId.current = null;
  }, [composerId]);
  useEffect(() => {
    if (pos.open) {
      posRequestId.current = null;
      posWalkinId.current = null;
    }
  }, [pos.open]);

  // Carte du plan live → ouvre le point de vente en table (panier d'abord).
  const handleStartOrder = (seedItemId?: string | null) => setPos({ open: true, seedItemId: seedItemId ?? null });

  // Tables promises à des clients pas encore installés : pré-placés (table
  // déjà attribuée, en attente) ou demande de table en cours. Un tap sur le
  // plan ouvre leur placement.
  const heldByTable = useMemo(() => heldTables(reservations), [reservations]);

  const serviceBadge = useMemo(() => {
    const pending = orders.filter(o => o.status === 'pending').length;
    const preordersArrived = orders.filter(
      o => o.status === 'preorder' && reservationById.get(o.reservationId)?.hasArrived
    ).length;
    return pending + preordersArrived;
  }, [orders, reservationById]);

  // État de préparation de la soirée sélectionnée : combien de résas, combien
  // déjà placées, combien de demandes de table à honorer, combien de
  // pré-commandes à prévoir. C'est le tableau de bord d'organisation en amont.
  const prep = useMemo(() => ({
    total: reservations.length,
    placed: reservations.filter(r => !!r.assignedTableId).length,
    requests: reservations.filter(r => r.placementStatus === 'requested' && !r.assignedTableId).length,
    preorders: orders.filter(o => o.status === 'preorder').length,
    guests: reservations.reduce((s, r) => s + (r.guestCount || 0), 0),
  }), [reservations, orders]);

  // Pastille de l'onglet Accueil : ce qui réclame une action MAINTENANT. En
  // préparation = résas pas encore placées ; en direct = à installer + commandes
  // en attente. Le détail vit dans la liste « À faire » de l'onglet Accueil.
  const homeBadge = useMemo(() => {
    const open = reservations.filter(r => !['finished', 'no_show', 'denied'].includes(r.vipStatus));
    if (isPlanning) return open.filter(r => !r.assignedTableId).length;
    return open.reduce((n, r) => {
      const info = serviceInfo.get(r.id);
      if (!info) return n;
      return n + (info.toSeat ? 1 : 0) + (info.pendingOrders > 0 ? 1 : 0);
    }, 0);
  }, [reservations, serviceInfo, isPlanning]);

  // ─── Actions ────────────────────────────────────────────────────────────────

  // Jamais le message brut du serveur (souvent en français, parfois technique) :
  // chaque cas connu a son libellé dans les trois langues.
  const placementErrorMessage = (error: unknown): string => {
    const code = (error as { code?: string } | null)?.code;
    const message = (error as Error | null)?.message || '';
    if (code === '23505') return t('vipHost.tableTaken');
    if (code === '23503') return t('vipHost.tableMissing');
    if (code === '23514') return t('vipnight.zoneFull');
    if (message.includes('menu item unavailable')) return t('vipnight.itemUnavailable');
    if (message.includes('reservation closed')) return t('vipnight.reservationClosed');
    if (code === '42501') return t('vipnight.forbidden');
    const vipKey = (error as { vipKey?: string } | null)?.vipKey;
    if (vipKey) return t(vipKey);
    return t('vipnight.error');
  };

  /** Toast d'échec d'une action : « un collègue est passé avant » ou l'erreur. */
  const reportError = (error: unknown) => {
    if (isAlreadyHandled(error)) {
      haptics.medium();
      toast.info(t('vipnight.handledByColleague'));
      return;
    }
    haptics.error();
    toast.error(placementErrorMessage(error));
  };

  const tableName = (tableId: string) =>
    floorPlan?.layout?.tables?.find(tb => tb.id === tableId)?.name || tableId;

  const handleSeatConfirm = async (tableId: string, adjustment?: PlacementArgs['adjustment']) => {
    if (!seatPicker || !seatFor) return;
    const reservation = seatFor;
    const { moveMode } = seatPicker;
    // Table promise à un autre client pas encore arrivé : c'est à l'hôte de
    // décider de la lui reprendre, jamais en silence.
    const holder = heldByTable.get(tableId);
    if (holder && holder.id !== reservation.id && !adjustment
        && !window.confirm(t('vipnight.tableHeldConfirm').replace('{name}', holder.fullName))) {
      return;
    }
    setActionBusy(true);
    try {
      // Règle de la Console : une table promise se libère d'abord (son client repasse « à l'arrivée »).
      if (holder && holder.id !== reservation.id && !adjustment) await night.releasePromisedTable(holder.id);
      if (moveMode) {
        await night.moveGuest(reservation.id, tableId, adjustment);
        toast.success(t('vipnight.guestMoved').replace('{name}', reservation.fullName).replace('{table}', tableName(tableId)));
      } else {
        const outcome = await night.seatGuest(reservation.id, tableId, adjustment);
        if (outcome === 'preassigned') {
          toast.success(t('vipnight.preassigned').replace('{name}', reservation.fullName).replace('{table}', tableName(tableId)));
        } else {
          toast.success(t('vipnight.seated').replace('{name}', reservation.fullName).replace('{table}', tableName(tableId)));
          // L'arrivée est traitée : on solde les notifications de cette résa.
          notifications
            .filter(n => n.notificationType === 'vip_entry' && n.referenceId === reservation.id && !n.readAt)
            .forEach(n => markAsRead(n.id));
        }
      }
      haptics.success();
      setSeatPicker(null);
    } catch (error) {
      // Table d'une autre formule : le serveur demande le choix surclassement offert / différence à régler sur place.
      if ((error as { code?: string } | null)?.code === 'YU005') {
        setAdjustFor({ reservationId: reservation.id, tableId, moveMode });
        return;
      }
      if (isAlreadyHandled(error)) setSeatPicker(null);
      reportError(error);
    } finally {
      setActionBusy(false);
    }
  };

  const handleMarkAbsent = async (status: 'no_show' | 'denied') => {
    if (!seatPicker) return;
    setActionBusy(true);
    try {
      await night.markAbsent(seatPicker.reservationId, status);
      toast.success(status === 'no_show' ? t('vipnight.markedNoShow') : t('vipnight.markedDenied'));
      setSeatPicker(null);
      setSelectedId(null);
    } catch (error) {
      if (isAlreadyHandled(error)) setSeatPicker(null);
      reportError(error);
    } finally {
      setActionBusy(false);
    }
  };

  const handleMarkArrived = async (r: ServiceReservation) => {
    try {
      await night.markArrived(r.id);
      haptics.success();
      toast.success(t('vipnight.markedArrived').replace('{name}', r.fullName));
    } catch (error) {
      reportError(error);
    }
  };

  const handleFinish = async (r: ServiceReservation) => {
    try {
      await night.finishService(r.id);
      haptics.success();
      toast.success(t('vipnight.finished'));
      setSelectedId(null);
    } catch (error) {
      reportError(error);
    }
  };

  const handleReopen = async (r: ServiceReservation) => {
    try {
      await night.reopenService(r.id);
      haptics.success();
    } catch (error) {
      reportError(error);
    }
  };

  const handleConfirmOrder = async (order: ServiceOrder) => {
    setBusyOrderId(order.id);
    try {
      const ok = await night.confirmOrder(order.id);
      if (ok) {
        haptics.success();
        toast.success(order.status === 'preorder' ? t('vipnight.preorderValidated') : t('vipnight.orderConfirmed'));
      } else {
        toast.info(t('vipnight.alreadyHandled'));
      }
    } catch (error) {
      reportError(error);
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleServeOrder = async (order: ServiceOrder) => {
    setBusyOrderId(order.id);
    try {
      const ok = await night.serveOrder(order);
      if (ok) {
        haptics.success();
        toast.success(t('vipnight.orderServed'));
      } else {
        toast.info(t('vipnight.alreadyHandled'));
      }
    } catch (error) {
      reportError(error);
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleCancelOrder = async (order: ServiceOrder) => {
    if (!window.confirm(t('vipnight.confirmCancelOrder'))) return;
    setBusyOrderId(order.id);
    try {
      const ok = await night.cancelOrder(order.id);
      if (ok) toast.success(t('vipnight.orderCancelled'));
      else toast.info(t('vipnight.alreadyHandled'));
    } catch (error) {
      reportError(error);
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleSubmitCart = async (lines: CartLine[], opts: { directServe: boolean; note?: string }) => {
    if (!composerFor) return;
    setActionBusy(true);
    try {
      await night.submitCart(composerFor.id, lines, {
        ...opts,
        requestId: requestIdFor(cartRequestId, composerFor.id, lines, `${opts.directServe}|${opts.note || ''}`),
      });
      haptics.success();
      toast.success(opts.directServe ? t('vipnight.servedAdded') : t('vipnight.orderSent'));
      setComposerId(null);
    } catch (error) {
      reportError(error);
    } finally {
      setActionBusy(false);
    }
  };

  const handleUndoConsumption = async (consumptionId: string) => {
    try {
      await night.undoConsumption(consumptionId);
      toast.success(t('vipnight.undoDone'));
    } catch {
      toast.error(t('vipnight.error'));
    }
  };

  // Point de vente en table : « Paiement validé » écrit le grand livre. Walk-in
  // → on crée d'abord la résa (enregistrée payée, frais 0), puis on sert le
  // panier ; table existante → on sert directement sur sa résa.
  const handlePosCommit = async (target: WalkinTarget, lines: CartLine[]) => {
    try {
      let reservationId: string;
      if (target.kind === 'walkin') {
        if (!posWalkinId.current) {
          posWalkinId.current = await createWalkin({
            zoneId: target.zoneId,
            fullName: target.fullName,
            guestCount: target.guestCount,
            totalPrice: cartTotal(lines),
            email: target.email,
            phone: target.phone,
          });
        }
        reservationId = posWalkinId.current;
      } else {
        reservationId = target.reservation.id;
      }
      await night.submitCart(reservationId, lines, { directServe: true, requestId: requestIdFor(posRequestId, reservationId, lines) });
      haptics.success();
      toast.success(t('vippos.done'));
      setPos({ open: false, seedItemId: null });
      posWalkinId.current = null;

      // Récap de commande + accès rapide pour créer le compte, si on a l'email
      // du client (walk-in, ou résa à la main déjà enregistrée). Non bloquant.
      const email = target.kind === 'walkin' ? target.email : target.reservation.userEmail;
      const isManual = target.kind === 'walkin' || ['manual', 'manual_open'].includes(target.reservation.purchaseSource || '');
      if (email && isManual) {
        supabase.functions
          .invoke('send-vip-confirmation', { body: { reservationId, type: 'walkin_summary' } })
          .catch(err => console.error('walkin summary email failed:', err));
      }
    } catch (error) {
      reportError(error);
    }
  };

  // Walk-in placé sur le plan dès l'entrée (addition ouverte : le CA suivra les
  // consommations). On crée la résa directement assignée à la table touchée.
  const handleWalkinSeat = async (input: { tableId: string; zoneId: string; fullName: string | null; guestCount: number; email: string | null; phone: string | null }) => {
    setActionBusy(true);
    try {
      await createWalkin({
        zoneId: input.zoneId,
        fullName: input.fullName,
        guestCount: input.guestCount,
        totalPrice: 0,
        assignedTableId: input.tableId,
        openTab: true,
        email: input.email,
        phone: input.phone,
      });
      haptics.success();
      toast.success(t('vipnight.walkinPlaced'));
      setWalkinSeatOpen(false);
    } catch (error) {
      reportError(error);
    } finally {
      setActionBusy(false);
    }
  };

  const handleScheduleMoment = async (kind: string, label: string | null, inMinutes: number) => {
    if (!selected) return;
    try {
      await night.scheduleMoment(selected.id, kind, label, new Date(Date.now() + inMinutes * 60000).toISOString());
      haptics.success();
      toast.success(t('vipnight.momentPlanned'));
    } catch (error) {
      reportError(error);
    }
  };

  const handleCompleteMoment = async (momentId: string) => {
    try {
      const done = await night.completeMoment(momentId);
      if (done) haptics.success();
      else toast.info(t('vipnight.handledByColleague'));
    } catch (error) {
      reportError(error);
    }
  };

  // ─── États globaux ──────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center" style={{ background: '#000' }}>
        <div className="h-12 w-12 animate-spin rounded-full border-2" style={{ borderColor: `${BORDER} ${BORDER} ${BORDER} ${RED}` }} />
      </div>
    );
  }

  if (noScope) {
    return (
      <div className="flex min-h-screen items-center justify-center px-6" style={{ background: '#000' }}>
        <div className="w-full max-w-sm text-center">
          <div className="mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-2xl" style={{ background: C_FAINT, border: `1px solid ${BORDER}` }}>
            <Crown className="h-6 w-6" style={{ color: T3 }} />
          </div>
          <h1 style={{ color: T1, fontSize: 19, fontWeight: 700, letterSpacing: '-0.01em' }}>{t('vipHost.noVenueTitle')}</h1>
          <p style={{ color: T2, fontSize: 14, lineHeight: 1.55, marginTop: 10 }}>{t('vipHost.noVenueBody')}</p>
        </div>
      </div>
    );
  }

  const tabs: { key: Tab; label: string; icon: typeof MapIcon; badge?: number }[] = [
    { key: 'home', label: t('vipnight.tabHome'), icon: Home, badge: homeBadge || undefined },
    { key: 'room', label: t('vipnight.tabRoom'), icon: MapIcon, badge: doorQueue.length || undefined },
    { key: 'tables', label: t('vipnight.tabTables'), icon: List },
    { key: 'service', label: t('vipnight.tabService'), icon: Bell, badge: serviceBadge || undefined },
    { key: 'night', label: t('vipnight.tabNight'), icon: BarChart3 },
  ];

  return (
    <div
      className="min-h-screen"
      // La tab bar est `fixed` : le padding bas couvre sa hauteur + l'indicateur
      // d'accueil iPhone, sinon le dernier élément passe dessous.
      style={{ background: '#000', paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 84px)' }}
    >
      <StaffOnboardingGate />
      <div className="pointer-events-none fixed inset-0 z-0" style={{ background: 'radial-gradient(120% 60% at 50% -10%,rgba(255,255,255,.025),transparent 55%)' }} />

      <StaffHeader
        role="vip_host"
        online={!connectionStale}
        // Sur cet écran, l'événement en cours prime sur le nom du club : c'est
        // le contexte qui change d'une nuit à l'autre.
        subtitle={activeEvent?.title}
        backButtonClassName="h-10 w-10 shrink-0"
        actions={<>
          <button
            type="button"
            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-all duration-150"
            style={{ background: C_FAINT, border: `1px solid ${BORDER}`, color: T2 }}
            onClick={() => refresh()}
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </>}
      />

      {/* Bandeau connexion perdue : données possiblement périmées, écritures gelées. */}
      {connectionStale && (
        <div
          className="sticky z-30 flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium"
          style={{
            top: 'calc(env(safe-area-inset-top, 0px) + 56px)',
            background: 'rgba(232,25,44,0.16)',
            color: '#FCA5A5',
            borderBottom: `1px solid ${BORDER}`,
          }}
        >
          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          {t('vipHost.connectionStale')}
        </div>
      )}

      {/* PublicPage n'enveloppe QUE le contenu défilant : header sticky, bandeau
          et tab bar fixed restent en sibling (un ancêtre transformé casserait
          leur positionnement). */}
      <PublicPage variant="flow">
        <main className="relative z-10 space-y-3 p-3">
          {/* ── Accueil : le poste de commande stratégique. Ce qui se passe, ce
              qu'il faut faire — pas le service lui-même (c'est la Salle). ── */}
          {tab === 'home' && (
            <>
              {/* Ce soir : consigne, chiffres du poste, équipe, appels */}
              <StaffNightPanel role="vip_host" />

              {/* Sélecteur des soirées (en cours + à venir) + bandeau de
                  préparation quand la soirée choisie n'a pas encore commencé. */}
              {activeEvent && (
                <VipEventBar
                  events={events}
                  selectedEventId={selectedEventId}
                  isPlanning={isPlanning}
                  prep={prep}
                  onSelect={id => {
                    haptics.selection();
                    selectEvent(id);
                  }}
                />
              )}

              {events.length === 0 && (
                <div className="flex items-center gap-3 rounded-2xl px-4 py-3.5" style={{ background: C_FAINT, border: `1px solid ${BORDER}` }}>
                  <CalendarOff className="h-5 w-5 shrink-0" style={{ color: T3 }} />
                  <div className="min-w-0">
                    <p style={{ color: T1, fontSize: 13.5, fontWeight: 600 }}>{t('vipnight.noEvent')}</p>
                    <p style={{ color: T3, fontSize: 11.5, marginTop: 1 }}>{t('vipnight.noEventHint')}</p>
                  </div>
                </div>
              )}

              {/* La liste « À faire » : à installer, demandes à honorer, commandes
                  et pré-commandes à valider, tables sous le minimum. */}
              {activeEvent && (
                <VipHomeTab
                  reservations={reservations}
                  serviceInfo={serviceInfo}
                  orders={orders}
                  isPlanning={isPlanning}
                  onSeat={r => openSeat(r)}
                  onSelect={r => setSelectedId(r.id)}
                  onGoToTables={() => {
                    haptics.selection();
                    setTab('tables');
                  }}
                />
              )}
            </>
          )}

          {tab === 'room' && (
            <>
              {/* Nouveau walk-in : créer + placer sur le plan dès l'entrée */}
              {activeEvent && (
                <button
                  type="button"
                  disabled={connectionStale}
                  onClick={() => { haptics.selection(); setWalkinSeatOpen(true); }}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl py-3 font-semibold transition-transform active:scale-[0.99] disabled:opacity-40"
                  style={{ background: 'rgba(231,193,90,0.12)', border: '1px solid rgba(231,193,90,0.4)', color: GOLD, fontSize: 13.5 }}
                >
                  <UserPlus className="h-4 w-4" />
                  {t('vipnight.walkinNew')}
                </button>
              )}

              {/* File de la porte : arrivés, pas encore installés */}
              {doorQueue.length > 0 && (
                <div>
                  <p className="mb-1.5 flex items-center gap-1.5 px-1" style={{ color: GOLD, fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                    <DoorOpen className="h-3.5 w-3.5" />
                    {t('vipnight.doorQueue')}
                  </p>
                  <div className="scrollbar-none -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
                    {doorQueue.map(r => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => openSeat(r)}
                        className="flex shrink-0 cursor-pointer items-center gap-2 rounded-full py-1.5 pl-1.5 pr-3 transition-all duration-150"
                        style={{ background: 'rgba(231,193,90,0.09)', border: '1px solid rgba(231,193,90,0.4)' }}
                      >
                        <span className="flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold" style={{ background: 'rgba(231,193,90,0.18)', color: GOLD }}>
                          {r.guestCount}
                        </span>
                        <span className="text-left">
                          <span className="block truncate" style={{ color: T1, fontSize: 12.5, fontWeight: 600, maxWidth: 120 }}>
                            {r.fullName}
                          </span>
                          <span className="block tabular-nums" style={{ color: T3, fontSize: 9.5 }}>
                            {fmtAge(r.checkedInAt)}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {floorPlan?.backgroundImageUrl && (
                <div className="flex items-center justify-end gap-2 px-1">
                  <Image className="h-3.5 w-3.5" style={{ color: T3 }} />
                  <span style={{ color: T3, fontSize: 11 }}>{t('vipnight.showBackground')}</span>
                  <Switch checked={showFloorBackground} onCheckedChange={setShowFloorBackground} className="scale-75" />
                </div>
              )}

              <ServiceFloorPlan
                floorPlan={floorPlan}
                reservations={reservations}
                serviceInfo={serviceInfo}
                mode="live"
                showBackground={showFloorBackground}
                onTableTap={(tableId, seated) => {
                  if (seated) {
                    haptics.selection();
                    setSelectedId(seated.id);
                    return;
                  }
                  const holder = heldByTable.get(tableId);
                  if (holder) {
                    haptics.selection();
                    openSeat(holder);
                  }
                }}
              />

              {/* Sous le plan : qui est à quelle table (le plan ne le dit pas
                  lisiblement). Un tap ouvre la fiche table + suivi conso. */}
              <OccupiedTablesList
                reservations={reservations}
                onSelect={r => setSelectedId(r.id)}
              />

              {/* Sous le plan : le pouls du service + la carte VIP en référence. */}
              {activeEvent && (
                <VipLivePanel
                  reservations={reservations}
                  serviceInfo={serviceInfo}
                  menuItems={menuItems}
                  isPlanning={isPlanning}
                  disabled={connectionStale}
                  onStartOrder={handleStartOrder}
                />
              )}
            </>
          )}

          {tab === 'tables' && (
            <ServiceTablesTab
              reservations={reservations}
              serviceInfo={serviceInfo}
              disabled={connectionStale}
              onSelect={r => setSelectedId(r.id)}
              onSeat={r => openSeat(r)}
            />
          )}

          {tab === 'service' && (
            <ServiceOrdersTab
              orders={orders}
              reservationById={reservationById}
              busyOrderId={busyOrderId}
              disabled={connectionStale}
              onConfirm={handleConfirmOrder}
              onServe={handleServeOrder}
              onCancel={handleCancelOrder}
              onGuestTap={r => setSelectedId(r.id)}
            />
          )}

          {tab === 'night' && (
            <ServiceNightTab
              reservations={reservations}
              consumptions={consumptions}
              serviceInfo={serviceInfo}
              moments={moments}
            />
          )}
        </main>
      </PublicPage>

      {/* Tab bar */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 backdrop-blur-xl"
        style={{ background: 'rgba(10,10,12,0.82)', borderTop: `1px solid ${BORDER}`, paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="mx-auto flex max-w-md">
          {tabs.map(({ key, label, icon: Icon, badge }) => {
            const active = tab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  haptics.selection();
                  setTab(key);
                }}
                className="relative flex min-w-0 flex-1 cursor-pointer flex-col items-center gap-1 pb-2 pt-2.5 transition-all duration-150"
                style={{ color: active ? T1 : T3 }}
              >
                <span className="relative">
                  <Icon className="h-5 w-5" style={{ color: active ? RED : undefined }} />
                  {!!badge && (
                    <span
                      className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold tabular-nums"
                      style={{ background: RED, color: '#fff' }}
                    >
                      {badge}
                    </span>
                  )}
                </span>
                <span className="max-w-full truncate px-1" style={{ fontSize: 10, fontWeight: active ? 700 : 500 }}>
                  {label}
                </span>
                {active && (
                  <span className="absolute inset-x-6 top-0 h-0.5 rounded-full" style={{ background: RED }} />
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Détail table */}
      <TableServiceSheet
        reservation={selected}
        info={selected ? serviceInfo.get(selected.id) || null : null}
        consumptions={selected ? consumptions.get(selected.id) || [] : []}
        orders={selected ? ordersByReservation.get(selected.id) || [] : []}
        moments={moments}
        venueId={guestProfileVenueId}
        currentUserId={currentUserId}
        busyOrderId={busyOrderId}
        disabled={connectionStale}
        onClose={() => setSelectedId(null)}
        onSeat={() => selected && openSeat(selected)}
        onMove={() => selected && openSeat(selected, true)}
        onMarkArrived={() => selected && handleMarkArrived(selected)}
        onOpenComposer={() => selected && setComposerId(selected.id)}
        onFinish={() => selected && handleFinish(selected)}
        onReopen={() => selected && handleReopen(selected)}
        onConfirmOrder={handleConfirmOrder}
        onServeOrder={handleServeOrder}
        onCancelOrder={handleCancelOrder}
        onUndoConsumption={handleUndoConsumption}
        onScheduleMoment={handleScheduleMoment}
        onCompleteMoment={handleCompleteMoment}
      />

      {/* Placement / déplacement */}
      <SeatPickerSheet
        open={!!seatPicker && !!seatFor}
        reservation={seatFor}
        moveMode={seatPicker?.moveMode || false}
        isPlanning={isPlanning}
        heldByTable={heldByTable}
        floorPlan={floorPlan}
        reservations={reservations}
        serviceInfo={serviceInfo}
        busy={actionBusy}
        disabled={connectionStale}
        onConfirm={handleSeatConfirm}
        onMarkAbsent={handleMarkAbsent}
        onClose={() => setSeatPicker(null)}
      />

      <HostAdjustmentSheet
        open={!!adjustFor}
        busy={actionBusy}
        onCancel={() => setAdjustFor(null)}
        onConfirm={async (adj) => { setAdjustFor(null); await handleSeatConfirm(adjustFor!.tableId, adj); }}
      />

      {/* Point de vente en table : panier → relier/walk-in → addition → paiement */}
      <WalkinPosSheet
        open={pos.open}
        seedItemId={pos.seedItemId}
        venueName={activeEvent?.hostName ?? venueName}
        eventTitle={activeEvent?.title}
        menuItems={menuItems}
        reservations={reservations}
        serviceInfo={serviceInfo}
        zones={zones}
        disabled={connectionStale}
        onCommit={handlePosCommit}
        onClose={() => setPos({ open: false, seedItemId: null })}
      />

      {/* Walk-in créé + placé sur le plan dès l'entrée */}
      <WalkinSeatSheet
        open={walkinSeatOpen}
        floorPlan={floorPlan}
        reservations={reservations}
        serviceInfo={serviceInfo}
        busy={actionBusy}
        disabled={connectionStale}
        onCreate={handleWalkinSeat}
        onClose={() => setWalkinSeatOpen(false)}
      />

      {/* Prise de commande sur une table (crédit prépayé) — ouverte depuis le détail */}
      <OrderComposerSheet
        open={!!composerFor}
        reservation={composerFor}
        info={composerFor ? serviceInfo.get(composerFor.id) || null : null}
        menuItems={menuItems}
        quickItems={quickItems}
        busy={actionBusy}
        disabled={connectionStale}
        onSubmit={handleSubmitCart}
        onClose={() => setComposerId(null)}
      />
    </div>
  );
}
