import bcrypt from 'bcryptjs';
import { prisma } from '../lib/prisma';
import { sendEmail, emailConfigured } from '../lib/email';
import { claimLegacyWorkspace } from '../lib/workspace';

/** Records that this person controls their address, and what that unlocks. */
export async function markEmailVerified(userId: string) {
  await prisma.user.updateMany({ where: { id: userId, emailVerified: null }, data: { emailVerified: new Date() } });
  await claimLegacyWorkspace(userId);
}

/** Ends every session this account has, on every device. */
export async function revokeSessions(userId: string) {
  await prisma.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
}

/**
 * Sets a new password, signs out every device and cancels outstanding reset
 * links, so whoever knew the old one is locked out.
 */
export async function setPassword(userId: string, password: string) {
  const [user] = await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { passwordHash: await bcrypt.hash(password, 12), sessionVersion: { increment: 1 } } }),
    prisma.authToken.updateMany({ where: { userId, purpose: 'reset_password', usedAt: null }, data: { usedAt: new Date() } }),
  ]);
  return user;
}

/** Tells the account's owner something security-relevant changed. Never blocks the change itself. */
export async function notifySecurityChange(email: string | null, what: string) {
  if (!email || !emailConfigured()) return;
  await sendEmail(
    email,
    `Viralis: ${what}`,
    what,
    '<p>If this was you, there’s nothing to do. If it wasn’t, reset your password right away from the sign-in page.</p>'
  ).catch((err) => console.error('[security notice] not sent', err));
}

/**
 * "Sign in with Google" for an address that already has an account. Google
 * has verified the address, so the sign-in belongs to its owner and is linked
 * to that account. If the account's own address was never verified, someone
 * else may have registered it first: their password and sessions are removed.
 */
export async function linkGoogleAccount(
  user: { id: string; emailVerified: Date | null },
  account: { provider: string; providerAccountId: string; type: string; access_token?: string; id_token?: string; expires_at?: number; token_type?: string; scope?: string }
) {
  await prisma.$transaction(async (tx) => {
    const linked = await tx.account.findFirst({ where: { userId: user.id, provider: account.provider } });
    if (linked) return;
    await tx.account.create({
      data: {
        userId: user.id,
        type: account.type,
        provider: account.provider,
        providerAccountId: account.providerAccountId,
        access_token: account.access_token,
        id_token: account.id_token,
        expires_at: account.expires_at,
        token_type: account.token_type,
        scope: account.scope,
      },
    });
    if (!user.emailVerified) {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash: null, sessionVersion: { increment: 1 } } });
    }
  });
}
