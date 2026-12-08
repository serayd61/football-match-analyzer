// Dönüşüm hunisi özeti (2026-12-08) — saf fonksiyon, ops raporuna eklenir.
// Kohort: penceredeki kayıtlar (profiles.created_at); olaylar: funnel_events.
// Her adım TEKİL kişi sayar (aynı kişinin üç checkout denemesi = 1).
// Kişisel veri dönmez; yalnız sayılar.

export const FUNNEL_EVENTS = ['pricing_view', 'checkout_started', 'checkout_error', 'checkout_paid', 'checkout_expired', 'play_purchase', 'checkout_reason'] as const;

/** Kurtarma e-postasındaki tek tıklık cevaplar (funnel_events.ref). */
export const CHECKOUT_REASONS = ['card', 'price', 'method', 'later'] as const;
export type CheckoutReason = (typeof CHECKOUT_REASONS)[number];
export const isCheckoutReason = (r: unknown): r is CheckoutReason => (CHECKOUT_REASONS as readonly unknown[]).includes(r);
export type FunnelEventName = (typeof FUNNEL_EVENTS)[number];

const DAY = 86_400_000;

export interface FunnelProfile { email: string; createdAt: string; firstMatchViewAt?: string | null; lastSeenAt?: string | null; trialEndsAt?: string | null }
export interface FunnelEventRow { event: string; email?: string | null; createdAt: string; ref?: string | null }

export interface FunnelSummary {
  days: number;
  cohort: { signups: number; viewedMatch: number; returnedNextDay: number };
  trialEnded: { count: number; cameBack: number };
  events: { pricingView: number; checkoutStarted: number; checkoutError: number; checkoutPaid: number; checkoutExpired: number; playPurchase: number };
  /** "neden yarım kaldı" cevapları, kişi başı son cevap */
  reasons: Record<CheckoutReason, number>;
  /** checkout başlatan kişilerden ödeyen oranı (0–1); başlatan yoksa null. */
  checkoutPayRate: number | null;
}

const ms = (iso?: string | null): number | null => {
  if (!iso) return null;
  const s = /[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`;
  const v = Date.parse(s);
  return Number.isFinite(v) ? v : null;
};

export function buildFunnel(profiles: FunnelProfile[], events: FunnelEventRow[], opts: { now?: number; days?: number } = {}): FunnelSummary {
  const now = opts.now ?? Date.now();
  const days = opts.days ?? 7;
  const from = now - days * DAY;

  let signups = 0, viewedMatch = 0, returnedNextDay = 0, ended = 0, cameBack = 0;
  for (const p of profiles) {
    const c = ms(p.createdAt);
    const seen = ms(p.lastSeenAt);
    if (c != null && c >= from && c < now) {
      signups++;
      if (ms(p.firstMatchViewAt) != null) viewedMatch++;
      if (seen != null && seen - c >= DAY) returnedNextDay++;
    }
    const end = ms(p.trialEndsAt);
    if (end != null && end >= from && end < now) {
      ended++;
      if (seen != null && seen > end) cameBack++;
    }
  }

  const people = new Map<string, Set<string>>();
  const lastReason = new Map<string, { t: number; r: CheckoutReason }>();
  const reasonSet = new Map<string, Set<CheckoutReason>>();
  for (const e of events) {
    const t = ms(e.createdAt);
    if (t == null || t < from || t >= now) continue;
    const who = (e.email || '').toLowerCase().trim() || `anon:${t}`;
    if (!people.has(e.event)) people.set(e.event, new Set());
    people.get(e.event)!.add(who);
    if (e.event === 'checkout_reason' && isCheckoutReason(e.ref)) {
      const prev = lastReason.get(who);
      if (!prev || prev.t <= t) lastReason.set(who, { t, r: e.ref });
      if (!reasonSet.has(who)) reasonSet.set(who, new Set());
      reasonSet.get(who)!.add(e.ref);
    }
  }
  const reasons: Record<CheckoutReason, number> = { card: 0, price: 0, method: 0, later: 0 };
  // E-posta güvenlik tarayıcıları bağlantıların hepsini açar: 3+ farklı cevap = tarayıcı, sayılmaz.
  for (const [who, { r }] of lastReason) if ((reasonSet.get(who)?.size ?? 0) < 3) reasons[r]++;
  const n = (k: FunnelEventName) => people.get(k)?.size ?? 0;
  const started = n('checkout_started');
  const paid = n('checkout_paid');

  return {
    days,
    cohort: { signups, viewedMatch, returnedNextDay },
    trialEnded: { count: ended, cameBack },
    events: {
      pricingView: n('pricing_view'), checkoutStarted: started, checkoutError: n('checkout_error'),
      checkoutPaid: paid, checkoutExpired: n('checkout_expired'), playPurchase: n('play_purchase'),
    },
    reasons,
    checkoutPayRate: started > 0 ? Math.min(1, paid / started) : null,
  };
}

const pct = (a: number, b: number) => (b > 0 ? `%${Math.round((a / b) * 100)}` : '–');

/** Ops raporuna eklenen satırlar (Türkçe, düz metin). */
export function funnelText(f: FunnelSummary): string[] {
  const e = f.events;
  return [
    `SON ${f.days} GÜN HUNİSİ`,
    `  Kayıt ${f.cohort.signups} → maç açtı ${f.cohort.viewedMatch} (${pct(f.cohort.viewedMatch, f.cohort.signups)}) → ertesi gün döndü ${f.cohort.returnedNextDay} (${pct(f.cohort.returnedNextDay, f.cohort.signups)})`,
    `  Denemesi biten ${f.trialEnded.count} → sonra geri geldi ${f.trialEnded.cameBack} (${pct(f.trialEnded.cameBack, f.trialEnded.count)})`,
    `  Fiyat sayfası ${e.pricingView} → checkout başladı ${e.checkoutStarted} → ödedi ${e.checkoutPaid} (${pct(e.checkoutPaid, e.checkoutStarted)}) · süresi doldu ${e.checkoutExpired} · hata ${e.checkoutError} · Play satın alma ${e.playPurchase}`,
    `  Neden yarım kaldı: kart reddedildi ${f.reasons.card} · fiyat ${f.reasons.price} · ödeme yöntemi yok ${f.reasons.method} · sonra ${f.reasons.later}`,
  ];
}

export function funnelHtml(f: FunnelSummary): string {
  const td = 'padding:6px 8px;font-size:13px;border-bottom:1px solid #f1f5f9';
  const row = (label: string, value: string) => `<tr><td style="${td};color:#475569">${label}</td><td style="${td};font-weight:600">${value}</td></tr>`;
  const e = f.events;
  return `<h3 style="margin:18px 0 4px;font-size:15px">Son ${f.days} gün hunisi</h3>
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:6px 0 20px">
      ${row('Kayıt → maç açtı', `${f.cohort.signups} → ${f.cohort.viewedMatch} (${pct(f.cohort.viewedMatch, f.cohort.signups)})`)}
      ${row('Ertesi gün geri döndü', `${f.cohort.returnedNextDay} (${pct(f.cohort.returnedNextDay, f.cohort.signups)})`)}
      ${row('Denemesi bitti → geri geldi', `${f.trialEnded.count} → ${f.trialEnded.cameBack} (${pct(f.trialEnded.cameBack, f.trialEnded.count)})`)}
      ${row('Fiyat sayfası (kişi)', String(e.pricingView))}
      ${row('Checkout başladı → ödedi', `${e.checkoutStarted} → ${e.checkoutPaid} (${pct(e.checkoutPaid, e.checkoutStarted)})`)}
      ${row('Checkout süresi doldu / hata', `${e.checkoutExpired} / ${e.checkoutError}`)}
      ${row('Play satın alma', String(e.playPurchase))}
      ${row('Neden yarım kaldı (kart / fiyat / yöntem / sonra)', `${f.reasons.card} / ${f.reasons.price} / ${f.reasons.method} / ${f.reasons.later}`)}
    </table>`;
}
