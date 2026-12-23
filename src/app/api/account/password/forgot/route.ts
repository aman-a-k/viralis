import { NextResponse, after } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hitRateLimit } from '@/lib/rateLimit';
import { clientIp } from '@/lib/http';
import { sendPasswordResetEmail } from '@/lib/authTokens';
import { emailConfigured } from '@/lib/email';

/** Always answers the same way, so it can't be used to discover which emails have accounts. */
export async function POST(req: Request) {
  const generic = NextResponse.json({ success: true, message: 'If an account exists for that email, a reset link is on its way.' });
  // Says nothing about any account, only that this server can't send email.
  if (!emailConfigured() && process.env.NODE_ENV === 'production') {
    return NextResponse.json({ success: false, error: 'Password reset emails aren’t available yet. Please contact support.' }, { status: 503 });
  }
  try {
    const { email } = await req.json().catch(() => ({}));
    if (typeof email !== 'string' || !email.includes('@')) return generic;
    const normalized = email.toLowerCase().trim();
    if (await hitRateLimit(`reset:${clientIp(req)}`, 10)) return generic;
    if (await hitRateLimit(`reset:${normalized}`, 3)) return generic;
    const user = await prisma.user.findUnique({ where: { email: normalized } });
    // Sent after responding, so timing doesn't reveal whether the account exists.
    if (user?.email) {
      const target = { id: user.id, email: user.email };
      after(() => sendPasswordResetEmail(target).catch((err) => console.error('[password forgot] email not sent', err)));
    }
  } catch (err) {
    console.error('[password forgot]', err);
  }
  return generic;
}
