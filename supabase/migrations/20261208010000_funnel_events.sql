-- ============================================================================
-- Dönüşüm hunisi olayları — funnel_events (2026-12-08)
-- ----------------------------------------------------------------------------
-- Neden: 13 Eki–16 Kas arası 30 checkout'tan 29'u ödenmeden kapandı; ama bu
-- sayı yalnız Stripe panelinde vardı. "Kaç kişi fiyat sayfasını gördü, kaçı
-- ödemeye başladı, kaçı bitirdi" sorusu veritabanından cevaplanamıyordu.
--
-- event   : pricing_view | checkout_started | checkout_error | checkout_paid |
--           checkout_expired | play_purchase
-- email   : küçük harf; anonim olay yok (fiyat sayfası yalnız oturumluda yazar)
-- plan    : PRO | PRO_YEARLY | PRO_PPP | PRO_YEARLY_PPP | Play ürün id
-- country : x-vercel-ip-country (checkout anında)
-- channel : web | app
-- ref     : Stripe checkout session id vb. (tekilleştirme / iz için)
--
-- Yazan kod (lib/site/funnel.ts) en iyi çaba ile yazar; tablo yoksa ya da yazım
-- düşerse ödeme akışı etkilenmez. Yalnız service role okur/yazar (politika yok).
-- ============================================================================
create table if not exists public.funnel_events (
  id         bigserial primary key,
  event      text not null check (event in ('pricing_view', 'checkout_started', 'checkout_error', 'checkout_paid', 'checkout_expired', 'play_purchase')),
  email      text,
  plan       text,
  country    text,
  channel    text check (channel in ('web', 'app')),
  ref        text,
  created_at timestamptz not null default now()
);

alter table public.funnel_events enable row level security;

create index if not exists funnel_events_event_time_idx on public.funnel_events (event, created_at desc);
create index if not exists funnel_events_email_idx on public.funnel_events (email);

comment on table public.funnel_events is 'Dönüşüm hunisi olayları (fiyat sayfası → checkout → ödeme); lib/site/funnel.ts yazar, ops raporu okur';
