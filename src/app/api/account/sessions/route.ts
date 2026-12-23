import { NextResponse } from 'next/server';
import { requireWorkspace, audit } from '@/lib/workspace';
import { errorResponse, clientIp } from '@/lib/http';
import { revokeSessions } from '@/services/accounts';

/** Signs this account out on every device, including this one. */
export async function DELETE(req: Request) {
  try {
    const ctx = await requireWorkspace();
    await revokeSessions(ctx.userId);
    await audit(ctx, 'account.signout_everywhere', undefined, clientIp(req));
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'Could not sign out your other devices.', 'api/account/sessions');
  }
}
