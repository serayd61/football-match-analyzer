import Stripe from 'stripe';

export const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: '2023-10-16',
});

// Prices mirror src/lib/site/plans.ts (public copy for pages). Change both.
export const PLANS = {
  PRO: {
    name: 'Pro Plan',
    price: 9.90,
    currency: 'USD',
    interval: 'month' as const,
    features: [
      'Tüm liglere erişim',
      '3 AI analizi (Claude, OpenAI, Gemini)',
      'Canlı bahis oranları',
      'Günlük maç tahminleri',
      'Kupon oluşturma',
    ],
    // Stripe trial YOK (2026-10-13): 7 günlük ücretsiz dönem kayıtta kartsız
    // veriliyor (profiles.trial_ends_at). Checkout'ta ikinci bir 7 gün daha
    // vermek toplam 14 gün bedava ediyordu; artık kart girilince hemen çekilir.
    trialDays: 0,
    stripePriceId: process.env.STRIPE_PRICE_ID!,
    // Yıl sonu kampanyası PRO50 yalnız aylıkta geçerli (plans.ts PROMO).
    allowPromotionCodes: true,
  },
  // Yıllık $49 (2026-11-04). Env yoksa route 503 döner ve pricing sayfası
  // yıllık sütunu hiç göstermez (plans.ts yearlyEnabled) — sessiz aylık
  // fallback YOK: yanlış tutar çekilmesin.
  PRO_YEARLY: {
    name: 'Pro Plan (yearly)',
    price: 49,
    currency: 'USD',
    interval: 'year' as const,
    features: [] as string[],
    trialDays: 0,
    stripePriceId: process.env.STRIPE_PRICE_ID_YEARLY || '',
    // Kupon alanı kapalı: PRO50 (%50, 3 ay) yıllık faturaya uygulanırsa
    // $49 → $24.50 olurdu.
    allowPromotionCodes: false,
  },
  // Bölgesel fiyatlar (Afrika, 2026-11-16; lib/site/regional.ts): yıllık $19,
  // aylık $2,99. İstemci bu planları isteyemez: create-checkout route IP
  // ülkesinden türetir. Env yoksa route standart plana döner.
  PRO_PPP: {
    name: 'Pro Plan (monthly, regional)',
    price: 2.99,
    currency: 'USD',
    interval: 'month' as const,
    features: [] as string[],
    trialDays: 0,
    stripePriceId: process.env.STRIPE_PRICE_ID_MONTHLY_PPP || '',
    // Kupon kapalı: PRO50 $2,99'u $1,50'ye düşürürdü.
    allowPromotionCodes: false,
  },
  // Haftalık (2026-12-08): standart $2,99, Afrika $0,99. Kupon kapalı.
  // Env yoksa route 503 döner; sayfa göstermez (regional.ts weeklyFor).
  PRO_WEEKLY: {
    name: 'Pro Plan (weekly)',
    price: 2.99,
    currency: 'USD',
    interval: 'week' as const,
    features: [] as string[],
    trialDays: 0,
    stripePriceId: process.env.STRIPE_PRICE_ID_WEEKLY || '',
    allowPromotionCodes: false,
  },
  PRO_WEEKLY_PPP: {
    name: 'Pro Plan (weekly, regional)',
    price: 0.99,
    currency: 'USD',
    interval: 'week' as const,
    features: [] as string[],
    trialDays: 0,
    stripePriceId: process.env.STRIPE_PRICE_ID_WEEKLY_PPP || '',
    allowPromotionCodes: false,
  },
  PRO_YEARLY_PPP: {
    name: 'Pro Plan (yearly, regional)',
    price: 19,
    currency: 'USD',
    interval: 'year' as const,
    features: [] as string[],
    trialDays: 0,
    stripePriceId: process.env.STRIPE_PRICE_ID_YEARLY_PPP || '',
    // Kupon kapalı: PRO50 $19'u $9,50'ye düşürürdü.
    allowPromotionCodes: false,
  },
};
export type PlanId = keyof typeof PLANS;

export async function createCheckoutSession({
  userId,
  userEmail,
  priceId,
  successUrl,
  cancelUrl,
  trialDays,
  allowPromotionCodes = true,
  metadata = {},
  couponId,
}: {
  userId: string;
  userEmail: string;
  priceId: string;
  successUrl: string;
  cancelUrl: string;
  /** Session metadata'sına eklenir (plan adı, IP ülkesi): süresi dolan
   *  checkout'ların nereden geldiği Dashboard'dan okunabilsin (2026-11-16). */
  metadata?: Record<string, string>;
  // Stripe tarafı trial günü; varsayılan 0 (hiçbir planda trial yok).
  trialDays?: number;
  allowPromotionCodes?: boolean;
  /** Otomatik uygulanan kupon (kurucu teklifi, lib/site/founder-offer.ts). Stripe kuralı:
   *  discounts ile allow_promotion_codes aynı oturumda olamaz → kupon varken kod alanı kapanır. */
  couponId?: string;
}) {
  // Müşteri önceden YARATILMAZ (2026-10-13): Checkout'u açıp kart girmeden
  // çıkan herkes Stripe'ta boş "müşteri" olarak birikiyordu ve abonelik
  // sanılıyordu. Daha önce abone olmuş (müşterisi olan) kullanıcı için mevcut
  // kayıt yeniden kullanılır ki fatura geçmişi/portal tek müşteride kalsın;
  // yeni kullanıcıda yalnız customer_email verilir, müşteriyi ödeme
  // tamamlanınca Stripe oluşturur. Stripe kuralı: customer ile customer_email
  // aynı oturumda olamaz.
  const customers = await stripe.customers.list({
    email: userEmail,
    limit: 1,
  });
  const existingCustomerId = customers.data[0]?.id;

 const sessionConfig: Stripe.Checkout.SessionCreateParams = {
  ...(existingCustomerId ? { customer: existingCustomerId } : { customer_email: userEmail }),
  // Ödeme yöntemi listesi Dashboard'dan gelir (2026-11-04): 'card' sabitken
  // PayPal/Google Pay gibi Dashboard'da açılan yöntemler Checkout'ta hiç
  // görünmüyordu. 13 Eki–4 Kas arası 11 checkout'un hepsi ödenmeden kapandı;
  // kitle (Afrika/Orta Doğu/LatAm) kartla ödeyemiyor. Stripe, abonelik
  // moduyla uyumsuz yöntemleri kendisi eler.
  line_items: [{ price: priceId, quantity: 1 }],
  mode: 'subscription',
  success_url: successUrl,
  cancel_url: cancelUrl,
  metadata: { userId, ...metadata },
  billing_address_collection: 'required',
  ...(couponId ? { discounts: [{ coupon: couponId }] } : { allow_promotion_codes: allowPromotionCodes }),
  // 3DS: 'any' (her kartta zorla) gerçek müşterileri de düşürüyordu —
  // 2026 Tem: tek gerçek abonelik past_due'da öldü, 8 denemeden 6'sı
  // başarısız. Çalıntı-kart savunması Radar kurallarında kalıyor; 3DS'i
  // Stripe'ın risk bazlı kararına bırak ('automatic').
  payment_method_options: {
    card: {
      request_three_d_secure: 'automatic',
    },
  },
};

  // trialDays > 0 verilmedikçe trial eklenmez: ödeme Checkout'ta hemen alınır.
  const effectiveTrialDays = trialDays ?? 0;
  if (effectiveTrialDays > 0) {
    sessionConfig.subscription_data = {
      trial_period_days: effectiveTrialDays,
      metadata: { userId },
    };
  } else {
    sessionConfig.subscription_data = {
      metadata: { userId },
    };
  }

  const session = await stripe.checkout.sessions.create(sessionConfig);
  return session;
}

/** Kurucu kuponu yoksa oluşturur (idempotent: sabit id). %50, 3 ay, yalnız aylık planlarda kullanılır. */
export async function ensureFounderCoupon(id: string, percentOff: number, months: number): Promise<string> {
  try {
    await stripe.coupons.retrieve(id);
  } catch (e: any) {
    if (e?.statusCode !== 404 && e?.code !== 'resource_missing') throw e;
    try {
      await stripe.coupons.create({ id, percent_off: percentOff, duration: 'repeating', duration_in_months: months, name: `Founder ${percentOff}% × ${months} months` });
    } catch (e2: any) {
      // Eşzamanlı iki checkout aynı anda oluşturmaya çalıştıysa ikincisi "zaten var" alır.
      if (e2?.code !== 'resource_already_exists') throw e2;
    }
  }
  return id;
}

export async function cancelSubscription(subscriptionId: string) {
  return stripe.subscriptions.update(subscriptionId, {
    cancel_at_period_end: true,
  });
}
