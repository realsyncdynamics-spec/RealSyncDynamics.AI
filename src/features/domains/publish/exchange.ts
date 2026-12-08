/** Antwort einer Kundenwebsite. Kein Plattform-Cookie, keine Cache-Vermischung. */

export function customerHeaders(hostname: string, token: string): Record<string, string> {
  return {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'private, no-store',
    vary: 'host',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-site-host': hostname,
    'x-site-version': token,
  };
}

export function hasSetCookie(headers: Record<string, string>): boolean {
  return Object.keys(headers).some((key) => key.toLowerCase() === 'set-cookie');
}

export function objectKey(tenantId: string, projectId: string, versionId: string): string | null {
  const part = /^[a-z0-9][a-z0-9_-]{0,63}$/;
  if (![tenantId, projectId, versionId].every((value) => part.test(value))) return null;
  return `${tenantId}/${projectId}/${versionId}.html`;
}
