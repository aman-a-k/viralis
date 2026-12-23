import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rm } from 'node:fs/promises';
import { prisma } from '@/lib/prisma';
import { hasDb, resetDb, makeUser, makeProjectWithClip, session } from './helpers';

describe.skipIf(!hasDb)('local media, saved scripts and stuck jobs', () => {
  let ws = '';
  let userId = '';
  beforeEach(async () => {
    await resetDb();
    const u = await makeUser('owner@example.com');
    ws = u.workspaceId;
    userId = u.user.id;
    session.userId = userId;
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: true })));
    process.env.RENDER_WORKER_URL = 'https://worker.test';
    process.env.RENDER_WORKER_SECRET = 'worker-secret';
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    if (ws) await rm(`.data/media/ws/${ws}`, { recursive: true, force: true });
  });
  const at = (p: string) => ({ params: Promise.resolve({ path: p.split('/') }) });

  it('stores uploads for the workspace’s own members only and serves signed ranges', async () => {
    const { GET, PUT } = await import('@/app/api/dev/media/[...path]/route');
    const { signedReadUrl, deleteMedia } = await import('@/lib/storage');
    const put = (p: string) => PUT(new Request(`http://t/api/dev/media/${p}`, { method: 'PUT', body: '0123456789' }), at(p));
    const mine = `ws/${ws}/sources/a.mp4`;
    expect((await put(mine)).status).toBe(200);
    expect((await put('ws/other/sources/a.mp4')).status).toBe(403);
    expect((await put(`ws/${ws}/sources/../../../../package.json`)).status).toBe(404);
    expect((await put(`ws/${ws}/renders/a.mp4`)).status).toBe(403);

    expect((await GET(new Request(`http://t/${mine}`), at(mine))).status).toBe(404); // unsigned
    const url = await signedReadUrl(mine);
    const part = await GET(new Request(url, { headers: { Range: 'bytes=2-4' } }), at(mine));
    expect([part.status, part.headers.get('content-range'), await part.text()]).toEqual([206, 'bytes 2-4/10', '234']);
    expect(await (await GET(new Request(url, { headers: { Range: 'bytes=-3' } }), at(mine))).text()).toBe('789');
    await deleteMedia([mine]);
    expect((await GET(new Request(url), at(mine))).status).toBe(404);
    vi.stubEnv('NODE_ENV', 'production');
    expect((await put(mine)).status).toBe(404);
  });

  it('keeps approved scripts visible, and deletes only the workspace’s own', async () => {
    const make = (workspaceId: string) => prisma.approvalQueue.create({ data: { workspaceId, topic: 'T', script: 'Say this', visualPrompts: '[]', captions: '[]' } });
    const script = await make(ws);
    const { decideReview } = await import('@/services/pipeline');
    await decideReview({ workspaceId: ws, userId }, script.id, 'approve');
    const data = await import('@/app/api/data/route');
    expect((await (await data.GET()).json()).data.savedScripts.map((s: { id: string }) => s.id)).toEqual([script.id]);
    const other = await make((await makeUser('other@example.com')).workspaceId);
    const { DELETE } = await import('@/app/api/approval/route');
    const del = async (id: string) => (await DELETE(new Request('http://t', { method: 'DELETE', body: JSON.stringify({ id }) }))).status;
    expect([await del(other.id), await del(script.id)]).toEqual([404, 200]);
  });

  it('returns the export when the worker never picks it up', async () => {
    const { clip } = await makeProjectWithClip(ws);
    const { requestRender, failStuckJobs } = await import('@/services/pipeline');
    const { getUsage } = await import('@/lib/usage');
    await requestRender({ workspaceId: ws, userId }, clip.id, '9:16');
    expect(await failStuckJobs()).toBe(0); // recent work is left alone
    expect(await failStuckJobs(-1000)).toBe(1);
    expect((await prisma.clip.findUniqueOrThrow({ where: { id: clip.id } })).renderStatus).toBe('failed');
    expect((await getUsage(ws)).exports).toBe(0);
  });
});
