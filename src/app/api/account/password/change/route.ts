import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { requireWorkspace, audit } from '@/lib/workspace';
import { errorResponse, badRequest, clientIp, HttpError } from '@/lib/http';
import { hitRateLimit } from '@/lib/rateLimit';
import { passwordProblem } from '@/lib/password';
import { setPassword, notifySecurityChange } from '@/services/accounts';

/** Changes (or first sets) the password. Every session ends, so the caller signs in again with the new one. */
export async function POST(req: Request) {
  try {
    const ctx = await requireWorkspace();
    const { current, next } = await req.json().catch(() => ({}));
    const problem = passwordProblem(next, ctx.email);
    if (problem) throw badRequest(problem);
    if (await hitRateLimit(`pwcheck:${ctx.userId}`, 10)) throw new HttpError(429, 'Too many attempts. Wait 15 minutes and try again.');
    const user = await prisma.user.findUnique({ where: { id: ctx.userId } });
    if (user?.passwordHash && !(typeof current === 'string' && (await bcrypt.compare(current, user.passwordHash)))) {
      throw badRequest('Your current password is incorrect.');
    }
    await setPassword(ctx.userId, next);
    await audit(ctx, 'account.password_change', undefined, clientIp(req));
    await notifySecurityChange(ctx.email, 'your password was changed');
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'Could not change your password.', 'api/account/password/change');
  }
}
