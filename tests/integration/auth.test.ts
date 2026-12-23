import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { after } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hasDb, resetDb, makeUser, json } from './helpers';
import { testSession } from '../setup';

const sent: { to: string; url?: string; subject: string }[] = [];
const mail = { configured: true };
vi.mock('@/lib/email', async (orig) => ({
  ...(await orig<typeof import('@/lib/email')>()),
  emailConfigured: () => mail.configured,
  sendEmail: vi.fn(async (to: string, subject: string, _h: string, _b: string, cta?: { url: string }) => void sent.push({ to, subject, url: cta?.url })),
}));

const PW = 'mango river lamp 42';
const NEW_PW = 'copper kettle north 7';
const tokenOf = (url?: string) => new URL(url!).searchParams.get('token')!;
const user = (email: string) => prisma.user.findUniqueOrThrow({ where: { email } });

async function register(email: string, password = PW) {
  const { POST } = await import('@/app/api/auth/register/route');
  return POST(json({ email, password, name: 'Test', acceptTerms: true }));
}
async function login(email: string, password: string) {
  const { authOptions } = await import('@/lib/auth');
  const provider = authOptions.providers.find((p) => (p.options as { id?: string })?.id === 'credentials')!;
  const authorize = (provider.options as { authorize: (c: unknown, r: unknown) => Promise<{ id: string } | null> }).authorize;
  return authorize({ email, password }, { headers: { 'x-forwarded-for': '10.0.0.9' } });
}
async function jwtFor(id: string) {
  const { authOptions } = await import('@/lib/auth');
  return authOptions.callbacks!.jwt!({ token: {}, user: { id } } as never);
}
/** Acts as a browser holding the session that existed at this moment. */
async function signInAs(id: string) {
  const token = await jwtFor(id);
  testSession.userId = id;
  testSession.v = token.v as number;
}
async function google(email: string, verified: boolean | undefined, sub = 'g-1') {
  const { authOptions } = await import('@/lib/auth');
  return authOptions.callbacks!.signIn!({ user: { id: sub, email }, account: { provider: 'google', providerAccountId: sub, type: 'oauth' }, profile: { email_verified: verified } } as never);
}

describe.skipIf(!hasDb)('authentication', () => {
  beforeEach(async () => {
    await resetDb();
    sent.length = 0;
    mail.configured = true;
    testSession.userId = null;
    testSession.v = 0;
    process.env.ADMIN_EMAILS = 'boss@example.com';
    vi.mocked(after).mockClear();
  });
  afterEach(() => {
    delete process.env.ADMIN_EMAILS;
    vi.unstubAllEnvs();
  });

  it('registers, verifies by email once, and signs in', async () => {
    expect((await register('New@Example.com')).status).toBe(200);
    expect((await user('new@example.com')).emailVerified).toBeNull();
    const { GET } = await import('@/app/api/account/verify/route');
    const link = () => new Request(`http://t/v?token=${tokenOf(sent[0].url)}`);
    expect((await GET(link())).headers.get('location')).toContain('verify=ok');
    expect((await user('new@example.com')).emailVerified).not.toBeNull();
    expect((await GET(link())).headers.get('location')).toContain('verify=invalid');
    expect((await login('new@example.com', PW))?.id).toBe((await user('new@example.com')).id);
    expect(await login('new@example.com', 'wrong password x')).toBeNull();
  });

  it('refuses guessable passwords at sign-up', async () => {
    expect((await register('a@example.com', 'password123!')).status).toBe(400);
    expect(await prisma.user.count()).toBe(0);
  });

  it('blocks sign-in after repeated failures, even with the right password', async () => {
    await register('a@example.com');
    for (let i = 0; i < 8; i++) await login('a@example.com', 'wrong password x');
    await expect(login('a@example.com', PW)).rejects.toThrow('TooManyAttempts');
  });

  it('does not make someone admin for typing an admin’s email', async () => {
    const { getWorkspaceContext } = await import('@/lib/workspace');
    await prisma.workspace.create({ data: { id: 'ws_legacy', name: 'Old data' } });
    for (const configured of [true, false]) {
      mail.configured = configured;
      await prisma.user.deleteMany();
      await register('boss@example.com');
      const u = await user('boss@example.com');
      await signInAs(u.id);
      expect((await getWorkspaceContext())!.isPlatformAdmin).toBe(false);
      expect(await prisma.membership.count({ where: { workspaceId: 'ws_legacy' } })).toBe(0);
    }
    const { markEmailVerified } = await import('@/services/accounts');
    await markEmailVerified((await user('boss@example.com')).id);
    expect((await getWorkspaceContext())!.isPlatformAdmin).toBe(true);
    expect(await prisma.membership.count({ where: { workspaceId: 'ws_legacy' } })).toBe(1);
  });

  it('a password reset signs out every device and works once', async () => {
    const { getWorkspaceContext } = await import('@/lib/workspace');
    await register('a@example.com');
    const u = await user('a@example.com');
    await signInAs(u.id);
    expect(await getWorkspaceContext()).not.toBeNull();

    const forgot = await import('@/app/api/account/password/forgot/route');
    await forgot.POST(json({ email: 'a@example.com' }));
    await (vi.mocked(after).mock.calls[0][0] as () => Promise<void>)();
    const token = tokenOf(sent.at(-1)!.url);
    const reset = await import('@/app/api/account/password/reset/route');
    expect((await reset.POST(json({ token, password: NEW_PW }))).status).toBe(200);
    expect((await reset.POST(json({ token, password: PW }))).status).toBe(400);

    expect(await getWorkspaceContext()).toBeNull(); // the old session
    expect(await login('a@example.com', PW)).toBeNull();
    expect(await login('a@example.com', NEW_PW)).not.toBeNull();
    await signInAs(u.id);
    expect(await getWorkspaceContext()).not.toBeNull();
  });

  it('answers the same for unknown emails, and says so when email can’t be sent', async () => {
    const { POST } = await import('@/app/api/account/password/forgot/route');
    await register('a@example.com');
    const known = await (await POST(json({ email: 'a@example.com' }))).json();
    expect(await (await POST(json({ email: 'nobody@example.com' }))).json()).toEqual(known);
    mail.configured = false;
    vi.stubEnv('NODE_ENV', 'production');
    expect((await POST(json({ email: 'a@example.com' }))).status).toBe(503);
  });

  it('changing the password needs the current one and ends other sessions; so does signing out everywhere', async () => {
    const { getWorkspaceContext } = await import('@/lib/workspace');
    await register('a@example.com');
    const u = await user('a@example.com');
    await signInAs(u.id);
    const { POST } = await import('@/app/api/account/password/change/route');
    expect((await POST(json({ current: 'wrong password x', next: NEW_PW }))).status).toBe(400);
    expect((await POST(json({ current: PW, next: NEW_PW }))).status).toBe(200);
    expect(await getWorkspaceContext()).toBeNull();
    await signInAs(u.id);
    const { DELETE } = await import('@/app/api/account/sessions/route');
    expect((await DELETE(json({}))).status).toBe(200);
    expect(await getWorkspaceContext()).toBeNull();
  });

  it('changes the email only once the new inbox confirms it', async () => {
    await register('a@example.com');
    await register('taken@example.com');
    sent.length = 0;
    await signInAs((await user('a@example.com')).id);
    const { POST } = await import('@/app/api/account/email/route');
    expect((await POST(json({ email: 'b@example.com', password: 'wrong password x' }))).status).toBe(400);
    const free = await (await POST(json({ email: 'b@example.com', password: PW }))).json();
    const taken = await (await POST(json({ email: 'taken@example.com', password: PW }))).json();
    expect(taken.message.replace('taken@', 'b@')).toBe(free.message);
    expect(sent.map((m) => m.to)).toEqual(['b@example.com']);
    expect(await prisma.user.findUnique({ where: { email: 'b@example.com' } })).toBeNull();
    const { GET } = await import('@/app/api/account/email/confirm/route');
    expect((await GET(new Request(`http://t/?token=${tokenOf(sent[0].url)}`))).headers.get('location')).toContain('email_changed');
    expect((await login('b@example.com', PW))?.id).toBeTruthy();
    expect(sent.at(-1)).toMatchObject({ to: 'a@example.com' }); // the old address is told
  });

  it('links Google to an existing account, locking out whoever pre-registered an unverified one', async () => {
    const { user: owner } = await makeUser('real@example.com');
    await prisma.user.update({ where: { id: owner.id }, data: { passwordHash: await bcrypt.hash(PW, 4) } });
    expect(await google('real@example.com', true)).toBe(true);
    expect(await prisma.account.count({ where: { userId: owner.id, provider: 'google' } })).toBe(1);
    expect(await login('real@example.com', PW)).not.toBeNull(); // a verified owner keeps their password

    await register('victim@example.com');
    const planted = await user('victim@example.com');
    expect(await google('victim@example.com', true, 'g-2')).toBe(true);
    expect(await login('victim@example.com', PW)).toBeNull();
    expect((await user('victim@example.com')).sessionVersion).toBe(planted.sessionVersion + 1);

    expect(await google('real@example.com', false, 'g-3')).toBe(false);
    expect(await google('real@example.com', undefined, 'g-3')).toBe(false);
  });
});
