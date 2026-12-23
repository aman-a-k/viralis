import { createHmac } from 'node:crypto';
import path from 'node:path';
import { safeEqual } from './crypto';

/**
 * Development only: customer media on this computer's disk instead of Vercel
 * Blob, so uploads and exports work locally with no cloud account. Never
 * active in a production build, or once a Blob token is set.
 */
export function localMediaEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' && !process.env.BLOB_READ_WRITE_TOKEN;
}

const ROOT = path.resolve(/* turbopackIgnore: true */ process.cwd(), '.data', 'media');

/** Where a stored path lives on disk; null for anything outside the media folder. */
export function localMediaFile(stored: string): string | null {
  const file = path.resolve(ROOT, stored);
  return stored.startsWith('ws/') && file.startsWith(ROOT + path.sep) ? file : null;
}

const sign = (op: string, stored: string, exp: number) =>
  createHmac('sha256', process.env.NEXTAUTH_SECRET || 'viralis-dev-only').update(`${op}\n${stored}\n${exp}`).digest('base64url');

export function localMediaUrl(op: 'get' | 'put', stored: string, ttlSeconds: number): string {
  const exp = Date.now() + ttlSeconds * 1000;
  const base = (process.env.APP_URL || process.env.NEXTAUTH_URL || 'http://localhost:3000').replace(/\/$/, '');
  return `${base}/api/dev/media/${stored.split('/').map(encodeURIComponent).join('/')}?exp=${exp}&sig=${sign(op, stored, exp)}`;
}

export function validLocalMediaUrl(op: 'get' | 'put', stored: string, query: URLSearchParams): boolean {
  const exp = Number(query.get('exp'));
  return exp > Date.now() && safeEqual(query.get('sig') || '', sign(op, stored, exp));
}
