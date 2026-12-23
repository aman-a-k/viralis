import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/workspace';
import { errorResponse, HttpError } from '@/lib/http';
import { emailConfigured, sendEmail } from '@/lib/email';

/** Sends the signed-in admin a test message, reporting the provider's own error if it fails. */
export async function POST() {
  try {
    const ctx = await requirePlatformAdmin();
    if (!emailConfigured()) throw new HttpError(503, 'Email isn’t set up. Add the SMTP_* or RESEND_API_KEY settings and redeploy.');
    await sendEmail(ctx.email!, 'Viralis test email', 'Email is working', '<p>Verification, password reset and invite emails can be delivered.</p>').catch((err) => {
      throw new HttpError(502, `The email provider refused the message: ${(err as Error).message.slice(0, 200)}`);
    });
    return NextResponse.json({ success: true, message: `Sent to ${ctx.email}.` });
  } catch (error) {
    return errorResponse(error, 'Could not send the test email.', 'api/admin/test-email');
  }
}
