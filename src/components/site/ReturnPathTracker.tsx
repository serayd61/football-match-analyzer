'use client';
// Giriş sonrası dönüş (lib/site/return-path.ts): /login'e giden bir bağlantıya tıklanınca
// bulunulan sayfanın yolu sessionStorage'a yazılır. Ana sayfadan tıklanırsa eski kayıt silinir
// (panel varsayılanı geçerli olsun). Çerez yok, sunucuya giden veri yok.
import { useEffect } from 'react';
import { RETURN_KEY, encodeReturn, isLoginHref, isReturnablePath } from '@/lib/site/return-path';

export default function ReturnPathTracker() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      try {
        const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
        if (!a || a.origin !== window.location.origin || !isLoginHref(a.pathname)) return;
        if (new URLSearchParams(a.search).has('callbackUrl')) return; // açık hedef zaten var
        const here = window.location.pathname + window.location.search;
        if (isLoginHref(window.location.pathname)) return; // giriş sayfasının kendi bağlantıları kaydı bozmasın
        if (isReturnablePath(here)) window.sessionStorage.setItem(RETURN_KEY, encodeReturn(here, Date.now()));
        else window.sessionStorage.removeItem(RETURN_KEY);
      } catch { /* depolama kapalıysa varsayılan (panel) geçerli */ }
    };
    document.addEventListener('click', onClick, { capture: true, passive: true });
    return () => document.removeEventListener('click', onClick, { capture: true } as EventListenerOptions);
  }, []);
  return null;
}
