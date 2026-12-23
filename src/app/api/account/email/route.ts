import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { requireWorkspace, audit } from '@/lib/workspace';
import { errorResponse, badRequest, clientIp, HttpError } from '@/lib/http';
import { hitRateLimit } from '@/lib/rateLimit';
import { sendEmailChangeEmail } from '@/lib/authTokens';

/** Starts an email change: the new address takes over once its link is opened. */
export async function POST(req: Request) {
  try {
    const ctx = await requireWorkspace();
    const { email, password } = await req.json().catch(() => ({}));
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw badRequest('Enter a valid email address.');
    const next = email.toLowerCase().trim();
    if (next === ctx.email) throw badRequest('That’s already your email address.');
    if (await hitRateLimit(`pwcheck:${ctx.userId}`, 10)) throw new HttpError(429, 'Too many attempts. Wait 15 minutes and try again.');
    const user = await prisma.user.findUnique({ where: { id: ctx.userId } });
    if (!user?.passwordHash) throw badRequest('Set a password first, then change your email.');
    if (typeof password !== 'string' || !(await bcrypt.compare(password, user.passwordHash))) throw badRequest('Your password is incorrect.');
    // Whether the address is taken is only revealed to the person who opens its inbox.
    if (!(await prisma.user.findUnique({ where: { email: next }, select: { id: true } }))) {
      await sendEmailChangeEmail(ctx.userId, next).catch((err) => {
        console.error('[email change] not sent', err);
        throw new HttpError(503, 'We couldn’t send the confirmation email. Your address hasn’t changed.', 'email_failed');
      });
    }
    await audit(ctx, 'account.email_change_requested', undefined, clientIp(req));
    return NextResponse.json({ success: true, message: `Open the link we sent to ${next} to finish. Until then, keep using your current email.` });
  } catch (error) {
    return errorResponse(error, 'Could not change your email.', 'api/account/email');
  }
}
