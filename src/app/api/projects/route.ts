import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireWorkspace } from '@/lib/workspace';
import { errorResponse } from '@/lib/http';
import { serializeProject, PROJECT_INCLUDE } from '@/services/pipeline';

/**
 * Projects, newest first, a page at a time (?cursor=<last id>), optionally
 * filtered by title (?q=). The dashboard only carries the newest page; this
 * reaches everything older.
 */
export async function GET(req: Request) {
  try {
    const ctx = await requireWorkspace();
    const { searchParams } = new URL(req.url);
    const q = (searchParams.get('q') || '').trim().slice(0, 100);
    const cursor = searchParams.get('cursor') || undefined;
    const limit = Math.min(50, Math.max(1, Number(searchParams.get('limit')) || 20));
    const rows = await prisma.project.findMany({
      where: { workspaceId: ctx.workspaceId, ...(q ? { title: { contains: q, mode: 'insensitive' } } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: PROJECT_INCLUDE,
    });
    const page = rows.slice(0, limit);
    return NextResponse.json({
      success: true,
      projects: page.map(serializeProject),
      nextCursor: rows.length > limit ? page[page.length - 1].id : null,
    });
  } catch (error) {
    return errorResponse(error, 'Could not load projects.', 'api/projects');
  }
}
