import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { consumeToken } from '@/lib/authTokens';
import { appUrl } from '@/lib/email';
import { audit } from '@/lib/workspace';
import { clientIp } from '@/lib/http';
import { notifySecurityChange } from '@/services/accounts';

/** The link in the "confirm your new email" message. */
export async function GET(req: Request) {
  const back = (result: string) => NextResponse.redirect(`${appUrl()}/?verify=${result}`);
  try {
    const used = await consumeToken(new URL(req.url).searchParams.get('token') || '', 'change_email');
    if (!used?.data) return back('invalid');
    const before = await prisma.user.findUnique({ where: { id: used.userId }, select: { email: true } });
    // The unique constraint settles it if someone registered the address meanwhile.
    await prisma.$transaction([
      prisma.user.update({ where: { id: used.userId }, data: { email: used.data, emailVerified: new Date() } }),
      // Reset links sent to the old inbox must stop working.
      prisma.authToken.updateMany({ where: { userId: used.userId, usedAt: null }, data: { usedAt: new Date() } }),
    ]);
    await audit({ userId: used.userId }, 'account.email_changed', { from: before?.email }, clientIp(req));
    await notifySecurityChange(before?.email ?? null, 'your sign-in email was changed');
    return back('email_changed');
  } catch (err) {
    console.error('[email change] failed', err);
    return back('invalid');
  }
}
