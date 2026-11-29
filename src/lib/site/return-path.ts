// Giriş sonrası geldiği sayfaya dönüş (2026-11-29). Herkese açık sayfalardaki "Giriş yap" /
// "Ücretsiz dene" bağlantıları /login'e parametresiz gider (auth-links.ts): /login noindex ve
// bir zamanlar 4.718 iç bağlantı alıyordu, her sayfa için ayrı ?callbackUrl= URL'i üretmek
// istemiyoruz. Bunun yerine tıklama anında sayfanın yolu sessionStorage'a yazılır
// (ReturnPathTracker) ve LoginForm, URL'de açık bir callbackUrl YOKSA oraya döner.
// Saf yardımcılar burada: birim testli, tarayıcıya dokunmaz.

export const RETURN_KEY = 'fa:return-path';
export const RETURN_MAX_AGE_MS = 30 * 60 * 1000;

const LOCALE_PREFIX = /^\/(en|de|it|tr)(?=\/|$)/;
const stripLocale = (path: string) => path.replace(LOCALE_PREFIX, '') || '/';
const pathOnly = (href: string) => href.split(/[?#]/)[0];

/** Bağlantı giriş/kayıt sayfasına mı gidiyor? ("/login", "/tr/login?mode=register") */
export function isLoginHref(href: string | null | undefined): boolean {
  if (!href || !href.startsWith('/') || href.startsWith('//')) return false;
  return stripLocale(pathOnly(href)) === '/login';
}

/** Dönülmeye değer, aynı kaynaktan bir yol mu? Ana sayfa ve /login dönüş hedefi değildir (panel varsayılanı kalır). */
export function isReturnablePath(path: string | null | undefined): path is string {
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.includes('\\') || path.length > 512) return false;
  const bare = stripLocale(pathOnly(path));
  return bare !== '/' && bare !== '/login';
}

export function encodeReturn(path: string, now: number): string {
  return JSON.stringify({ p: path, t: now });
}

/** Saklanan değerden dönüş yolunu okur; bozuk, güvensiz ya da 30 dakikadan eski kayıt → null. */
export function decodeReturn(raw: string | null | undefined, now: number): string | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { p?: unknown; t?: unknown };
    if (typeof v.p !== 'string' || typeof v.t !== 'number') return null;
    if (now - v.t > RETURN_MAX_AGE_MS || now < v.t) return null;
    return isReturnablePath(v.p) ? v.p : null;
  } catch { return null; }
}
