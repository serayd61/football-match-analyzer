import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations, unstable_setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { routing, type Locale } from '@/i18n/routing';
import { alternatesFor } from '@/lib/site/seo';
import { SITE_URL } from '@/lib/seo';
import JsonLd from '@/components/site/JsonLd';
import { breadcrumbJsonLd, faqPageJsonLd, sportsEventsJsonLd, webPageJsonLd } from '@/lib/site/jsonld';
import { SITE_LEAGUES, leagueBySlug } from '@/lib/site/leagues';
import { leagueCountryName } from '@/lib/site/countries';
import { getPerformance } from '@/lib/site/performance';
import { listResults, listUpcomingForLeague } from '@/lib/site/results';
import { getStandings } from '@/lib/site/standings';
import { listPublicResultsForLeague } from '@/lib/site/match-public-data';
import { listTeams } from '@/lib/site/team-data';
import PublicMatchList from '@/components/site/PublicMatchList';
import StandingsTable from '@/components/site/StandingsTable';
import { Page, PageTitle, SectionTitle } from '@/components/site/ui';
import PredictionTable from '@/components/site/PredictionTable';
import FixtureList from '@/components/site/FixtureList';
import ResultsTable from '@/components/site/ResultsTable';
import { getSiteAccess, canSeeMatches } from '@/lib/site/access';
import { Paywall, LockedBlock, TrialNotice } from '@/components/site/Paywall';

// Freemium SEO (2026-09-24): league pages are public again so Google can
// index standings, fixtures and the settled record per league. Predictions
// stay members-only: an anonymous or expired visitor sees the upcoming
// fixtures WITHOUT pick/probabilities and a locked block in place of the
// settled picks. Session read → dynamic; shared data stays cached in the lib layer.
export const dynamic = 'force-dynamic';

export function generateStaticParams() {
  return routing.locales.flatMap((locale) => SITE_LEAGUES.map((l) => ({ locale, slug: l.slug })));
}

export async function generateMetadata({ params }: { params: { locale: string; slug: string } }): Promise<Metadata> {
  const league = leagueBySlug(params.slug);
  if (!league) notFound();
  const t = await getTranslations({ locale: params.locale, namespace: 'league' });
  return {
    // SEO denetimi 2026-11-08: no " · Football Analytics" suffix — the table term
    // must survive Google's ~60-char cut, and the brand suffix pushed it past it.
    title: { absolute: t('metaTitle', { league: league.name }) },
    description: t('metaDescription', { league: league.name, country: leagueCountryName(league, params.locale) }),
    alternates: alternatesFor(params.locale as Locale, `/leagues/${league.slug}`),
  };
}

export default async function LeaguePage({ params }: { params: { locale: string; slug: string } }) {
  unstable_setRequestLocale(params.locale);
  const league = leagueBySlug(params.slug);
  if (!league) notFound();
  const access = await getSiteAccess();
  const unlocked = canSeeMatches(access);
  const t = await getTranslations('league');
  const tp = await getTranslations('performance');
  const f = await getFormatter();

  const [perf, upcoming, recent, table, publicRecent, teams] = await Promise.all([
    getPerformance(league.slug),
    listUpcomingForLeague(league.slug, 30),
    listResults({ league, from: null, to: null, page: 1, pageSize: 20 }),
    getStandings(league.slug),
    // SEO Faz 1a: the last scores are public (no pick); the members' table keeps the picks.
    unlocked ? Promise.resolve([]) : listPublicResultsForLeague(league.slug, 60, 10).catch(() => []),
    // SEO denetimi 2026-11-08: team index so the standings can link each club.
    listTeams().catch(() => []),
  ]);
  const slugOf = new Map(teams.map((x) => [x.id, x.slug]));
  // SEO Faz 1a: an auto-written "this week" line from live data — leader + next fixture — so every
  // league page carries text that changes with the season, not only a static intro.
  const leader = table[0];
  const nextFixture = upcoming.find((r) => Date.parse(r.kickoff) > Date.now()) ?? null;
  const siblings = SITE_LEAGUES.filter((l) => l.slug !== league.slug);
  const ts = await getTranslations('standings');
  const tn = await getTranslations('nav');
  const o = perf.overall;
  const pct = (x: number | null) => (x == null ? '–' : f.number(x, 'percent1'));
  // Son gerçek veri yazımı (satır updated_at'i) — "şimdi" değil (SEO 2026-10-10).
  const lastWrite = [...upcoming, ...recent.rows].reduce<string | null>((m, r) => (r.updatedAt && (!m || r.updatedAt > m) ? r.updatedAt : m), null);

  // SEO denetimi 2026-11-08: the league hub was the only page type whose single
  // JSON-LD block was BreadcrumbList — no WebPage (dateModified) and no FAQPage,
  // while team / xg-table / performance all carry three or four types. The answers
  // reuse the sentences already rendered above, so nothing is written for crawlers
  // that a reader cannot see.
  const url = `${SITE_URL}/${params.locale}/leagues/${league.slug}`;
  const leaderLine = leader && table.length > 2
    ? (leader.pts - table[1].pts > 0
        ? t('thisWeekLeader', { league: league.name, leader: leader.name, pts: leader.pts, played: leader.played, second: table[1].name, gap: leader.pts - table[1].pts })
        : t('thisWeekLeaderLevel', { league: league.name, leader: leader.name, pts: leader.pts, played: leader.played, second: table[1].name }))
    : null;
  const nextLine = nextFixture
    ? t('thisWeekNext', { home: nextFixture.homeName, away: nextFixture.awayName, date: f.dateTime(new Date(nextFixture.kickoff), { weekday: 'long', day: 'numeric', month: 'long' }) })
    : null;
  const faqs: Array<{ q: string; a: string }> = [];
  if (leaderLine) faqs.push({ q: t('faqLeaderQ', { league: league.name }), a: leaderLine });
  if (nextLine) faqs.push({ q: t('faqNextQ', { league: league.name }), a: nextLine });
  faqs.push({
    q: t('faqAccQ', { league: league.name }),
    a: o.n >= 20 && o.acc != null
      ? t('faqAccA', { league: league.name, won: o.won, n: o.n, acc: pct(o.acc), brier: o.brier == null ? '–' : o.brier.toFixed(3) })
      : t('faqAccANone', { league: league.name }),
  });

  return (
    <Page>
      <JsonLd data={breadcrumbJsonLd(params.locale as Locale, [{ name: tn('home'), path: '/' }, { name: tn('leagues'), path: '/leagues' }, { name: league.name, path: `/leagues/${league.slug}` }])} />
      {/* SEO denetimi 2026-10-10: one SportsEvent per listed fixture with a known home venue (Google Event rich result). */}
      {upcoming.length > 0 && <JsonLd data={sportsEventsJsonLd(params.locale as Locale, league, upcoming, (r) => t('eventDescription', { league: league.name, home: r.homeName, away: r.awayName }))} />}
      <JsonLd data={webPageJsonLd(params.locale as Locale, { url, name: t('metaTitle', { league: league.name }), dateModified: lastWrite })} />
      <JsonLd data={faqPageJsonLd(faqs)} />
      <PageTitle
        eyebrow={leagueCountryName(league, params.locale)}
        title={league.name}
        lead={t('lead', { league: league.name })}
        aside={<Link href="/leagues" className="text-xs underline underline-offset-4">{t('allLeagues')}</Link>}
      />

      {/* SEO denetimi 2026-10-10: unique, factual intro per league + how the record is read. */}
      <div className="max-w-3xl space-y-3 pb-6 text-[15px] leading-relaxed">
        <p>{t(`intro.${league.slug}`)}</p>
        {leaderLine && <p>{leaderLine}{nextLine && <> {nextLine}</>}</p>}
        <p className="text-s-muted">{t('howToRead', { league: league.name })} <Link href="/methodology" className="underline underline-offset-4">{t('methodLink')}</Link> <Link href={`/performance/${league.slug}`} className="underline underline-offset-4">{t('recordPage', { league: league.name })}</Link></p>
        {lastWrite && <p className="text-xs text-s-muted">{t('updated', { time: f.dateTime(new Date(lastWrite), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }) })}</p>}
        {/* SEO Faz 1c: the league's data pages */}
        <nav className="flex flex-wrap gap-2 pt-1 text-sm" aria-label={t('dataPages')}>
          <Link href={`/leagues/${league.slug}/xg-table`} className="chip chip-sm">{t('xgTable')}</Link>
          <Link href={`/leagues/${league.slug}/goals`} className="chip chip-sm">{t('goalsStats')}</Link>
          <Link href={`/leagues/${league.slug}/results`} className="chip chip-sm">{t('resultsArchive')}</Link>
          <Link href={`/performance/${league.slug}`} className="chip chip-sm">{t('recordPage', { league: league.name })}</Link>
        </nav>
      </div>

      <TrialNotice access={access} />
      {access.state === 'expired' && <Paywall />}

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-s-line py-5 sm:grid-cols-4">
        <Stat label={tp('settled')} value={f.number(o.n)} />
        <Stat label={tp('hitRate')} value={pct(o.acc)} note={o.n ? tp('hitRateNote', { won: o.won, n: o.n }) : undefined} />
        <Stat label={tp('brier')} value={o.brier == null ? '–' : o.brier.toFixed(3)} note={tp('brierNote')} />
        <Stat label={tp('roi')} value={perf.roi ? `${perf.roi.roi >= 0 ? '+' : ''}${pct(perf.roi.roi)}` : '–'} note={perf.roi ? tp('roiNote', { bets: perf.roi.bets }) : tp('roiNone')} tone={perf.roi ? (perf.roi.roi >= 0 ? 'win' : 'loss') : undefined} />
      </dl>
      {perf.months.length > 1 && (
        <p className="mt-2 text-xs text-s-muted">
          {t('monthly')}{' '}
          {perf.months.map((m) => `${f.dateTime(new Date(`${m.month}-15T12:00:00Z`), 'month')} ${pct(m.acc)} (${m.n})`).join(' · ')}
        </p>
      )}

      <section className="mt-10">
        <SectionTitle title={t('upcoming')} sub={unlocked ? undefined : t('matchesHint')} meta={unlocked ? <Link href={`/predictions?league=${league.slug}`} className="underline underline-offset-4">{t('upcomingAll')}</Link> : <Link href="/matches" className="underline underline-offset-4">{t('matchesHub')}</Link>} />
        {!upcoming.length ? (
          <p className="mt-3 text-sm text-s-muted">{t('upcomingEmpty')}</p>
        ) : unlocked ? (
          <div className="mt-2"><PredictionTable rows={upcoming} /></div>
        ) : (
          <>
            <div className="mt-2"><FixtureList rows={upcoming} /></div>
            <LockedBlock count={0} lead={t('lockedUpcoming', { league: league.name })} />
          </>
        )}
      </section>

      {table.length > 0 && (
        <section id="standings" className="mt-12">
          <SectionTitle title={ts('title')} meta={ts('meta')} />
          <div className="mt-2"><StandingsTable rows={table} slugOf={slugOf} /></div>
        </section>
      )}

      <section className="mt-12">
        <SectionTitle title={t('recent')} sub={unlocked ? undefined : t('recentPublicSub')} meta={unlocked ? <Link href={`/performance?league=${league.slug}#results`} className="underline underline-offset-4">{t('recentAll')}</Link> : <Link href={`/leagues/${league.slug}/results`} className="underline underline-offset-4">{t('resultsArchive')}</Link>} />
        {unlocked ? (
          !recent.rows.length ? <p className="mt-3 text-sm text-s-muted">{t('recentEmpty')}</p> : <div className="mt-2"><ResultsTable rows={recent.rows} /></div>
        ) : (
          <>
            {publicRecent.length ? <div className="mt-2"><PublicMatchList rows={publicRecent} groupBy="none" showLeague={false} /></div> : <p className="mt-3 text-sm text-s-muted">{t('recentEmpty')}</p>}
            <LockedBlock count={0} lead={t('lockedRecent', { league: league.name, n: recent.total })} />
          </>
        )}
      </section>

      <section className="mt-12 max-w-3xl" aria-labelledby="faq-h">
        <h2 id="faq-h" className="text-[20px]">{t('faqH')}</h2>
        <dl className="mt-3 space-y-3 text-[15px] leading-relaxed">
          {faqs.map((q, i) => <div key={i}><dt className="font-semibold">{q.q}</dt><dd className="text-s-muted">{q.a}</dd></div>)}
        </dl>
      </section>

      {/* SEO Faz 1a: sibling leagues — the only cross-league links used to be the index page. */}
      <section className="mt-12">
        <SectionTitle title={t('otherLeagues')} />
        <ul className="mt-3 flex flex-wrap gap-2 text-sm">
          {siblings.map((l) => <li key={l.slug}><Link href={`/leagues/${l.slug}`} className="chip chip-sm !font-medium">{l.name}</Link></li>)}
        </ul>
      </section>

      <p className="mt-12 border-t border-s-line pt-4 text-xs text-s-muted">{t('note', { league: league.name })}</p>
    </Page>
  );
}

function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'win' | 'loss' }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wider text-s-muted">{label}</dt>
      <dd className={`num mt-0.5 font-head text-3xl leading-none ${tone === 'win' ? 'text-s-win' : tone === 'loss' ? 'text-s-loss' : ''}`}>{value}</dd>
      {note && <dd className="mt-1 text-xs text-s-muted">{note}</dd>}
    </div>
  );
}
