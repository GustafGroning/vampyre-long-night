/**
 * Inbjudningslänk till en kampanj (P36): `?invite=<token>`. Token sparas i
 * localStorage så att den överlever inloggning eller ett nytt konto (och en
 * omladdning), och tas bort ur adressfältet så att den inte delas av misstag.
 * Inga mejl: GM kopierar länken och skickar den själv.
 */
const KEY = 'vampyre-invite';

/** Läser `?invite=` ur adressen (en gång vid start) och sparar den. */
export function captureInvite(): void {
  try {
    const url = new URL(window.location.href);
    const token = url.searchParams.get('invite');
    if (!token) return;
    localStorage.setItem(KEY, token.trim());
    url.searchParams.delete('invite');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch {
    // Utan localStorage gäller länken bara tills sidan laddas om.
  }
}

export function pendingInvite(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function clearInvite(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Inget att göra.
  }
}

/** Länken GM skickar till spelarna. */
export function inviteUrl(token: string, base: string = window.location.origin + window.location.pathname): string {
  return `${base}?invite=${encodeURIComponent(token)}`;
}
