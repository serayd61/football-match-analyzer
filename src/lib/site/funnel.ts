// Dönüşüm hunisi olay kaydı (2026-12-08). Tablo: funnel_events
// (supabase/migrations/20261208010000_funnel_events.sql).
// En iyi çaba: hata atmaz, ödeme akışını asla bekletmez/bozmaz. Saf sayım
// tarafı lib/site/funnel-report.ts'te (Supabase yüklemez, test edilir).
import { getSupabaseAdmin } from '@/lib/supabase';
import type { FunnelEventName } from './funnel-report';

export interface FunnelEventInput {
  event: FunnelEventName;
  email?: string | null;
  plan?: string | null;
  country?: string | null;
  channel?: 'web' | 'app' | null;
  ref?: string | null;
}

let warned = false;

export async function logFunnelEvent(ev: FunnelEventInput): Promise<void> {
  try {
    const { error } = await getSupabaseAdmin().from('funnel_events').insert({
      event: ev.event,
      email: ev.email ? ev.email.toLowerCase().trim() : null,
      plan: ev.plan ?? null,
      country: ev.country ?? null,
      channel: ev.channel ?? null,
      ref: ev.ref ?? null,
    });
    if (error && !warned) {
      warned = true;
      console.error('[funnel] insert failed', error.message);
    }
  } catch (e: any) {
    if (!warned) {
      warned = true;
      console.error('[funnel] insert threw', e?.message);
    }
  }
}
