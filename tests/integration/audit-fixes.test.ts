import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { hasDb, resetDb, makeUser, makeProjectWithClip, session, json, params } from './helpers';

// Regression tests for the defects reproduced in the 20 Oct 2026 audit
// (A05–A10, A12). Each asserts the fixed behavior.

const upload = vi.fn(async () => ({ data: { id: 'mocked-video' } }));
vi.mock('googleapis', () => ({ google: { youtube: () => ({ videos: { insert: upload } }), auth: { OAuth2: class { setCredentials() {} } } } }));
vi.mock('@/services/youtubeConnection', async (orig) => ({
  ...(await orig<typeof import('@/services/youtubeConnection')>()),
  getYouTubeAuth: vi.fn(async () => ({})),
}));
vi.mock('@/lib/storage', async (orig) => ({
  ...(await orig<typeof import('@/lib/storage')>()),
  signedReadUrl: vi.fn(async () => 'https://signed.test/mock.mp4'),
  deleteMedia: vi.fn(async () => {}),
}));

const ai: { fail: boolean } = { fail: false };
vi.mock('@/services/analyzerService', async (orig) => {
  const actual = await orig<typeof import('@/services/analyzerService')>();
  return {
    ...actual,
    analyzeChunk: vi.fn(async (...args: Parameters<typeof actual.analyzeChunk>) => {
      if (ai.fail) {
        const { MissingApiKeyError } = await import('@/lib/llm');
        throw new MissingApiKeyError('gemini');
      }
      const chunk = args[1];
      return [{ title: 'A moment', startTime: chunk.start + 1, endTime: chunk.start + 21, viralityScore: 80, hookType: 'insight', reasoning: 'clear', transcriptSegment: 'x', captions: { youtube: 'yt' } }];
    }),
  };
});

const mail: { fail: boolean; sent: string[] } = { fail: false, sent: [] };
vi.mock('@/lib/email', async (orig) => ({
  ...(await orig<typeof import('@/lib/email')>()),
  sendEmail: vi.fn(async (to: string) => {
    if (mail.fail) throw new Error('provider down');
    mail.sent.push(to);
  }),
}));

describe.skipIf(!hasDb)('audit fixes', () => {
  let ws: string;
  let userId: string;
  beforeEach(async () => {
    await resetDb();
    const u = await makeUser('owner@example.com');
    ws = u.workspaceId;
    userId = u.user.id;
    session.userId = userId;
    ai.fail = false;
    mail.fail = false;
    mail.sent = [];
    upload.mockClear();
    process.env.RENDER_WORKER_URL = 'https://worker.test';
    process.env.RENDER_WORKER_SECRET = 'worker-secret';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))));
  });

  it('A05: simultaneous export requests create one job and one charge', async () => {
    const { clip } = await makeProjectWithClip(ws);
    const { requestRender } = await import('@/services/pipeline');
    await Promise.all([1, 2, 3].map(() => requestRender({ workspaceId: ws, userId }, clip.id, '9:16')));
    expect(await prisma.job.count({ where: { clipId: clip.id, type: 'render' } })).toBe(1);
    const { getUsage } = await import('@/lib/usage');
    expect((await getUsage(ws)).exports).toBe(1);
  });

  it('A05: a refused charge leaves the clip exportable', async () => {
    const { clip } = await makeProjectWithClip(ws);
    await prisma.workspace.update({ where: { id: ws }, data: { trialGranted: false } });
    const { requestRender } = await import('@/services/pipeline');
    await expect(requestRender({ workspaceId: ws, userId }, clip.id, '9:16')).rejects.toMatchObject({ status: 402 });
    expect((await prisma.clip.findUniqueOrThrow({ where: { id: clip.id } })).renderStatus).toBeNull();
  });

  it('A06: simultaneous send-to-review calls create one pending entry, and the first decision wins', async () => {
    const { clip } = await makeProjectWithClip(ws);
    const { sendToReview, decideReview } = await import('@/services/pipeline');
    await Promise.all([1, 2, 3].map(() => sendToReview({ workspaceId: ws, userId }, clip.id)));
    const items = await prisma.approvalQueue.findMany({ where: { clipId: clip.id, status: 'pending' } });
    expect(items).toHaveLength(1);

    process.env.RENDER_WORKER_URL = '';
    await Promise.all([
      decideReview({ workspaceId: ws, userId }, items[0].id, 'approve'),
      decideReview({ workspaceId: ws, userId }, items[0].id, 'reject'),
    ]);
    const item = await prisma.approvalQueue.findUniqueOrThrow({ where: { id: items[0].id } });
    const saved = await prisma.clip.findUniqueOrThrow({ where: { id: clip.id } });
    expect(saved.status).toBe(item.status === 'approved' ? 'approved' : 'rejected');
  });

  it('A07: a terminal analysis failure refunds the minutes once; reprocessing charges again', async () => {
    const { ingestTranscript, runAnalysisSlice, reanalyzeProject } = await import('@/services/pipeline');
    const { getUsage } = await import('@/lib/usage');
    ai.fail = true;
    const text = 'This is synthetic text about studying science and practising clear explanations. '.repeat(20);
    const p = await ingestTranscript({ workspaceId: ws, userId }, { title: 'Fails', text, clipCount: 3, config: {} });
    expect((await getUsage(ws)).source_seconds).toBeGreaterThan(0);
    await runAnalysisSlice({ projectId: p.id });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('failed');
    expect((await getUsage(ws)).source_seconds).toBe(0);
    expect(await prisma.usageEntry.count({ where: { refId: p.id, status: 'refunded' } })).toBe(1);

    ai.fail = false;
    await reanalyzeProject({ workspaceId: ws, userId }, p.id, 3, {});
    await runAnalysisSlice({ projectId: p.id });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('ready');
    expect((await getUsage(ws)).source_seconds).toBe(p.duration);
  });

  it('A08: a stale export cannot be published', async () => {
    const { clip } = await makeProjectWithClip(ws, { clipStatus: 'approved', rendered: true });
    await prisma.clip.update({ where: { id: clip.id }, data: { renderStatus: 'stale' } });
    const { publishClipToYouTube } = await import('@/services/youtubePublisher');
    await expect(publishClipToYouTube(ws, clip.id, 'private')).rejects.toMatchObject({ status: 400 });
    expect(upload).not.toHaveBeenCalled();
  });

  it('A09: editing during an export leaves the finished export stale', async () => {
    const { clip } = await makeProjectWithClip(ws);
    const { requestRender, onWorkerJobSucceeded } = await import('@/services/pipeline');
    await requestRender({ workspaceId: ws, userId }, clip.id, '9:16');
    const job = await prisma.job.findFirstOrThrow({ where: { clipId: clip.id, type: 'render' } });
    const { PATCH } = await import('@/app/api/clips/[clipId]/route');
    expect((await PATCH(json({ captionStyle: 'Minimalist' }), params({ clipId: clip.id }))).status).toBe(200);
    await onWorkerJobSucceeded(job, { pathname: `ws/${ws}/renders/old.mp4` });
    expect((await prisma.clip.findUniqueOrThrow({ where: { id: clip.id } })).renderStatus).toBe('stale');
  });

  it('A09: an export with no edits in between is current', async () => {
    const { clip } = await makeProjectWithClip(ws);
    const { requestRender, onWorkerJobSucceeded } = await import('@/services/pipeline');
    await requestRender({ workspaceId: ws, userId }, clip.id, '9:16');
    const job = await prisma.job.findFirstOrThrow({ where: { clipId: clip.id, type: 'render' } });
    await onWorkerJobSucceeded(job, { pathname: `ws/${ws}/renders/new.mp4` });
    expect((await prisma.clip.findUniqueOrThrow({ where: { id: clip.id } })).renderStatus).toBe('rendered');
  });

  it('A10: projects beyond the first page are reachable, and review keeps their context', async () => {
    const projects = [];
    for (let i = 0; i < 21; i++) {
      projects.push(await prisma.project.create({ data: { workspaceId: ws, title: `Project ${i}`, sourceType: 'transcript', status: 'ready', createdAt: new Date(Date.now() - (21 - i) * 1000) } }));
    }
    const oldest = projects[0];
    const { GET } = await import('@/app/api/data/route');
    const body = await (await GET()).json();
    expect(body.data.projects).toHaveLength(20);
    expect(body.data.projectsCursor).toBeTruthy();

    const list = await import('@/app/api/projects/route');
    const page2 = await (await list.GET(new Request(`http://t/api/projects?cursor=${body.data.projectsCursor}`))).json();
    expect(page2.projects.map((p: { id: string }) => p.id)).toEqual([oldest.id]);
    expect(page2.nextCursor).toBeNull();
    const search = await (await list.GET(new Request('http://t/api/projects?q=project%200'))).json();
    expect(search.projects.map((p: { id: string }) => p.id)).toContain(oldest.id);

    // A clip of the oldest project waiting in review brings its project along.
    const clip = await prisma.clip.create({ data: { workspaceId: ws, projectId: oldest.id, title: 'Old clip', startTime: 0, endTime: 10, duration: 10, reasoning: 'r', transcriptSegment: 't', captionVersions: '{}' } });
    const { sendToReview } = await import('@/services/pipeline');
    await sendToReview({ workspaceId: ws, userId }, clip.id);
    const again = await (await GET()).json();
    expect(again.data.projects.map((p: { id: string }) => p.id)).toContain(oldest.id);
  });

  it('A12: a failed invite email records nothing; retrying and re-sending keep one invite', async () => {
    const { POST, GET } = await import('@/app/api/workspace/members/route');
    mail.fail = true;
    for (let i = 0; i < 3; i++) expect((await POST(json({ email: 'mate@example.com' }))).status).toBe(503);
    expect(await prisma.invite.count({ where: { workspaceId: ws } })).toBe(0);

    mail.fail = false;
    expect((await POST(json({ email: 'mate@example.com' }))).status).toBe(200);
    const first = await prisma.invite.findFirstOrThrow({ where: { workspaceId: ws } });
    expect((await (await POST(json({ email: 'mate@example.com' }))).json()).resent).toBe(true);
    const invites = await prisma.invite.findMany({ where: { workspaceId: ws } });
    expect(invites).toHaveLength(1);
    expect(invites[0].tokenHash).not.toBe(first.tokenHash); // the old link stops working
    expect(mail.sent).toEqual(['mate@example.com', 'mate@example.com']);
    expect((await (await GET()).json()).invites).toHaveLength(1);
  });
});
