import { NextResponse } from 'next/server';
import { requireWorkspace } from '@/lib/workspace';
import { prisma } from '@/lib/prisma';
import { errorResponse, badRequest, notFound } from '@/lib/http';
import { decideReview } from '@/services/pipeline';

export async function POST(req: Request) {
  try {
    const ctx = await requireWorkspace();
    const { id, action, reason } = await req.json().catch(() => ({}));
    if (action !== 'approve' && action !== 'reject') throw badRequest('Invalid action.');
    const result = await decideReview({ workspaceId: ctx.workspaceId, userId: ctx.userId, unlimited: ctx.isPlatformAdmin }, String(id || ''), action, reason);
    return NextResponse.json({ success: true, message: result.message });
  } catch (error) {
    return errorResponse(error, 'Could not update this item.', 'api/approval');
  }
}

/** Deletes a saved script idea (clip reviews are decided, never deleted). */
export async function DELETE(req: Request) {
  try {
    const ctx = await requireWorkspace();
    const { id } = await req.json().catch(() => ({}));
    const res = await prisma.approvalQueue.deleteMany({ where: { id: String(id || ''), workspaceId: ctx.workspaceId, clipId: null } });
    if (!res.count) throw notFound('Script not found.');
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, 'Could not delete this script.', 'api/approval DELETE');
  }
}
