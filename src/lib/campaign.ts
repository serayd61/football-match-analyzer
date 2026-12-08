// ============================================================================
// CAMPAIGN UTIL — toplu e-posta kampanyaları için ortak yardımcılar
// Unsubscribe token (HMAC), kampanya anahtarları, URL üreticiler.
// ============================================================================

import crypto from 'crypto';
import { SITE_URL } from '@/lib/seo';

export const WORLD_CUP_CAMPAIGN_KEY = 'worldcup-2026-launch';
// Yeniden gönderim (warm-up) — domain doğrulandıktan sonra 3 dilli mail ile
// taze itibar için küçük partiler halinde tekrar gönderim. Ayrı log anahtarı
// olduğu için ilk kampanyanın "sent" kayıtları bunu bloklamaz.
export const WORLD_CUP_RELAUNCH_KEY = 'worldcup-2026-relaunch';
// Re-engagement (win-back) — kayıtlı ama abone olmayan kullanıcılara İngilizce
// "geri gel, yenilenen siteyi incele" çağrısı. Ayrı log anahtarı.
export const REENGAGE_CAMPAIGN_KEY = 'reengage-2026-06';
// Hoşgeldin — yeni ücretsiz kayıtlılara "3 free analiz hazır, gel test et".
// Ayrı log anahtarı → mükerrer engeli kendi içinde (kişi bir kez alır).
export const WELCOME_CAMPAIGN_KEY = 'welcome-2026-07';

// Unsubscribe token'ı için sunucu-yalnızca sır (URL'de email + token gider).
function secret(): string {
  return process.env.NEXTAUTH_SECRET || process.env.CRON_SECRET || 'fallback-unsub-secret';
}

/** Verilen e-posta için imzalı unsubscribe token'ı üretir. */
export function unsubscribeToken(email: string): string {
  return crypto
    .createHmac('sha256', secret())
    .update(email.toLowerCase().trim())
    .digest('hex')
    .slice(0, 24);
}

/** Token doğrulama (sabit-zaman karşılaştırma). */
export function verifyUnsubscribeToken(email: string, token: string): boolean {
  const expected = unsubscribeToken(email);
  if (!token || token.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));
  } catch {
    return false;
  }
}

/** "Neden yarım kaldı" bağlantısı için ayrı amaçlı imza (2026-12-08); unsubscribe token'ı ile aynı değil. */
export function reasonToken(email: string): string {
  return crypto.createHmac('sha256', secret()).update(`checkout-reason:${email.toLowerCase().trim()}`).digest('hex').slice(0, 24);
}
export function verifyReasonToken(email: string, token: string): boolean {
  const expected = reasonToken(email);
  if (!token || token.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));
  } catch {
    return false;
  }
}
/** Kurtarma e-postasındaki tek tıklık cevap bağlantısı. */
export function checkoutReasonUrl(email: string, reason: string): string {
  const e = encodeURIComponent(email.toLowerCase().trim());
  return `${SITE_URL}/api/checkout-reason?email=${e}&token=${reasonToken(email)}&r=${encodeURIComponent(reason)}`;
}

/** Tam unsubscribe URL'i (e-posta footer'ında kullanılır). */
export function unsubscribeUrl(email: string): string {
  const e = encodeURIComponent(email.toLowerCase().trim());
  const t = unsubscribeToken(email);
  return `${SITE_URL}/api/unsubscribe?email=${e}&token=${t}`;
}

export { SITE_URL };
/** Android uygulaması (2026-10-30): deneme/hoşgeldin e-postalarında vurgulanır. */
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=pro.footballanalytics';

// Ödemesi checkout'ta düşmüş kullanıcılar (subscriptions.status='incomplete',
// plan='pro'). Zorunlu 3DS düzeltmesi (4 Ağu 2026) sonrası tek seferlik
// "tekrar dene" daveti. Kendi dedup anahtarı — teklif kampanyasından bağımsız.
// Yarım kalan kayıtlar (Ara 2025 – Oca 2026 checkout'u bitirmemiş 49 kişi).
export const UNFINISHED_SIGNUP_CAMPAIGN_KEY = 'unfinished-signup-2026-08';

// Google Play lansman duyurusu (2026-10-30): kayıtlı tüm üyelere tek seferlik,
// QR kod + mağaza düğmesi. Kendi dedup anahtarı; unsubscribe'lar atlanır.
export const PLAY_LAUNCH_CAMPAIGN_KEY = 'play-launch-2026-10';
// Telegram tanıtımı (2026-10-31): her yeni kayda tek seferlik "günlük seçimler kanalda" e-postası.
export const TELEGRAM_INTRO_CAMPAIGN_KEY = 'telegram-intro-2026-11';
export const TELEGRAM_URL = 'https://t.me/fanalytics_pro';

// Hizmet kesintisi bildirimi (2026-11-28): 25–28 Kasım'da maç akışı durdu, yeni maç ve
// tahmin yayınlanmadı. Tek seferlik özür; neden ayrıntısı verilmez.
export const SERVICE_NOTICE_CAMPAIGN_KEY = 'service-notice-2026-11';
