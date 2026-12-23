/**
 * A same-site path to go to after signing in. Anything else — another site,
 * "//evil.example", "javascript:…" — becomes the home page.
 */
export function safeRedirectPath(target: string | null | undefined, origin: string): string {
  if (!target) return '/';
  try {
    const url = new URL(target, origin);
    if (url.origin !== new URL(origin).origin || !/^https?:$/.test(url.protocol)) return '/';
    const path = `${url.pathname}${url.search}${url.hash}`;
    return path.startsWith('//') ? '/' : path;
  } catch {
    return '/';
  }
}
