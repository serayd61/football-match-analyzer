import { ImageResponse } from 'next/og';
import { getPrediction } from '@/lib/site/predictions';

export const runtime = 'nodejs';
export const revalidate = 3600;

const INK = '#14262b', MUTED = '#5c6c70', ACCENT = '#ac5a0a', VOID = '#808b8e', BG = '#f6f7f5', LINE = '#d6dcd9';

// Open Graph card for a match: league, kickoff, teams and the score once
// played. Members-only site (2026-09-08): no probabilities or pick here —
// crawlers and chat previews fetch this without a session.
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const id = Number(params.id);
  const p = Number.isInteger(id) && id > 0 ? await getPrediction(id) : null;
  if (!p) return new Response('Not found', { status: 404 });

  const kickoff = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Zurich' }).format(new Date(p.kickoff));
  const score = p.homeScore != null && p.awayScore != null ? `${p.homeScore}–${p.awayScore}` : null;

  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: BG, color: INK, padding: 56, fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 24, color: MUTED }}>
          <span>{p.leagueName}</span>
          <span>{kickoff} CET</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 40 }}>
          <div style={{ display: 'flex', flexDirection: 'column', width: 440 }}>
            <span style={{ fontSize: 52, fontWeight: 700, lineHeight: 1.05 }}>{p.homeName}</span>
            <span style={{ fontSize: 30, color: MUTED, marginTop: 8 }}>Home</span>
          </div>
          <div style={{ fontSize: score ? 64 : 36, fontWeight: 700, color: score ? INK : VOID }}>{score ?? 'v'}</div>
          <div style={{ display: 'flex', flexDirection: 'column', width: 440, alignItems: 'flex-end', textAlign: 'right' }}>
            <span style={{ fontSize: 52, fontWeight: 700, lineHeight: 1.05 }}>{p.awayName}</span>
            <span style={{ fontSize: 30, color: MUTED, marginTop: 8 }}>Away</span>
          </div>
        </div>
        <div style={{ display: 'flex', height: 40, marginTop: 48, border: `2px solid ${LINE}`, background: BG }} />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 'auto' }}>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <span style={{ fontSize: 22, color: MUTED }}>Model prediction</span>
            <span style={{ fontSize: 40, fontWeight: 700 }}>Members only · 7 days free</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', fontSize: 30, fontWeight: 700 }}>
            Football<span style={{ color: ACCENT }}>Analytics</span><span style={{ color: MUTED }}>.pro</span>
          </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
