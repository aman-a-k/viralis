import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeWebStream } from 'node:stream/web';
import { NextResponse } from 'next/server';
import { getWorkspaceContext } from '@/lib/workspace';
import { sourcePathPrefix } from '@/lib/storage';
import { localMediaEnabled, localMediaFile, validLocalMediaUrl } from '@/lib/localMedia';

// The local stand-in for Blob storage; see lib/localMedia.ts. Answers 404 in
// production.

type Params = { params: Promise<{ path: string[] }> };

const TYPES: Record<string, string> = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav' };
const gone = () => new NextResponse(null, { status: 404 });

export async function GET(req: Request, { params }: Params) {
  if (!localMediaEnabled()) return gone();
  const stored = (await params).path.join('/');
  const file = localMediaFile(stored);
  if (!file || !validLocalMediaUrl('get', stored, new URL(req.url).searchParams)) return gone();
  const info = await stat(file).catch(() => null);
  if (!info) return gone();

  // Players and ffmpeg seek with range requests.
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  let start = 0;
  let end = info.size - 1;
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(end, Number(range[2]));
    } else start = Math.max(0, info.size - Number(range[2]));
    if (start > end) return new NextResponse(null, { status: 416, headers: { 'Content-Range': `bytes */${info.size}` } });
  }
  return new NextResponse(Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream, {
    status: range ? 206 : 200,
    headers: {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, no-store',
      ...(range ? { 'Content-Range': `bytes ${start}-${end}/${info.size}` } : {}),
    },
  });
}

/** Uploads: a member adding a recording to their workspace, or the worker with a signed link. */
export async function PUT(req: Request, { params }: Params) {
  if (!localMediaEnabled()) return gone();
  const stored = (await params).path.join('/');
  const file = localMediaFile(stored);
  if (!file || !req.body) return gone();
  if (!validLocalMediaUrl('put', stored, new URL(req.url).searchParams)) {
    const ctx = await getWorkspaceContext();
    if (!ctx || !stored.startsWith(sourcePathPrefix(ctx.workspaceId))) return NextResponse.json({ error: 'Uploads must go to your own workspace.' }, { status: 403 });
  }
  await mkdir(path.dirname(file), { recursive: true });
  await pipeline(Readable.fromWeb(req.body as unknown as NodeWebStream), createWriteStream(file));
  return NextResponse.json({ pathname: stored });
}
