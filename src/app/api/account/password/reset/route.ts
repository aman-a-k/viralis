import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { consumeToken } from '@/lib/authTokens';
import { audit } from '@/lib/workspace';
import { clientIp, errorResponse, badRequest, HttpError } from '@/lib/http';
import { hitRateLimit } from '@/lib/rateLimit';
import { passwordProblem } from '@/lib/password';
import { markEmailVerified, setPassword, notifySecurityChange } from '@/services/accounts';

export async function POST(req: Request) {
  try {
    const { token, password } = await req.json().catch(() => ({}));
    const problem = passwordProblem(password);
    if (problem) throw badRequest(problem);
    if (await hitRateLimit(`reset-use:${clientIp(req)}`, 20)) throw new HttpError(429, 'Too many attempts. Wait 15 minutes and try again.');
    const used = await consumeToken(String(token || ''), 'reset_password');
    if (!used) throw badRequest('This reset link is invalid or has expired. Request a new one.');
    const user = await setPassword(used.userId, password);
    // Following the emailed link proves ownership of the address.
    await markEmailVerified(used.userId);
    if (user.email) await prisma.loginAttempt.deleteMany({ where: { key: `email:${user.email}`, success: false } }).catch(() => {});
    await audit({ userId: used.userId }, 'account.password_reset', undefined, clientIp(req));
    await notifySecurityChange(user.email, 'your password was reset');
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'Could not reset the password. Try again.', 'api/account/password/reset');
  }
}
