import { NextRequest, NextResponse } from 'next/server'
import { getDb } from '@/lib/db'

// /api/overview —— 项目统计（总览页）
export async function GET(req: NextRequest) {
  const db = getDb()
  const pid = req.nextUrl.searchParams.get('project_id')
  if (!pid) return NextResponse.json({ error: 'missing project_id' }, { status: 400 })
  const one = (sql: string) => (db.prepare(sql).get(pid) as any)
  return NextResponse.json({
    refs: one('SELECT COUNT(*) c FROM "references" WHERE project_id=?').c,
    nodes: one('SELECT COUNT(*) c FROM outline_nodes WHERE project_id=?').c,
    words: one("SELECT COALESCE(SUM(word_count),0) c FROM sections WHERE project_id=?").c,
    ideas: one('SELECT COUNT(*) c FROM ideas WHERE project_id=?').c,
    commentsOpen: one("SELECT COUNT(*) c FROM comments WHERE project_id=? AND status='open'").c,
    versions: one('SELECT COUNT(*) c FROM versions WHERE project_id=?').c,
  })
}
