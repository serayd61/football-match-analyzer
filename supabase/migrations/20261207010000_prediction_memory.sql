-- ============================================================================
-- TAHMİN HAFIZASI + KEŞİF BULGULARI (2026-12-07)
-- ----------------------------------------------------------------------------
-- prediction_ledger : sonuçlanmış her tahmin tek satır (model sürümü başına) —
--                     girdiler (λ), olasılıklar, sonuç, hata, kapanış piyasası.
--                     Görünüm; veri engine_predictions + prediction_odds'ta kalır.
-- model_findings    : haftalık keşif ajanının bulguları (segment × metrik).
--                     Bulgu modeli DEĞİŞTİRMEZ; gölge sürümle denenir, kapı karar verir.
-- RLS: yalnız service_role (engine_intel ile aynı ilke). Public site okumaz.
-- ============================================================================

create or replace view public.prediction_ledger
with (security_invoker = true) as
select
  ep.id, ep.fixture_id, ep.model_version,
  ep.league_id, ep.league_name, ep.home_id, ep.home_name, ep.away_id, ep.away_name, ep.kickoff,
  ep.p_home, ep.p_draw, ep.p_away, ep.p_over25, ep.p_btts_yes,
  ep.lambda_home, ep.lambda_away,
  (ep.lambda_home + ep.lambda_away)                         as exp_goals,
  ep.home_score, ep.away_score,
  (ep.home_score + ep.away_score)                           as goals,
  (ep.home_score + ep.away_score) - (ep.lambda_home + ep.lambda_away) as goals_resid,
  ep.result, ep.pick, ep.correct,
  ep.ll_1x2, ep.brier_1x2, ep.ll_ou25, ep.brier_ou25, ep.ll_btts, ep.brier_btts,
  greatest(ep.p_home, ep.p_draw, ep.p_away)                 as fav_prob,
  po.p_home_market, po.p_draw_market, po.p_away_market,
  -- greatest() null'ı yok sayar: piyasa yoksa açıkça null (yoksa −ln(1e-6)=13.8 olur)
  case when po.p_home_market is null or po.p_draw_market is null or po.p_away_market is null then null
       else -ln(greatest(1e-6, case
         when ep.home_score > ep.away_score then po.p_home_market
         when ep.home_score = ep.away_score then po.p_draw_market
         else po.p_away_market end)) end                    as ll_market,
  ep.settled_at
from public.engine_predictions ep
left join public.prediction_odds po            -- (fixture_id, phase) tekil
  on po.fixture_id = ep.fixture_id and po.phase = 'closing'
where ep.settled and ep.result is not null and ep.home_score is not null;

revoke all on public.prediction_ledger from anon, authenticated;

create table if not exists public.model_findings (
  id             bigserial primary key,
  run_id         uuid        not null,
  run_at         timestamptz not null default now(),
  model_version  text        not null,
  segment_type   text        not null,   -- all | league | fav_band | xg_band | season_phase | team
  segment_key    text        not null,
  segment_label  text,
  metric         text        not null,   -- home_bias | draw_bias | away_bias | over25_bias | goals_bias | market_gap | team_attack | team_defense
  n              integer     not null,
  observed       numeric,
  expected       numeric,
  effect         numeric,
  se             numeric,
  z              numeric,
  p              numeric,
  q              numeric,
  recent_n       integer,
  recent_effect  numeric,
  replicated     boolean     not null default false,
  strong         boolean     not null default false,
  suggestion     text,
  status         text        not null default 'new', -- new | testing | accepted | rejected
  unique (run_id, segment_type, segment_key, metric)
);
create index if not exists idx_model_findings_latest on public.model_findings (model_version, run_at desc);
create index if not exists idx_model_findings_strong on public.model_findings (strong, run_at desc);
create index if not exists idx_model_findings_segment on public.model_findings (segment_type, segment_key);

alter table public.model_findings enable row level security;
revoke all on public.model_findings from anon, authenticated;
-- (Bilinçli olarak policy YOK: yalnız service_role.)
