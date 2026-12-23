import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { requireWorkspace, audit } from '@/lib/workspace';
import { errorResponse, badRequest, HttpError } from '@/lib/http';
import { hitRateLimit } from '@/lib/rateLimit';
import { deleteAccount } from '@/services/accountDeletion';

export const maxDuration = 60;

/** Updates the account's display name. */
export async function PATCH(req: Request) {
  try {
    const ctx = await requireWorkspace();
    const { name } = await req.json().catch(() => ({}));
    if (typeof name !== 'string' || !name.trim()) throw badRequest('Enter your name.');
    await prisma.user.update({ where: { id: ctx.userId }, data: { name: name.trim().slice(0, 100) } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'Could not save your name.', 'api/account PATCH');
  }
}

/**
 * Permanently deletes the signed-in account. Requires typing DELETE (and the
 * password, for password accounts). Workspaces owned solely by this user —
 * with their recordings, clips and subscription — are deleted too.
 */
export async function DELETE(req: Request) {
  try {
    const ctx = await requireWorkspace();
    const { confirm, password } = await req.json().catch(() => ({}));
    if (confirm !== 'DELETE') throw badRequest('Type DELETE to confirm.');
    if (await hitRateLimit(`pwcheck:${ctx.userId}`, 10)) throw new HttpError(429, 'Too many attempts. Wait 15 minutes and try again.');
    const user = await prisma.user.findUnique({ where: { id: ctx.userId } });
    if (user?.passwordHash && !(typeof password === 'string' && (await bcrypt.compare(password, user.passwordHash)))) {
      throw badRequest('Your password is incorrect.');
    }
    await audit({ userId: ctx.userId }, 'account.delete', { email: user?.email });
    await deleteAccount(ctx.userId);
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'Could not delete your account. Contact support.', 'api/account DELETE');
  }
}
