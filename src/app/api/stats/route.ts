import { NextResponse } from 'next/server'
import { getDb } from '@/lib/db'

// /api/stats —— 首页"本机实况"：全部为本地真实统计，不虚构
export async function GET() {
  const db = getDb()
  const one = (sql: string) => (db.prepare(sql).get() as { c: number }).c
  return NextResponse.json({
    projects: one('SELECT COUNT(*) c FROM projects WHERE archived=0'),
    refs: one('SELECT COUNT(*) c FROM "references"'),
    words: one('SELECT COALESCE(SUM(word_count),0) c FROM sections'),
    versions: one('SELECT COUNT(*) c FROM versions'),
    aiUses: one('SELECT COUNT(*) c FROM ai_use_events'),
    scans: one('SELECT COUNT(*) c FROM integrity_scans'),
  })
}
