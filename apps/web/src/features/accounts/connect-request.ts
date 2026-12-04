/**
 * The body of a "Connect" request. Test link for Instagram Login (option C): `?via=instagram` on the
 * page makes Connect use Instagram Login (and `?via=unified` the Facebook one) for Instagram only.
 * Without it, the server's setting decides.
 */
export function connectRequestBody(provider: string, search = window.location.search): string {
  const via = new URLSearchParams(search).get('via')
  const choice = provider === 'instagram' && (via === 'instagram' || via === 'unified') ? { via } : {}
  return JSON.stringify({ provider, ...choice })
}
