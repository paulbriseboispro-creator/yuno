import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { uniqueChannel } from '@/lib/realtime';

export interface StaffNotification {
  id: string;
  /** null = notification portée par la soirée (soirée sans club, serveur VIP d'un organisateur). */
  venueId: string | null;
  eventId?: string;
  targetRole: string;
  notificationType: string;
  title: string;
  message: string;
  referenceType?: string;
  referenceId?: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  createdAt: string;
  readAt?: string;
  readBy?: string;
  metadata: Record<string, unknown>;
}

/** Ligne brute `staff_notifications` telle que lue (select * / Realtime). */
interface StaffNotificationRow {
  id: string;
  venue_id: string | null;
  event_id?: string;
  target_role: string;
  notification_type: string;
  title: string;
  message: string;
  reference_type?: string;
  reference_id?: string;
  priority?: StaffNotification['priority'];
  created_at: string;
  read_at?: string;
  read_by?: string;
  metadata?: Record<string, unknown>;
}

interface UseStaffNotificationsOptions {
  venueId: string | null;
  targetRole: string;
  autoPlay?: boolean;
  /**
   * Soirées dont on lit AUSSI les notifications portées par la soirée (venue_id NULL) : le serveur VIP d'un
   * organisateur n'a pas de club (migration 20270101100000, porte is_event_vip_host côté base).
   */
  eventIds?: string[];
}

const toNotification = (n: StaffNotificationRow): StaffNotification => ({
  id: n.id,
  venueId: n.venue_id,
  eventId: n.event_id,
  targetRole: n.target_role,
  notificationType: n.notification_type,
  title: n.title,
  message: n.message,
  referenceType: n.reference_type,
  referenceId: n.reference_id,
  priority: n.priority || 'normal',
  createdAt: n.created_at,
  readAt: n.read_at,
  readBy: n.read_by,
  metadata: n.metadata || {},
});

export function useStaffNotifications({ venueId, targetRole, autoPlay = true, eventIds }: UseStaffNotificationsOptions) {
  const [notifications, setNotifications] = useState<StaffNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  // Clé stable : un nouveau tableau à chaque rendu ne doit pas relancer la lecture.
  const eventKey = (eventIds ?? []).filter(Boolean).join(',');
  const hasScope = !!venueId || eventKey !== '';

  const fetchNotifications = useCallback(async () => {
    if (!hasScope) {
      setLoading(false);
      return;
    }

    try {
      // Fetch notifications from last 24 hours
      const yesterday = new Date();
      yesterday.setHours(yesterday.getHours() - 24);

      let query = supabase
        .from('staff_notifications')
        .select('*');
      if (venueId && eventKey) {
        query = query.or(`venue_id.eq.${venueId},and(venue_id.is.null,event_id.in.(${eventKey}))`);
      } else if (venueId) {
        query = query.eq('venue_id', venueId);
      } else {
        query = query.is('venue_id', null).in('event_id', eventKey.split(','));
      }
      const { data, error } = await query
        .eq('target_role', targetRole)
        .gte('created_at', yesterday.toISOString())
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) throw error;

      const mapped: StaffNotification[] = ((data || []) as unknown as StaffNotificationRow[]).map(toNotification);

      setNotifications(mapped);
      setUnreadCount(mapped.filter(n => !n.readAt).length);
    } catch (error) {
      console.error('Error fetching staff notifications:', error);
    } finally {
      setLoading(false);
    }
  }, [hasScope, venueId, eventKey, targetRole]);

  // Play notification sound
  const playNotificationSound = useCallback(() => {
    if (!autoPlay) return;
    
    try {
      // Use Web Audio API for a simple beep
      const audioContext = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      const oscillator = audioContext.createOscillator();
      const gainNode = audioContext.createGain();
      
      oscillator.connect(gainNode);
      gainNode.connect(audioContext.destination);
      
      oscillator.frequency.value = 800;
      oscillator.type = 'sine';
      gainNode.gain.value = 0.3;
      
      oscillator.start();
      setTimeout(() => {
        oscillator.stop();
        audioContext.close();
      }, 200);

      // Vibration on mobile
      if (navigator.vibrate) {
        navigator.vibrate([200, 100, 200]);
      }
    } catch (e) {
      // Silent fail if audio not supported
    }
  }, [autoPlay]);

  // Subscribe to realtime updates
  useEffect(() => {
    if (!hasScope) return;

    fetchNotifications();

    const onInsert = (payload: { new: unknown }) => {
      const newNotif = payload.new as StaffNotificationRow;
      if (newNotif.target_role !== targetRole) return;
      // Pas de doublon : le filtre de la soirée écarte les lignes d'un club (elles arrivent par le filtre du club).
      const mapped = toNotification(newNotif);
      setNotifications(prev => [mapped, ...prev]);
      setUnreadCount(prev => prev + 1);
      // Play sound for high priority
      if (['high', 'urgent'].includes(mapped.priority)) {
        playNotificationSound();
      }
    };
    // Plusieurs hôtes : une notification traitée (lue) par un collègue
    // doit s'éteindre ici aussi, sinon chacun croit qu'elle attend encore.
    const onUpdate = (payload: { new: unknown }) => {
      const row = payload.new as { id: string; read_at: string | null; read_by: string | null };
      if (!row?.read_at) return;
      setNotifications(prev => {
        let changed = false;
        const next = prev.map(n => {
          if (n.id !== row.id || n.readAt) return n;
          changed = true;
          return { ...n, readAt: row.read_at ?? undefined, readBy: row.read_by ?? undefined };
        });
        if (changed) setUnreadCount(c => Math.max(0, c - 1));
        return changed ? next : prev;
      });
    };

    const filters: string[] = [];
    if (venueId) filters.push(`venue_id=eq.${venueId}`);
    if (eventKey) filters.push(`event_id=in.(${eventKey})`);

    let channel = supabase.channel(uniqueChannel(`staff_notifications_${venueId ?? 'events'}_${targetRole}`));
    for (const filter of filters) {
      const isEventFilter = filter.startsWith('event_id');
      channel = channel
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'staff_notifications', filter },
          (payload) => {
            if (isEventFilter && (payload.new as StaffNotificationRow).venue_id) return;
            onInsert(payload);
          })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'staff_notifications', filter }, onUpdate);
    }
    channel.subscribe(status => {
      // Reconnexion (écran verrouillé) : on rattrape ce qui est arrivé entre-temps.
      if (status === 'SUBSCRIBED') fetchNotifications();
    });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [hasScope, venueId, eventKey, targetRole, fetchNotifications, playNotificationSound]);

  const markAsRead = async (notificationId: string) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      
      const { error } = await supabase
        .from('staff_notifications')
        .update({
          read_at: new Date().toISOString(),
          read_by: user?.id,
        })
        .eq('id', notificationId);

      if (error) throw error;

      setNotifications(prev => 
        prev.map(n => n.id === notificationId ? { ...n, readAt: new Date().toISOString() } : n)
      );
      setUnreadCount(prev => Math.max(0, prev - 1));
    } catch (error) {
      console.error('Error marking notification as read:', error);
    }
  };

  const markAllAsRead = async () => {
    if (!hasScope) return;
    
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const unreadIds = notifications.filter(n => !n.readAt).map(n => n.id);
      
      if (unreadIds.length === 0) return;

      const { error } = await supabase
        .from('staff_notifications')
        .update({
          read_at: new Date().toISOString(),
          read_by: user?.id,
        })
        .in('id', unreadIds);

      if (error) throw error;

      setNotifications(prev => 
        prev.map(n => ({ ...n, readAt: n.readAt || new Date().toISOString() }))
      );
      setUnreadCount(0);
    } catch (error) {
      console.error('Error marking all as read:', error);
    }
  };

  return {
    notifications,
    unreadCount,
    loading,
    markAsRead,
    markAllAsRead,
    refresh: fetchNotifications,
  };
}
