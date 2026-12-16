// ============================================================================
// 1X2 YENİDEN KALİBRASYONU — saf uydurma (DB yok, ağ yok; birim testli)
// ----------------------------------------------------------------------------
// Keşif ajanının 1X2 bulgularını (beraberlik sapması gol beklentisine göre değişiyor,
// büyük favoriler aşırı güvenli, ev sahibi hafif eksik) tek bir düzeltmeye çevirir:
//   s_H = t·ln p_H + h0,  s_D = t·ln p_D + d0 + d1·x,  s_A = t·ln p_A,  p' = softmax(s)
//   x = clamp(λ_ev + λ_dep − pivot, ±1.5)
// Motor tarafı birebir aynı formül: engine/model.py apply_x12 (params.x12).
// Uydurma: kimliğe (t=1, diğerleri 0) doğru ridge cezalı Newton. Pencere kısa tutulur
// (4 hafta): 2026-12-16 walk-forward ölçümünde sapma zamanla değişti (Ağu–Eki beraberlik
// −2.3 puan, 16 Kas sonrası ~0), sabit uydurma yeni dönemde kötüleşti, haftalık yeniden
// uydurma 13 haftada ΔLL −0.0020 verdi (n=7.557).
// ============================================================================

export interface X12Params { t: number; h0: number; d0: number; d1: number; pivot: number }
export interface X12Row { pH: number; pD: number; pA: number; lh: number | null; la: number | null; hs: number; as: number }
export interface X12Fit extends X12Params {
  n: number;
  llBase: number;  // uydurma penceresinde ham log-loss
  llFit: number;   // aynı pencerede düzeltilmiş log-loss
  se: [number, number, number, number];
  iterations: number;
}

export const X12_IDENTITY: X12Params = { t: 1, h0: 0, d0: 0, d1: 0, pivot: 2.7 };
const BOUNDS = { t: [0.5, 1.2], h0: [-0.5, 0.5], d0: [-0.5, 0.5], d1: [-0.5, 0.5] } as const;

const clampX = (lh: number | null, la: number | null, pivot: number) =>
  lh == null || la == null ? 0 : Math.min(Math.max(lh + la - pivot, -1.5), 1.5);

/** Motorla aynı dönüşüm (test ve rapor için). */
export function applyX12(pH: number, pD: number, pA: number, x: number, p: X12Params): [number, number, number] {
  const lh = Math.log(Math.max(pH, 1e-4)), ld = Math.log(Math.max(pD, 1e-4)), la = Math.log(Math.max(pA, 1e-4));
  const s = [p.t * lh + p.h0, p.t * ld + p.d0 + p.d1 * x, p.t * la];
  const m = Math.max(...s);
  const e = s.map((v) => Math.exp(v - m));
  const z = e[0] + e[1] + e[2];
  return [e[0] / z, e[1] / z, e[2] / z];
}

function solve4(A: number[][], b: number[]): number[] {
  const M = A.map((r, i) => [...r, b[i]]);
  const n = 4;
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) throw new Error('x12: tekil matris');
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / M[i][i]);
}

function inv4diag(A: number[][]): number[] {
  return [0, 1, 2, 3].map((i) => {
    const e = [0, 0, 0, 0]; e[i] = 1;
    return solve4(A, e)[i];
  });
}

/**
 * Ridge cezalı Newton ile (t, h0, d0, d1) uydurur. ridge: log-olabilirlik biriminde,
 * kimliğe çeken ceza (ridge·‖θ−θ₀‖²/2). Az veriyle düzeltme kendiliğinden kimliğe yaklaşır.
 */
export function fitX12(rows: X12Row[], { ridge = 20, pivot = 2.7, maxIter = 25 }: { ridge?: number; pivot?: number; maxIter?: number } = {}): X12Fit {
  const data = rows
    .filter((r) => r.pH > 0 && r.pD > 0 && r.pA > 0 && Number.isFinite(r.hs) && Number.isFinite(r.as))
    .map((r) => ({
      l: [Math.log(Math.max(r.pH, 1e-4)), Math.log(Math.max(r.pD, 1e-4)), Math.log(Math.max(r.pA, 1e-4))],
      x: clampX(r.lh, r.la, pivot),
      y: r.hs > r.as ? 0 : r.hs === r.as ? 1 : 2,
    }));
  const n = data.length;
  const th = [1, 0, 0, 0];
  const th0 = [1, 0, 0, 0];
  const ll = (p: number[]) => {
    let s = 0;
    for (const d of data) {
      const q = applyX12(Math.exp(d.l[0]), Math.exp(d.l[1]), Math.exp(d.l[2]), d.x, { t: p[0], h0: p[1], d0: p[2], d1: p[3], pivot });
      s -= Math.log(Math.max(q[d.y], 1e-12));
    }
    return s;
  };
  const llBase = n ? ll(th0) / n : NaN;
  let I: number[][] = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  let it = 0;
  if (n > 0) {
    for (; it < maxIter; it++) {
      const g = [0, 0, 0, 0];
      I = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
      for (const d of data) {
        const [ph, pd, pa] = applyX12(Math.exp(d.l[0]), Math.exp(d.l[1]), Math.exp(d.l[2]), d.x, { t: th[0], h0: th[1], d0: th[2], d1: th[3], pivot });
        const pr = [ph, pd, pa];
        // sınıf başına öznitelik vektörleri: f_H=(lH,1,0,0) f_D=(lD,0,1,x) f_A=(lA,0,0,0)
        const f = [[d.l[0], 1, 0, 0], [d.l[1], 0, 1, d.x], [d.l[2], 0, 0, 0]];
        const m = [0, 1, 2, 3].map((k) => pr[0] * f[0][k] + pr[1] * f[1][k] + pr[2] * f[2][k]);
        for (let k = 0; k < 4; k++) {
          g[k] += f[d.y][k] - m[k];
          for (let j = k; j < 4; j++) {
            const v = pr[0] * f[0][k] * f[0][j] + pr[1] * f[1][k] * f[1][j] + pr[2] * f[2][k] * f[2][j] - m[k] * m[j];
            I[k][j] += v; if (j !== k) I[j][k] += v;
          }
        }
      }
      for (let k = 0; k < 4; k++) { g[k] -= ridge * (th[k] - th0[k]); I[k][k] += ridge; }
      const step = solve4(I, g);
      th[0] = Math.min(Math.max(th[0] + step[0], BOUNDS.t[0]), BOUNDS.t[1]);
      th[1] = Math.min(Math.max(th[1] + step[1], BOUNDS.h0[0]), BOUNDS.h0[1]);
      th[2] = Math.min(Math.max(th[2] + step[2], BOUNDS.d0[0]), BOUNDS.d0[1]);
      th[3] = Math.min(Math.max(th[3] + step[3], BOUNDS.d1[0]), BOUNDS.d1[1]);
      if (Math.max(...step.map(Math.abs)) < 1e-6) { it++; break; }
    }
  }
  const se = n ? (inv4diag(I).map((v) => Math.sqrt(Math.max(v, 0))) as [number, number, number, number]) : [NaN, NaN, NaN, NaN] as [number, number, number, number];
  const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
  return { t: r4(th[0]), h0: r4(th[1]), d0: r4(th[2]), d1: r4(th[3]), pivot, n, llBase, llFit: n ? ll(th) / n : NaN, se, iterations: it };
}
