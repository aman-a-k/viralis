import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireWorkspace } from '@/lib/workspace';
import { errorResponse } from '@/lib/http';
import { googleLoginAvailable } from '@/lib/auth';
import { emailConfigured } from '@/lib/email';

/** How this account signs in, and its recent security events. */
export async function GET() {
  try {
    const ctx = await requireWorkspace();
    const [user, events] = await Promise.all([
      prisma.user.findUnique({ where: { id: ctx.userId }, select: { name: true, emailVerified: true, passwordHash: true, accounts: { select: { provider: true } } } }),
      prisma.auditEvent.findMany({
        where: { userId: ctx.userId, action: { startsWith: 'account.' } },
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: { action: true, ip: true, createdAt: true },
      }),
    ]);
    return NextResponse.json({
      success: true,
      name: user?.name || '',
      verified: !!user?.emailVerified,
      hasPassword: !!user?.passwordHash,
      google: !!user?.accounts.some((a) => a.provider === 'google'),
      googleAvailable: googleLoginAvailable,
      emailDelivery: emailConfigured() || process.env.NODE_ENV !== 'production',
      events,
    });
  } catch (error) {
    return errorResponse(error, 'Could not load your security settings.', 'api/account/security');
  }
}
