-- ============================================================================
-- dc-1.5-x12: keşif bulgularından 1X2 yeniden kalibrasyonu (gölge adayı)
-- ----------------------------------------------------------------------------
-- dc-1.0 ile birebir aynı parametreler + params.x12 (engine/model.py apply_x12) +
-- params.auto_x12 (src/lib/learning/x12-run.ts: haftalık, son 28 günden yeniden uydurma).
-- 'candidate' olarak girer: motor yalnız 'shadow' sürümlere satır üretir. Hetzner motoru
-- apply_x12'yi içeren koda güncellendikten SONRA gölgeye alınır:
--   update public.engine_model_versions set status='shadow' where version='dc-1.5-x12';
-- (Önce alınırsa eski motor x12'yi tanımaz ve dc-1.0'ın kopyasını bu adla yazar.)
-- Aktif sürüm (dc-1.0) DEĞİŞMEZ; terfi yalnız haftalık kapı + kullanıcı onayıyla.
-- Seed x12: dc-1.0 defteri 2026-11-18 → 12-16 (n=1.978), ridge 20, tek Newton adımı.
-- ============================================================================

-- Keşif ajanı engine_learning_log'a layer='discovery' yazıyordu ama kısıt izin vermiyordu
-- (2026-12-14 çalışmasının özet satırı yazılamadı). Kısıta ekle.
alter table public.engine_learning_log drop constraint if exists engine_learning_log_layer_check;
alter table public.engine_learning_log add constraint engine_learning_log_layer_check
  check (layer in ('calibration', 'params', 'version', 'review', 'coverage', 'discovery'));

insert into public.engine_model_versions (version, status, kind, params, notes)
select 'dc-1.5-x12', 'candidate', 'goals',
       (params - 'x12' - 'auto_x12')
       || jsonb_build_object(
            'kind', 'goals',
            'x12', jsonb_build_object('t', 0.85, 'h0', 0.08, 'd0', -0.02, 'd1', 0.0, 'pivot', 2.7,
                                      'status', 'seed', 'n', 1978, 'fitted_at', '2026-12-16T21:00:00Z'),
            'auto_x12', jsonb_build_object('source', 'dc-1.0', 'window_days', 28, 'ridge', 20,
                                           'min_rows', 600, 'min_gain', 0.0005)),
       'Keşif ajanı (model_findings 2026-12-14) → 1X2 yeniden kalibrasyonu: favori sıcaklığı t, ev kayması h0, '
       || 'gol beklentisine bağlı beraberlik d0+d1·(λ toplam−2.7). λ, Ü/A, KG dc-1.0 ile aynı. Haftalık yeniden uydurulur. '
       || 'Çevrimdışı walk-forward (dc-1.0 defteri, 13 hafta, n=7.557): ΔLL −0.0020; 16 Kas sonrası ≈0. Kapı eşiği −0.003.'
from public.engine_model_versions where version = 'dc-1.0'
on conflict (version) do nothing;
