import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";
import { sendApns, apnsConfigured, APNS_TOPIC, APNS_TOPIC_PRO } from "../_shared/apns.ts";
import { isAutoPushEnabled, autoTrackUrl, renderAutoTpl, resolveUserLang, logAutoPushOutcome } from "../_shared/auto-push.ts";
import { enqueueLineupAnnouncement } from "../_shared/push-engine.ts";
import { demoPreviewGuard } from "../_shared/demo-guard.ts";
import { vipArrivalCopy } from "../_shared/vip-arrival-text.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
};

function base64UrlToUint8Array(input: string): Uint8Array {
  const cleaned = input.replace(/=+$/g, '');
  const base64 = cleaned.replace(/-/g, '+').replace(/_/g, '/');
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(base64 + padding);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function uint8ArrayToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function generateVapidJWT(endpoint: string, vapidPrivateKey: string, vapidPublicKey: string): Promise<string> {
  const audience = new URL(endpoint).origin;
  const subject = 'mailto:contact@yunoapp.eu';

  const header = { typ: 'JWT', alg: 'ES256' };
  const now = Math.floor(Date.now() / 1000);
  const payload = { aud: audience, exp: now + 12 * 60 * 60, sub: subject };

  const headerB64 = uint8ArrayToBase64Url(new TextEncoder().encode(JSON.stringify(header)));
  const payloadB64 = uint8ArrayToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const unsignedToken = `${headerB64}.${payloadB64}`;

  const publicKeyBytes = base64UrlToUint8Array(vapidPublicKey);

  const key = await crypto.subtle.importKey('jwk', {
    kty: 'EC', crv: 'P-256',
    d: vapidPrivateKey,
    x: uint8ArrayToBase64Url(publicKeyBytes.slice(1, 33)),
    y: uint8ArrayToBase64Url(publicKeyBytes.slice(33, 65)),
  }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);

  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' }, key,
    new TextEncoder().encode(unsignedToken)
  );

  return `${unsignedToken}.${uint8ArrayToBase64Url(new Uint8Array(signature))}`;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const saltKeyBytes = salt.length > 0 ? salt : new Uint8Array(32);
  const saltKey = await crypto.subtle.importKey('raw', saltKeyBytes.buffer as ArrayBuffer, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const prk = new Uint8Array(await crypto.subtle.sign('HMAC', saltKey, ikm.buffer as ArrayBuffer));
  const prkKey = await crypto.subtle.importKey('raw', prk.buffer as ArrayBuffer, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);

  const hashLen = 32;
  const n = Math.ceil(length / hashLen);
  let t = new Uint8Array(0);
  const okm = new Uint8Array(n * hashLen);

  for (let i = 0; i < n; i++) {
    const input = new Uint8Array(t.length + info.length + 1);
    input.set(t, 0);
    input.set(info, t.length);
    input[input.length - 1] = i + 1;
    t = new Uint8Array(await crypto.subtle.sign('HMAC', prkKey, input.buffer as ArrayBuffer));
    okm.set(t, i * hashLen);
  }
  return okm.slice(0, length);
}

async function encryptPayload(
  payload: string,
  subscriberPublicKey: Uint8Array,
  subscriberAuth: Uint8Array
): Promise<{ encrypted: Uint8Array }> {
  const serverKeyPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const serverPublicKeyRaw = await crypto.subtle.exportKey('raw', serverKeyPair.publicKey);
  const serverPublicKey = new Uint8Array(serverPublicKeyRaw);

  const subscriberKey = await crypto.subtle.importKey('raw', subscriberPublicKey.buffer as ArrayBuffer, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: subscriberKey }, serverKeyPair.privateKey, 256));

  const salt = crypto.getRandomValues(new Uint8Array(16));

  const webPushInfo = new TextEncoder().encode('WebPush: info\0');
  const keyInfo = new Uint8Array(webPushInfo.length + subscriberPublicKey.length + serverPublicKey.length);
  keyInfo.set(webPushInfo, 0);
  keyInfo.set(subscriberPublicKey, webPushInfo.length);
  keyInfo.set(serverPublicKey, webPushInfo.length + subscriberPublicKey.length);

  const ikm = await hkdf(subscriberAuth, sharedSecret, keyInfo, 32);

  const cekInfo = new TextEncoder().encode('Content-Encoding: aes128gcm\0');
  const contentEncryptionKey = await hkdf(salt, ikm, cekInfo, 16);

  const nonceInfo = new TextEncoder().encode('Content-Encoding: nonce\0');
  const nonce = await hkdf(salt, ikm, nonceInfo, 12);

  const payloadBytes = new TextEncoder().encode(payload);
  const paddedPayload = new Uint8Array(payloadBytes.length + 1);
  paddedPayload.set(payloadBytes);
  paddedPayload[payloadBytes.length] = 2;

  const aesKey = await crypto.subtle.importKey('raw', contentEncryptionKey.buffer as ArrayBuffer, { name: 'AES-GCM' }, false, ['encrypt']);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce.buffer as ArrayBuffer }, aesKey, paddedPayload.buffer as ArrayBuffer));

  const recordSize = 4096;
  const encrypted = new Uint8Array(16 + 4 + 1 + serverPublicKey.length + ciphertext.length);
  let offset = 0;
  encrypted.set(salt, offset); offset += 16;
  encrypted[offset++] = (recordSize >>> 24) & 0xff;
  encrypted[offset++] = (recordSize >>> 16) & 0xff;
  encrypted[offset++] = (recordSize >>> 8) & 0xff;
  encrypted[offset++] = recordSize & 0xff;
  encrypted[offset++] = serverPublicKey.length;
  encrypted.set(serverPublicKey, offset); offset += serverPublicKey.length;
  encrypted.set(ciphertext, offset);

  return { encrypted };
}

// deno-lint-ignore no-explicit-any
type Subscription = { id: string; endpoint: string; p256dh: string | null; auth: string | null; platform?: string };

// ---------------------------------------------------------------------------
// APNs (iOS natif). Les lignes push_subscriptions avec platform='ios' portent
// le device token dans endpoint sous la forme 'apns:<token>'. Le JWT p8 et
// l'envoi générique vivent dans _shared/apns.ts (D3) — ce wrapper garde la
// logique métier : topic par app (B2C/Pro) + auto-purge des tokens morts.
// ---------------------------------------------------------------------------

/**
 * Envoie une alerte APNs à un device token. Retry sandbox sur BadDeviceToken
 * (builds Xcode dev) ; 410/Unregistered supprime la ligne.
 */
async function sendToApns(
  supabase: SupabaseClient,
  subscription: Subscription,
  payload: { title: string; body: string; url: string },
): Promise<'ok' | 'stale' | 'fail'> {
  // Topic par abonnement : app B2C ('ios') vs app Yuno Pro ('ios_pro').
  const topic = subscription.platform === 'ios_pro' ? APNS_TOPIC_PRO : APNS_TOPIC;
  if (!apnsConfigured() || !topic) {
    console.error(`[APNs] Secrets APNS_* non configurés (platform=${subscription.platform}) — ligne ignorée`);
    return 'fail';
  }
  const deviceToken = subscription.endpoint.replace(/^apns:/, '');
  // Accusé de réception (plan Shotgun, lot G) : une notification de CAMPAGNE
  // (`?pc=` dans l'URL) porte de quoi dire « reçue » — `mutable-content`
  // réveille la Notification Service Extension de l'app, qui renvoie
  // `yr.c` + `yr.s` à `ack_push_delivery`. Sans extension dans le binaire,
  // iOS affiche la notification telle quelle : ces deux clés sont inertes.
  const campaignId = campaignIdFromUrl(payload.url);
  const res = await sendApns({
    deviceToken,
    topic,
    pushType: 'alert',
    priority: 10,
    payload: {
      aps: {
        alert: { title: payload.title, body: payload.body },
        sound: 'default',
        ...(campaignId ? { 'mutable-content': 1 } : {}),
      },
      url: payload.url,
      ...(campaignId ? { yr: { c: campaignId, s: subscription.id } } : {}),
    },
  });

  if (res.ok) return 'ok';
  if (res.stale) {
    console.log(`[APNs] Removing stale ios token (HTTP ${res.status} ${res.reason}): ${deviceToken.slice(0, 12)}...`);
    await supabase.from('push_subscriptions').delete().eq('id', subscription.id);
    return 'stale';
  }
  console.error(`[APNs] Unexpected HTTP ${res.status} ${res.reason} for token ${deviceToken.slice(0, 12)}...`);
  return 'fail';
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** L'id de campagne porté par `?pc=` dans l'URL d'une notification, sinon null. */
function campaignIdFromUrl(url: string): string | null {
  try {
    const pc = new URL(url, 'https://yunoapp.eu').searchParams.get('pc');
    return pc && UUID_RE.test(pc) ? pc : null;
  } catch {
    return null;
  }
}

/**
 * Send one encrypted push to a single subscription. Returns 'ok', 'stale' (cleaned up),
 * or 'fail'. Stale subscriptions (401/403/404/410) are deleted so the table self-heals.
 * Routes par plateforme : lignes 'ios' → APNs, lignes 'web' → Web Push chiffré.
 */
async function sendToSubscription(
  supabase: SupabaseClient,
  subscription: Subscription,
  notificationPayload: string,
  vapidPublicKey: string,
  vapidPrivateKey: string,
): Promise<'ok' | 'stale' | 'fail'> {
  if (subscription.platform === 'ios' || subscription.endpoint.startsWith('apns:')) {
    let parsed: { title?: string; body?: string; url?: string } = {};
    try { parsed = JSON.parse(notificationPayload); } catch { /* payload construit en interne */ }
    return await sendToApns(supabase, subscription, {
      title: parsed.title || 'Yuno',
      body: parsed.body || '',
      url: parsed.url || '/',
    });
  }
  try {
    if (!subscription.p256dh || !subscription.auth) return 'fail';
    const subscriberPublicKey = base64UrlToUint8Array(subscription.p256dh);
    const subscriberAuth = base64UrlToUint8Array(subscription.auth);
    const { encrypted } = await encryptPayload(notificationPayload, subscriberPublicKey, subscriberAuth);
    const jwt = await generateVapidJWT(subscription.endpoint, vapidPrivateKey, vapidPublicKey);

    const body = encrypted.buffer.slice(encrypted.byteOffset, encrypted.byteOffset + encrypted.byteLength) as ArrayBuffer;

    const response = await fetch(subscription.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Encoding': 'aes128gcm',
        'Content-Length': encrypted.length.toString(),
        'TTL': '86400',
        'Authorization': `vapid t=${jwt}, k=${vapidPublicKey}`,
      },
      body,
    });

    if (response.ok || response.status === 201) return 'ok';
    if ([401, 403, 404, 410].includes(response.status)) {
      console.log(`[Push] Removing stale subscription (HTTP ${response.status}): ${subscription.endpoint.slice(0, 60)}...`);
      await supabase.from('push_subscriptions').delete().eq('id', subscription.id);
      return 'stale';
    }
    const txt = await response.text().catch(() => '');
    console.error(`[Push] Unexpected HTTP ${response.status} for ${subscription.endpoint.slice(0, 60)}: ${txt.slice(0, 200)}`);
    return 'fail';
  } catch (error) {
    console.error('[Push] Error sending to endpoint:', subscription.endpoint?.slice(0, 60), error);
    return 'fail';
  }
}

const APP_BASE_URL = 'https://yunoapp.eu';
const EMAIL_DOMAIN = Deno.env.get('EMAIL_DOMAIN') || 'yunoapp.eu';
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY');

// Inline dark email for "your followed DJ is playing in your city".
// No shared template dependency — keeps this function self-contained.
function buildDjLineupEmail(opts: {
  lang: string; djName: string; djPhoto: string | null | undefined;
  eventTitle: string | null; dateStr: string; city: string | null;
  eventUrl: string; firstName: string | null | undefined; unsubscribeToken: string | null | undefined;
}): string {
  const { lang, djName, djPhoto, eventTitle, dateStr, city, eventUrl, firstName, unsubscribeToken } = opts;
  const greeting = firstName ? (lang === 'fr' ? `Salut ${firstName} 👋` : lang === 'es' ? `Hola ${firstName} 👋` : `Hey ${firstName} 👋`) : '👋';
  const headline = lang === 'fr'
    ? `<strong>${djName}</strong> mixe dans ta ville`
    : lang === 'es'
    ? `<strong>${djName}</strong> pincha en tu ciudad`
    : `<strong>${djName}</strong> is playing in your city`;
  const sub = city && dateStr ? `${city} · ${dateStr}` : (city || dateStr || '');
  const ctaLabel = lang === 'fr' ? 'Voir la soirée' : lang === 'es' ? 'Ver el evento' : 'See the event';
  const unsub = lang === 'fr' ? 'Se désabonner' : lang === 'es' ? 'Cancelar suscripción' : 'Unsubscribe';
  const unsubUrl = unsubscribeToken ? `${APP_BASE_URL}/unsubscribe?token=${unsubscribeToken}` : `${APP_BASE_URL}/unsubscribe`;

  const photoBlock = djPhoto
    ? `<img src="${djPhoto}" alt="${djName}" width="80" height="80" style="border-radius:50%;object-fit:cover;display:block;margin:0 auto 16px;" />`
    : `<div style="width:80px;height:80px;border-radius:50%;background:#1a1a1a;display:flex;align-items:center;justify-content:center;margin:0 auto 16px;font-size:32px;line-height:80px;text-align:center;">🎧</div>`;

  return `<!DOCTYPE html>
<html lang="${lang}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#0a0a0a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#0a0a0a;padding:32px 16px;">
    <tr><td align="center">
      <table width="100%" style="max-width:480px;background:#111111;border-radius:16px;overflow:hidden;">
        <!-- Header -->
        <tr><td style="padding:32px 32px 24px;text-align:center;border-bottom:1px solid #222;">
          <span style="color:#ef4444;font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;">YUNO</span>
        </td></tr>
        <!-- Body -->
        <tr><td style="padding:32px;text-align:center;">
          ${photoBlock}
          <p style="color:#9ca3af;font-size:14px;margin:0 0 12px;">${greeting}</p>
          <p style="color:#ffffff;font-size:22px;font-weight:700;margin:0 0 8px;line-height:1.3;">${headline}</p>
          ${sub ? `<p style="color:#6b7280;font-size:14px;margin:0 0 24px;">${sub}</p>` : '<div style="height:24px;"></div>'}
          ${eventTitle ? `<p style="color:#e5e7eb;font-size:16px;font-weight:600;margin:0 0 24px;">${eventTitle}</p>` : ''}
          <a href="${eventUrl}" style="display:inline-block;background:#ef4444;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;padding:14px 32px;border-radius:10px;">${ctaLabel}</a>
        </td></tr>
        <!-- Footer -->
        <tr><td style="padding:20px 32px;text-align:center;border-top:1px solid #1f1f1f;">
          <a href="${unsubUrl}" style="color:#4b5563;font-size:12px;text-decoration:none;">${unsub}</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/**
 * A2 — un DJ suivi rejoint un line-up. Le PUSH passe par le moteur de
 * notifications (les fans entrent dans l'annonce de la soirée, arbitrée comme
 * toutes les autres) ; l'email de repli ne part qu'aux fans sans l'app.
 * Déclenché par le club, l'organisateur, le partenaire du collab ou le DJ
 * lui-même (sa propre présence à l'affiche).
 */
async function handleDjLineup(
  req: Request,
  supabase: SupabaseClient,
  _vapidPublicKey: string,
  _vapidPrivateKey: string,
  body: { event_id?: string; dj_ids?: string[]; dj_id?: string },
) {
  const eventId: string | undefined = body.event_id;
  const djIds: string[] = Array.isArray(body.dj_ids) ? body.dj_ids : (body.dj_id ? [body.dj_id] : []);
  if (!eventId || djIds.length === 0) {
    return new Response(JSON.stringify({ error: 'event_id and dj_ids required' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  // Authorize: the caller must own the event (venue owner or organizer).
  const authHeader = req.headers.get('Authorization') || '';
  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData } = await userClient.auth.getUser();
  const callerId = userData?.user?.id;
  if (!callerId) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  const { data: event } = await supabase
    .from('events')
    .select('id, title, start_at, venue_id, organizer_user_id, partner_organizer_id, location_city')
    .eq('id', eventId)
    .maybeSingle();
  if (!event) {
    return new Response(JSON.stringify({ error: 'event not found' }), { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  let owns = false;
  if (event.venue_id) {
    const { data: venue } = await supabase.from('venues').select('owner_id').eq('id', event.venue_id).maybeSingle();
    owns = venue?.owner_id === callerId;
  }
  // L'organisateur d'une soirée (menée chez un club comprise) et le
  // partenaire d'un collab composent aussi le line-up.
  if (!owns) owns = event.organizer_user_id === callerId || event.partner_organizer_id === callerId;
  if (!owns) {
    // Un DJ peut annoncer SA propre présence à l'affiche (cas : il vient
    // d'accepter une demande de booking liée à la soirée — le RPC d'acceptation
    // l'a inscrit dans event_djs). Chaque dj_id doit lui appartenir ET être
    // réellement au line-up de la soirée ; la dédup serveur empêche tout spam.
    const { data: ownRows } = await supabase
      .from('djs').select('id').eq('user_id', callerId).in('id', djIds);
    const ownIds = new Set((ownRows || []).map((d: { id: string }) => d.id));
    const { data: lineupRows } = await supabase
      .from('event_djs').select('dj_id').eq('event_id', eventId).in('dj_id', djIds);
    const lineupIds = new Set((lineupRows || []).map((r: { dj_id: string }) => r.dj_id));
    owns = djIds.every((id) => ownIds.has(id) && lineupIds.has(id));
  }
  if (!owns) {
    return new Response(JSON.stringify({ error: 'forbidden' }), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  // Kill switch plateforme (/admin/notifications) — coupe le push ET l'email
  // fallback : c'est la même notification « ton DJ joue près de chez toi ».
  if (!(await isAutoPushEnabled(supabase, 'dj_lineup'))) {
    return new Response(JSON.stringify({ success: true, skipped: 'disabled', sent: 0, targeted: 0 }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  let dateStr = '';
  if (event.start_at) {
    try {
      dateStr = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Paris' }).format(new Date(event.start_at));
    } catch { /* leave empty */ }
  }

  // PUSH : les fans de ces DJ entrent dans l'ANNONCE de la soirée, tenue par le
  // moteur de notifications (zone, grain personne, une annonce par personne et
  // par soirée, heures calmes, plafonds). Plus jamais un push immédiat à 2 h du
  // matin, ni une deuxième notification pour quelqu'un déjà prévenu.
  const queued = await enqueueLineupAnnouncement(supabase, eventId, djIds);
  const totalSent = 0;
  let totalTargeted = queued;

  // Qui recevra le push (app Yuno installée) ne reçoit pas l'email de repli.
  const pushReachable = new Set<string>();
  {
    // Grain PERSONNE : un fan suit le DJ par n'importe laquelle de ses fiches.
    const { data: persons } = await supabase.from('djs').select('user_id').in('id', djIds);
    const personIds = [...new Set((persons || []).map((d: { user_id: string | null }) => d.user_id).filter(Boolean) as string[])];
    const { data: fiches } = personIds.length
      ? await supabase.from('djs').select('id').in('user_id', personIds)
      : { data: [] as Array<{ id: string }> };
    const ficheIds = [...new Set([...djIds, ...(fiches || []).map((d: { id: string }) => d.id)])];
    const { data: fans } = await supabase
      .from('favorites').select('user_id').eq('favorite_type', 'dj').in('dj_id', ficheIds);
    const fanIds = [...new Set((fans || []).map((f: { user_id: string | null }) => f.user_id).filter(Boolean) as string[])];
    for (let i = 0; i < fanIds.length; i += 500) {
      const { data: subs } = await supabase
        .from('push_subscriptions').select('user_id').eq('platform', 'ios').in('user_id', fanIds.slice(i, i + 500));
      (subs || []).forEach((r: { user_id: string }) => pushReachable.add(r.user_id));
    }
  }

  // Email fallback: reach subscribers who didn't get push (no push sub or city unknown
  // for push, but they have an email and a matching city). Same dedup table — each
  // subscriber gets at most one notification (push wins, email covers the rest).
  if (RESEND_API_KEY) {
    for (const djId of djIds) {
      const { data: emailTargets, error: eErr } = await supabase.rpc('get_dj_lineup_email_targets', {
        p_event_id: eventId,
        p_dj_id: djId,
      });
      if (eErr) { console.error('[Email] targets RPC error:', eErr); continue; }
      const emailOnly = ((emailTargets || []) as Array<{ user_id: string }>).filter((r) => !pushReachable.has(r.user_id));
      if (!emailOnly.length) continue;

      const { data: dj } = await supabase
        .from('djs').select('stage_name, first_name, last_name, profile_image_url')
        .eq('id', djId).maybeSingle();
      const djName = dj?.stage_name || `${dj?.first_name || ''} ${dj?.last_name || ''}`.trim() || 'DJ';
      const { data: link } = await supabase
        .from('tracked_links').select('code')
        .eq('event_id', eventId).eq('dj_id', djId).eq('owner_kind', 'dj')
        .maybeSingle();
      const eventUrl = link?.code ? `${APP_BASE_URL}/l/${link.code}` : `${APP_BASE_URL}/event/${eventId}`;

      // Ligne renvoyée par get_dj_lineup_email_targets (seuls champs consommés).
      type DjLineupEmailTarget = {
        user_id: string;
        email: string;
        first_name: string | null;
        preferred_language: string | null;
        unsubscribe_token: string | null;
      };
      const batch = (emailOnly as DjLineupEmailTarget[]).map((r) => {
        const lang = r.preferred_language === 'fr' ? 'fr' : r.preferred_language === 'es' ? 'es' : 'en';
        const city: string = event.location_city || '';
        const subject = lang === 'fr'
          ? `🎧 ${djName} mixe à ${city}${dateStr ? ' · ' + dateStr : ''}`
          : lang === 'es'
          ? `🎧 ${djName} pincha en ${city}${dateStr ? ' · ' + dateStr : ''}`
          : `🎧 ${djName} is playing in ${city}${dateStr ? ' · ' + dateStr : ''}`;
        const html = buildDjLineupEmail({
          lang, djName, djPhoto: dj?.profile_image_url,
          eventTitle: event.title, dateStr, city,
          eventUrl, firstName: r.first_name, unsubscribeToken: r.unsubscribe_token,
        });
        const headers: Record<string, string> = {};
        if (r.unsubscribe_token) {
          const url = `${APP_BASE_URL}/unsubscribe?token=${r.unsubscribe_token}`;
          headers['List-Unsubscribe'] = `<${url}>`;
          headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
        }
        return { from: `Yuno <noreply@${EMAIL_DOMAIN}>`, to: [r.email], subject, html, headers };
      });

      // Send in chunks of 100 (Resend batch limit).
      for (let i = 0; i < batch.length; i += 100) {
        const chunk = batch.slice(i, i + 100);
        const res = await fetch('https://api.resend.com/emails/batch', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(chunk),
        });
        if (!res.ok) console.error('[Email] Resend batch error:', await res.text().catch(() => ''));
      }

      // Mark emailed users as notified so they don't receive push next time.
      const emailUserIds = emailOnly.map((r) => r.user_id);
      await supabase.from('dj_lineup_notifications').upsert(
        emailUserIds.map((uid: string) => ({ user_id: uid, event_id: eventId, dj_id: djId })),
        { onConflict: 'user_id,event_id,dj_id', ignoreDuplicates: true },
      );
      totalTargeted += emailUserIds.length;
    }
  }

  return new Response(JSON.stringify({ success: true, sent: totalSent, targeted: totalTargeted }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

// ---------------------------------------------------------------------------
// Live Activity — mise à jour du suivi de commande sur l'écran verrouillé /
// Dynamic Island. Déclenché par le trigger DB trg_order_live_activity_push
// (pg_net, x-cron-secret) à chaque changement de statut d'une commande qui a
// une activité démarrée (ligne live_activity_tokens non terminée).
// Miroir exact de la machine d'état de LiveOrderStatus.tsx.
// PAS d'alert dans ces pushes : la bannière « commande prête » part déjà par
// le push alert classique — l'activité, elle, se met à jour silencieusement.
// ---------------------------------------------------------------------------
async function handleLiveActivityUpdate(supabase: SupabaseClient, body: { order_id?: string }): Promise<Response> {
  const orderId: string | undefined = body.order_id;
  if (!orderId) {
    return new Response(JSON.stringify({ error: 'order_id required' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }
  if (!APNS_TOPIC) {
    return new Response(JSON.stringify({ error: 'APNS_TOPIC not configured' }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  const { data: order } = await supabase
    .from('orders')
    .select('id, status, token, token_used, ready_at, served_at, items')
    .eq('id', orderId)
    .maybeSingle();
  if (!order) {
    return new Response(JSON.stringify({ error: 'order not found' }), { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  // Même machine d'état que displayStatus() côté client.
  const status = order.served_at || order.status === 'served' || order.token_used
    ? 'served'
    : order.ready_at
    ? 'ready'
    : order.status === 'preparing' || order.status === 'confirmed'
    ? 'preparing'
    : 'pending';

  const { data: tokens } = await supabase
    .from('live_activity_tokens')
    .select('id, push_token')
    .eq('order_id', orderId)
    .is('ended_at', null);
  if (!tokens?.length) {
    return new Response(JSON.stringify({ message: 'no live activity', sent: 0 }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  const itemsSummary = ((order.items ?? []) as { name?: string; qty?: number; quantity?: number }[])
    .map((i) => `${i.qty ?? i.quantity ?? 1}× ${i.name ?? ''}`)
    .join(' · ')
    .slice(0, 120);
  const nowSec = Math.floor(Date.now() / 1000);
  const ended = status === 'served';
  const contentState = {
    status,
    pin: order.token ? String(order.token).slice(-4).toUpperCase() : null,
    items: itemsSummary,
  };

  let sent = 0;
  for (const row of tokens as { id: string; push_token: string }[]) {
    const res = await sendApns({
      deviceToken: row.push_token,
      topic: `${APNS_TOPIC}.push-type.liveactivity`,
      pushType: 'liveactivity',
      priority: status === 'ready' ? 10 : 5,
      payload: {
        aps: {
          timestamp: nowSec,
          event: ended ? 'end' : 'update',
          'content-state': contentState,
          ...(ended ? { 'dismissal-date': nowSec + 30 * 60 } : {}),
          // Filet : une activité qui ne reçoit plus rien s'affiche périmée
          // après 2h (fin de préparation largement dépassée).
          'stale-date': nowSec + 2 * 3600,
          'relevance-score': status === 'ready' ? 100 : 50,
        },
      },
    });
    if (res.ok) sent++;
    if (res.stale) {
      await supabase.from('live_activity_tokens').delete().eq('id', row.id);
    }
  }

  if (ended) {
    await supabase.from('live_activity_tokens').update({ ended_at: new Date().toISOString() }).eq('order_id', orderId).is('ended_at', null);
  }

  console.log(`[LiveActivity] order ${orderId} → ${status} (${sent}/${tokens.length} pushed)`);
  return new Response(JSON.stringify({ success: true, status, sent }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

// ---------------------------------------------------------------------------
// Commande prête — push alerte classique quand une commande boisson passe à
// « prête ». Déclenché par le trigger DB trg_order_live_activity_push (branche
// order_ready, transition ready_at NULL → non-NULL, pg_net + x-cron-secret).
// Comble le trou app-fermée : la Live Activity ne couvre que les clients qui
// l'ont démarrée, le Realtime ne couvre que l'app ouverte. Gated par le
// registre super admin (clé 'order_ready') + tracking auto_push_events.
// ---------------------------------------------------------------------------
async function handleOrderReady(supabase: SupabaseClient, body: { order_id?: string }, vapidPublicKey: string, vapidPrivateKey: string): Promise<Response> {
  const json = (payload: unknown, status = 200) =>
    new Response(JSON.stringify(payload), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  const orderId: string | undefined = body.order_id;
  if (!orderId) return json({ error: 'order_id required' }, 400);

  if (!(await isAutoPushEnabled(supabase, 'order_ready'))) {
    return json({ message: 'disabled', sent: 0 });
  }

  const { data: order } = await supabase
    .from('orders')
    .select('id, user_id, token')
    .eq('id', orderId)
    .maybeSingle();
  if (!order?.user_id) return json({ message: 'no user on order', sent: 0 });

  const lang = await resolveUserLang(supabase, order.user_id);
  const pin = order.token ? String(order.token).slice(-4).toUpperCase() : '';
  const tpl = renderAutoTpl('order_ready', lang, { pin }, pin ? 'default' : 'nopin');
  if (!tpl) return json({ message: 'no template', sent: 0 });

  // « Ta commande est prête » s'adresse au client au bar : app Yuno uniquement.
  const { data: subscriptions } = await supabase
    .from('push_subscriptions').select('*')
    .eq('user_id', order.user_id)
    .eq('platform', 'ios');
  if (!subscriptions?.length) return json({ message: 'no subscriptions', sent: 0 });

  const notificationPayload = JSON.stringify({
    title: tpl.title,
    body: tpl.body,
    icon: '/favicon.ico',
    badge: '/favicon.ico',
    url: autoTrackUrl('/my-orders', 'order_ready'),
  });

  let sent = 0;
  for (const sub of subscriptions) {
    const res = await sendToSubscription(supabase, sub, notificationPayload, vapidPublicKey, vapidPrivateKey);
    if (res === 'ok') sent++;
  }

  await logAutoPushOutcome(supabase, 'order_ready', order.user_id, sent > 0 ? 'sent' : 'failed', tpl.title);

  console.log(`[OrderReady] order ${orderId} → ${sent}/${subscriptions.length} pushed`);
  return json({ success: true, sent });
}

// ---------------------------------------------------------------------------
// Apple Wallet — pousse « viens re-télécharger le pass » aux devices
// enregistrés (web service PassKit de send-ticket-confirmation). Payload vide
// par spécification Apple ; topic = Pass Type ID, PAS le bundle de l'app.
// Déclenché par les triggers refund (pass voided) — Phase 5.
// ---------------------------------------------------------------------------
async function handleWalletPassUpdate(supabase: SupabaseClient, body: { serial?: string }): Promise<Response> {
  const serial: string | undefined = body.serial;
  const passTypeId = Deno.env.get('WALLET_PASS_TYPE_ID');
  if (!serial) {
    return new Response(JSON.stringify({ error: 'serial required' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }
  if (!passTypeId) {
    return new Response(JSON.stringify({ error: 'WALLET_PASS_TYPE_ID not configured' }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  const { data: regs } = await supabase
    .from('wallet_pass_registrations')
    .select('device_library_id, push_token')
    .eq('pass_serial', serial);
  if (!regs?.length) {
    return new Response(JSON.stringify({ message: 'no registrations', sent: 0 }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }

  let sent = 0;
  for (const reg of regs as { device_library_id: string; push_token: string }[]) {
    const res = await sendApns({
      deviceToken: reg.push_token,
      topic: passTypeId,
      pushType: 'alert',
      priority: 10,
      payload: { aps: {} },
    });
    if (res.ok) sent++;
    if (res.stale) {
      await supabase
        .from('wallet_pass_registrations')
        .delete()
        .eq('device_library_id', reg.device_library_id)
        .eq('pass_serial', serial);
    }
  }

  console.log(`[WalletPush] ${serial} → ${sent}/${regs.length} devices`);
  return new Response(JSON.stringify({ success: true, sent }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

// ---------------------------------------------------------------------------
// Push staff (app « Yuno Pro »).
//
// Déclenché par trg_staff_notification_push (AFTER INSERT sur
// staff_notifications, liste blanche de types côté DB). Le rôle de cette
// fonction : résoudre les destinataires, écrire le texte DANS LEUR LANGUE, et
// n'envoyer que sur l'app Pro.
//
// On ne réutilise pas title/message de la ligne staff_notifications : ils sont
// écrits en français en dur par les producteurs (pour l'inbox in-app). Un push
// atterrit sur l'écran verrouillé — il doit parler la langue du destinataire.
// ---------------------------------------------------------------------------

type Lang = 'fr' | 'en' | 'es';

/** Deep-link du dashboard concerné. Un rôle absent d'ici n'est pas dans l'app Pro. */
const ROLE_DEEPLINK: Record<string, string> = {
  vip_host: '/vip-host',
  barman: '/barman',
  bouncer: '/bouncer',
  cloakroom: '/cloakroom',
  promoter: '/promoter',
  // Rappel multi-rôles (soirée dans ~6h) : pas de dashboard unique — l'accueil
  // Pro redirige chaque membre vers le sien.
  all_staff: '/',
  // Cible 'owner' : les alertes qui s'adressent au patron du club, pas au staff
  // terrain (accès assisté Yuno). Sans cette entrée, le deeplink est undefined
  // et le push est jeté avant l'envoi.
  owner: '/owner/support-access',
};

const INCIDENT_LABEL: Record<Lang, Record<string, string>> = {
  fr: { incident_fight: 'Bagarre', incident_refusal: "Refus d'entrée", incident_medical: 'Urgence médicale', incident_other: 'Incident' },
  en: { incident_fight: 'Fight', incident_refusal: 'Entry refused', incident_medical: 'Medical emergency', incident_other: 'Incident' },
  es: { incident_fight: 'Pelea', incident_refusal: 'Entrada denegada', incident_medical: 'Urgencia médica', incident_other: 'Incidente' },
};

const CALL_LABEL: Record<Lang, Record<string, string>> = {
  fr: { backup: 'Renfort demandé', security: 'Sécurité demandée', vip_arrival: 'Arrivée VIP à la porte', stock: 'Problème de stock', info: 'Viens me voir' },
  en: { backup: 'Backup needed', security: 'Security needed', vip_arrival: 'VIP arrival at the door', stock: 'Stock issue', info: 'Come see me' },
  es: { backup: 'Refuerzo solicitado', security: 'Seguridad solicitada', vip_arrival: 'Llegada VIP en la puerta', stock: 'Problema de stock', info: 'Ven a verme' },
};

// metadata (jsonb) des lignes staff_notifications — seuls champs consommés ici.
type StaffPushMetadata = {
  zone_name?: string;
  guest_count?: number | string;
  guest_name?: string;
  order_number?: string | number;
  kind?: string;
  note?: string;
  call_kind?: string;
  from_name?: string;
  body_preview?: string;
  actor_id?: string;
  event_title?: string;
  start_time?: string;
  // Arrivée d'une personne d'une table (vip_entry, 16/12).
  arrival?: string;
  holder_name?: string;
  guest_number?: number | string;
  entered?: number | string;
  total?: number | string;
};

function staffPushCopy(type: string, lang: Lang, md: StaffPushMetadata | null): { title: string; body: string } | null {
  const zone = md?.zone_name ? ` — ${md.zone_name}` : '';
  const guests = Number(md?.guest_count) || 1;

  switch (type) {
    case 'vip_entry': {
      // Une notification par personne de la table : « Thomas est arrivé » /
      // « Un invité de Thomas est à la porte ». Sinon, l'arrivée d'une table d'une personne.
      const perPerson = vipArrivalCopy(md, lang);
      if (perPerson) return perPerson;
      const name = md?.guest_name || (lang === 'es' ? 'Cliente VIP' : lang === 'en' ? 'VIP guest' : 'Client VIP');
      if (lang === 'en') return { title: '🥂 VIP arrival', body: `${name} (${guests} ${guests > 1 ? 'guests' : 'guest'}) just arrived${zone}` };
      if (lang === 'es') return { title: '🥂 Llegada VIP', body: `${name} (${guests} pers.) acaba de llegar${zone}` };
      return { title: '🥂 Arrivée VIP', body: `${name} (${guests} pers.) vient d'arriver${zone}` };
    }
    case 'vip_order_request': {
      const name = md?.guest_name || (lang === 'es' ? 'Una mesa VIP' : lang === 'en' ? 'A VIP table' : 'Une table VIP');
      if (lang === 'en') return { title: '🍾 Order request', body: `${name} is waiting for your confirmation${zone}` };
      if (lang === 'es') return { title: '🍾 Solicitud de pedido', body: `${name} espera tu confirmación${zone}` };
      return { title: '🍾 Demande de commande', body: `${name} attend ta confirmation${zone}` };
    }
    case 'bar_order_new': {
      const num = md?.order_number ? ` #${md.order_number}` : '';
      if (lang === 'en') return { title: '🍹 New order', body: `An order${num} is waiting at the bar` };
      if (lang === 'es') return { title: '🍹 Nuevo pedido', body: `Un pedido${num} espera en la barra` };
      return { title: '🍹 Nouvelle commande', body: `Une commande${num} attend au bar` };
    }
    case 'door_incident': {
      const label = INCIDENT_LABEL[lang][md?.kind ?? ''] || INCIDENT_LABEL[lang].incident_other;
      const note = md?.note ? ` — ${md.note}` : '';
      if (lang === 'en') return { title: '🚨 Incident at the door', body: `${label}${note}` };
      if (lang === 'es') return { title: '🚨 Incidente en la puerta', body: `${label}${note}` };
      return { title: '🚨 Incident à la porte', body: `${label}${note}` };
    }
    case 'station_call': {
      // Appel entre postes : le libellé du message-type dans la langue du
      // destinataire, l'émetteur en corps. C'est une sirène, pas un chat.
      const label = CALL_LABEL[lang][md?.call_kind ?? ''] || CALL_LABEL[lang].info;
      const from = md?.from_name || (lang === 'es' ? 'Un compañero' : lang === 'en' ? 'A teammate' : 'Un collègue');
      if (lang === 'en') return { title: `📻 ${label}`, body: from };
      if (lang === 'es') return { title: `📻 ${label}`, body: from };
      return { title: `📻 ${label}`, body: from };
    }
    case 'night_brief': {
      const preview = md?.body_preview || '';
      if (lang === 'en') return { title: "📋 Tonight's brief", body: preview };
      if (lang === 'es') return { title: '📋 Consigna de la noche', body: preview };
      return { title: '📋 Consigne du soir', body: preview };
    }
    case 'event_prep_6h': {
      // Rappel d'exploitation ~6h avant le début : préparer le service.
      const ev = md?.event_title || (lang === 'es' ? 'tu evento' : lang === 'en' ? 'your event' : 'ta soirée');
      const at = md?.start_time ? ` (${md.start_time})` : '';
      if (lang === 'en') return { title: '📣 Tonight — get ready', body: `${ev} starts in ~6h${at}. Prep your station.` };
      if (lang === 'es') return { title: '📣 Esta noche — prepárate', body: `${ev} empieza en ~6h${at}. Prepara tu puesto.` };
      return { title: '📣 Ce soir — prépare-toi', body: `${ev} commence dans ~6h${at}. Prépare ton poste.` };
    }
    // Accès assisté Yuno : le consentement doit se voir au moment où il se
    // joue. Un accès qu'on découvre le lendemain n'est pas un accès consenti.
    case 'support_access_requested': {
      if (lang === 'en') return { title: '🛟 Yuno support access', body: 'The Yuno team is asking to help you set up your account. Tap to accept or decline.' };
      if (lang === 'es') return { title: '🛟 Acceso asistido Yuno', body: 'El equipo de Yuno pide ayudarte a configurar tu cuenta. Toca para aceptar o rechazar.' };
      return { title: '🛟 Accès assisté Yuno', body: "L'équipe Yuno demande à vous aider à configurer votre compte. Touchez pour accepter ou refuser." };
    }
    case 'support_access_session': {
      if (lang === 'en') return { title: '🛟 Yuno is in your account', body: 'A session just opened. Everything is logged, and you can cut access at any time.' };
      if (lang === 'es') return { title: '🛟 Yuno está en tu cuenta', body: 'Una sesión acaba de abrirse. Todo queda registrado y puedes cortar el acceso cuando quieras.' };
      return { title: '🛟 Yuno est dans votre compte', body: "Une session vient de s'ouvrir. Tout est journalisé et vous pouvez couper l'accès à tout moment." };
    }
    case 'support_access_ended': {
      if (lang === 'en') return { title: '🛟 Yuno access ended', body: 'The assisted access to your account is over.' };
      if (lang === 'es') return { title: '🛟 Acceso Yuno finalizado', body: 'El acceso asistido a tu cuenta ha terminado.' };
      return { title: '🛟 Accès Yuno terminé', body: "L'accès assisté à votre compte est terminé." };
    }
    default:
      return null; // type hors catalogue : pas de push (la DB filtre déjà, ceci est la ceinture).
  }
}

// Push du serveur VIP passés par le registre super admin (clé, textes AUTO_PUSH, semés éteints). Les autres types
// staff gardent leur texte (staffPushCopy) et ne sont pas gatés.
const STAFF_REGISTRY_KEY: Record<string, string> = {
  vip_client_call: 'vip_host_call',
  vip_bill_request: 'vip_host_bill',
  vip_arrived_waiting: 'vip_host_waiting',
  vip_moment_soon: 'vip_host_moment',
};

const VIP_FALLBACK: Record<Lang, { table: string; guest: string }> = {
  fr: { table: 'Une table', guest: 'Le client' },
  en: { table: 'A table', guest: 'The guest' },
  es: { table: 'Una mesa', guest: 'El cliente' },
};

/** Lien profond du serveur VIP : la soirée, puis la commande ou la réservation visée. */
function vipHostDeeplink(notif: { event_id: string | null; reference_type: string | null; reference_id: string | null }): string {
  const q = new URLSearchParams();
  if (notif.event_id) q.set('event', notif.event_id);
  if (notif.reference_id && notif.reference_type === 'vip_table_order') q.set('order', notif.reference_id);
  if (notif.reference_id && notif.reference_type === 'table_reservation') q.set('reservation', notif.reference_id);
  const qs = q.toString();
  return qs ? `/vip-host?${qs}` : '/vip-host';
}

async function handleStaffNotification(supabase: SupabaseClient, body: { notification_id?: string }): Promise<Response> {
  const json = (payload: unknown, status = 200) =>
    new Response(JSON.stringify(payload), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  const notificationId = body.notification_id;
  if (!notificationId) return json({ error: 'notification_id required' }, 400);

  const { data: notif } = await supabase
    .from('staff_notifications')
    .select('id, venue_id, event_id, target_role, notification_type, metadata, reference_type, reference_id')
    .eq('id', notificationId)
    .maybeSingle();
  if (!notif) return json({ message: 'notification not found', sent: 0 });

  const baseUrl = ROLE_DEEPLINK[notif.target_role];
  if (!baseUrl) return json({ message: `role ${notif.target_role} not in the Pro app`, sent: 0 });
  // Le serveur VIP atterrit sur la bonne soirée et la bonne table / commande (vip_entry, vip_order_request compris).
  const registryKey = STAFF_REGISTRY_KEY[notif.notification_type];
  const url = notif.target_role === 'vip_host'
    ? (registryKey ? autoTrackUrl(vipHostDeeplink(notif), registryKey) : vipHostDeeplink(notif))
    : baseUrl;
  if (registryKey && !(await isAutoPushEnabled(supabase, registryKey))) {
    return json({ message: `${registryKey} disabled`, sent: 0 });
  }

  // Notification portée par la SOIRÉE (venue_id NULL, migration 20270101100000) :
  // soirée sans club, ou organisateur qui a ses propres serveurs VIP. Les
  // destinataires sont les serveurs VIP de l'organisateur (org_staff), lus par
  // vip_event_host_user_ids — jamais le staff d'un club.
  let staff: { id: string; preferred_language: string | null }[];
  if (!notif.venue_id) {
    if (!notif.event_id || notif.target_role !== 'vip_host') {
      return json({ message: 'event-scoped notification without event or for another role', sent: 0 });
    }
    const { data: hostRows } = await supabase.rpc('vip_event_host_user_ids', { p_event_id: notif.event_id });
    const hostIds = ((hostRows ?? []) as { user_id: string }[]).map((r) => r.user_id);
    if (!hostIds.length) return json({ message: 'no event vip host', sent: 0 });
    const { data: hostProfiles } = await supabase
      .from('profiles').select('id, preferred_language').in('id', hostIds);
    staff = hostProfiles ?? [];
  } else {
    // Destinataires : le staff de CE club qui porte CE rôle. Le rattachement
    // staff↔club vit sur profiles.venue_id (user_roles ne porte pas de venue_id) —
    // même source de vérité que useStaffVenue() côté app.
    const { data: staffRows } = await supabase
      .from('profiles').select('id, preferred_language').eq('venue_id', notif.venue_id);
    staff = staffRows ?? [];
  }

  // Résolution des destinataires.
  //  • cas normal : le staff de ce club qui porte CE rôle.
  //  • cas 'all_staff' (rappel soirée T-6h) : tout le staff du club, tous rôles
  //    confondus, + le patron (souvent rattaché via venues.owner_id plutôt que
  //    profiles.venue_id) — sans filtre de rôle.
  let recipients: Set<string>;
  if (!notif.venue_id) {
    recipients = new Set<string>(staff.map((s) => s.id));
  } else if (notif.target_role === 'all_staff') {
    const { data: venue } = await supabase
      .from('venues').select('owner_id').eq('id', notif.venue_id).maybeSingle();
    if (venue?.owner_id && !staff.some((s: { id: string }) => s.id === venue.owner_id)) {
      const { data: ownerProfile } = await supabase
        .from('profiles').select('id, preferred_language').eq('id', venue.owner_id).maybeSingle();
      if (ownerProfile) staff.push(ownerProfile);
    }
    recipients = new Set<string>(staff.map((s: { id: string }) => s.id));
  } else {
    if (!staff.length) return json({ message: 'no staff at venue', sent: 0 });
    const { data: roleRows } = await supabase
      .from('user_roles').select('user_id')
      .eq('role', notif.target_role)
      .in('user_id', staff.map((s: { id: string }) => s.id));
    recipients = new Set<string>((roleRows ?? []).map((r: { user_id: string }) => r.user_id));
  }

  // On ne se notifie pas de son propre geste (ex : le videur qui signale l'incident).
  if (notif.metadata?.actor_id) recipients.delete(notif.metadata.actor_id);
  if (!recipients.size) return json({ message: 'no recipient', sent: 0 });

  const langById = new Map<string, Lang>(
    staff.map((s: { id: string; preferred_language: string | null }) => [
      s.id,
      (['fr', 'en', 'es'].includes(s.preferred_language ?? '') ? s.preferred_language : 'fr') as Lang,
    ]),
  );

  // 'ios_pro' seulement : une alerte de service n'a rien à faire sur l'app
  // grand public que le staff a peut-être aussi installée sur le même téléphone.
  const { data: subscriptions } = await supabase
    .from('push_subscriptions').select('*')
    .in('user_id', [...recipients])
    .eq('platform', 'ios_pro');
  if (!subscriptions?.length) return json({ message: 'no ios_pro subscription', sent: 0 });

  let sent = 0;
  let failed = 0;
  for (const sub of subscriptions) {
    const lang = langById.get(sub.user_id) ?? 'fr';
    let copy: { title: string; body: string } | null;
    if (registryKey) {
      const md = (notif.metadata ?? {}) as Record<string, unknown>;
      const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
      copy = renderAutoTpl(registryKey, lang, {
        table: str(md.table_label) ?? VIP_FALLBACK[lang].table,
        guest: str(md.guest_name) ?? VIP_FALLBACK[lang].guest,
        moment: str(md.moment_label) ?? '',
      });
    } else {
      copy = staffPushCopy(notif.notification_type, lang, notif.metadata ?? {});
    }
    if (!copy) continue;
    const res = await sendToApns(supabase, sub, { ...copy, url });
    if (res === 'ok') sent++; else failed++;
    if (registryKey) await logAutoPushOutcome(supabase, registryKey, sub.user_id, res === 'ok' ? 'sent' : 'failed', copy.title);
  }

  console.log(`[StaffPush] ${notif.notification_type} → ${notif.target_role}@${notif.venue_id ?? `event:${notif.event_id}`}: ${sent}/${subscriptions.length}`);
  return json({ success: true, sent, failed, total: subscriptions.length });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }
  // Lien démo : lecture seule garantie côté serveur (_shared/demo-guard.ts).
  const demoRefusal = await demoPreviewGuard(req, corsHeaders);
  if (demoRefusal) return demoRefusal;

  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    // Web push abandonné (stratégie app-first : les visiteurs web sont
    // redirigés vers l'app iOS). Les clés VAPID sont devenues optionnelles —
    // leur absence ne doit JAMAIS bloquer les envois APNs. Les lignes 'web'
    // ne sont plus ciblées (filtres plus bas).
    const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY') || '';
    const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY') || '';

    const reqBody = await req.json();

    // Appels privilégiés : service-role bearer (fns internes) OU x-cron-secret
    // (triggers DB via pg_net — Vault, même pattern que les crons).
    const authHeader = req.headers.get('Authorization') || '';
    const bearer = authHeader.replace('Bearer ', '').trim();
    const cronSecret = Deno.env.get('CRON_SECRET');
    const isCronCall = !!cronSecret && req.headers.get('x-cron-secret') === cronSecret;
    const isServiceCall =
      (!!bearer && bearer === Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) || isCronCall;

    // A2: fan-out to a DJ's followers (geo-filtered) when added to a line-up.
    if (reqBody?.action === 'dj_lineup') {
      return await handleDjLineup(req, supabase, vapidPublicKey, vapidPrivateKey, reqBody);
    }

    // Live Activity + Wallet + commande prête : triggers DB / appels internes uniquement.
    if (reqBody?.action === 'live_activity_update' || reqBody?.action === 'wallet_pass_update' || reqBody?.action === 'order_ready') {
      if (!isServiceCall) {
        return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }
      return reqBody.action === 'live_activity_update'
        ? await handleLiveActivityUpdate(supabase, reqBody)
        : reqBody.action === 'wallet_pass_update'
          ? await handleWalletPassUpdate(supabase, reqBody)
          : await handleOrderReady(supabase, reqBody, vapidPublicKey, vapidPrivateKey);
    }

    // Push staff : trigger DB (trg_staff_notification_push) uniquement. Le
    // corps ne porte qu'un notification_id — les destinataires sont résolus
    // ici, donc un appelant non privilégié ne peut pas se choisir une cible.
    if (reqBody?.action === 'staff_notification') {
      if (!isServiceCall) {
        return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }
      return await handleStaffNotification(supabase, reqBody);
    }

    // Default: send to a single user's subscriptions.
    // This path is a PRIVILEGED relay. Internal callers pass the service-role key;
    // staff UIs (Barman, Click&Collect) call it with a logged-in staff session to
    // notify a customer. With verify_jwt=false it was an OPEN relay — anyone holding
    // the public anon key could push arbitrary phishing to any user_id. Require the
    // service-role bearer OR an authenticated caller holding a privileged role.
    {
      if (!isServiceCall) {
        const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
          global: { headers: { Authorization: authHeader } },
        });
        const { data: userData } = await userClient.auth.getUser();
        const callerId = userData?.user?.id;
        if (!callerId) {
          return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }
        const PRIVILEGED = new Set(['barman', 'bouncer', 'cloakroom', 'vip_host', 'manager', 'owner', 'organizer', 'dj', 'admin']);
        const { data: callerRoles } = await supabase.from('user_roles').select('role').eq('user_id', callerId);
        let allowed = (callerRoles ?? []).some((r: { role: string }) => PRIVILEGED.has(r.role));
        if (!allowed) {
          const { data: orgStaff } = await supabase
            .from('org_staff').select('role').eq('user_id', callerId).eq('invitation_status', 'accepted').limit(1);
          allowed = !!(orgStaff && orgStaff.length > 0);
        }
        if (!allowed) {
          return new Response(JSON.stringify({ error: 'forbidden' }), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }
      }
    }

    const { user_id, payload, platforms } = reqBody;
    if (!user_id || !payload) {
      return new Response(JSON.stringify({ error: 'user_id and payload required' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    // Une même personne peut avoir Yuno ET Yuno Pro sur le même téléphone. Sans
    // `platforms`, la notif partait sur les deux apps et arrivait en double.
    // Chaque appelant déclare donc l'app visée ('ios' = client, 'ios_pro' = pro).
    const ALLOWED_PLATFORMS = ['ios', 'ios_pro'];
    let targetPlatforms = Array.isArray(platforms)
      ? platforms.filter((p: unknown) => typeof p === 'string' && ALLOWED_PLATFORMS.includes(p))
      : [];
    if (targetPlatforms.length === 0) {
      // Repli sur l'ancien comportement plutôt que de perdre la notification —
      // mais on le trace pour repérer l'appelant qui n'a pas encore migré.
      console.warn(`[PUSH] no platforms specified for user ${user_id} — falling back to both apps`);
      targetPlatforms = ALLOWED_PLATFORMS;
    }

    // App iOS uniquement — les abonnements 'web' hérités sont ignorés.
    const { data: subscriptions, error: subError } = await supabase
      .from('push_subscriptions').select('*').eq('user_id', user_id)
      .in('platform', targetPlatforms);
    if (subError || !subscriptions?.length) {
      return new Response(JSON.stringify({ message: 'No subscriptions found', sent: 0 }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const notificationPayload = JSON.stringify({
      title: payload.title || 'Yuno',
      body: payload.body || 'Nouvelle notification',
      icon: payload.icon || '/favicon.ico',
      badge: '/favicon.ico',
      url: payload.url || '/',
    });

    let successCount = 0;
    let failCount = 0;
    for (const subscription of subscriptions) {
      const res = await sendToSubscription(supabase, subscription, notificationPayload, vapidPublicKey, vapidPrivateKey);
      if (res === 'ok') successCount++; else failCount++;
    }

    return new Response(JSON.stringify({ success: true, sent: successCount, failed: failCount, total: subscriptions.length }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Internal error';
    return new Response(JSON.stringify({ error: msg }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  }
});
