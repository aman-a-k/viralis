import { NextResponse } from 'next/server';
import { consumeToken } from '@/lib/authTokens';
import { appUrl } from '@/lib/email';
import { markEmailVerified } from '@/services/accounts';

/** The link in the verification email. */
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get('token') || '';
  const used = await consumeToken(token, 'verify_email');
  if (!used) return NextResponse.redirect(`${appUrl()}/?verify=invalid`);
  await markEmailVerified(used.userId);
  return NextResponse.redirect(`${appUrl()}/?verify=ok`);
}
