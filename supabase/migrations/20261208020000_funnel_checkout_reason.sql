-- ============================================================================
-- funnel_events: 'checkout_reason' olayı (2026-12-08)
-- ----------------------------------------------------------------------------
-- Checkout kurtarma e-postasındaki tek tıklık "neden yarım kaldı" bağlantıları
-- (/api/checkout-reason) cevabı bu olayla yazar; ref = card | price | method | later.
-- Yalnız CHECK kısıtını genişletir; satır silmez, veri değiştirmez.
-- ============================================================================
alter table public.funnel_events drop constraint if exists funnel_events_event_check;
alter table public.funnel_events add constraint funnel_events_event_check
  check (event in ('pricing_view', 'checkout_started', 'checkout_error', 'checkout_paid', 'checkout_expired', 'play_purchase', 'checkout_reason'));
