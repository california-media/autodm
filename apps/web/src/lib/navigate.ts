/** Full-page navigation to another origin (OAuth). Wrapped so tests can observe it. */
export function goTo(url: string): void {
  window.location.assign(url)
}
