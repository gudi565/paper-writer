import { NextRequest, NextResponse } from 'next/server'
import { getDb, uid, now } from '@/lib/db'

// /api/sections —— 写作内容 CRUD + 版本快照
const countWords = (s: string) => s.replace(/\s/g, '').length

export async function GET(req: NextRequest) {
  const db = getDb()
  const pid = req.nextUrl.searchParams.get('project_id')
  const nid = req.nextUrl.searchParams.get('node_id')
  if (nid) {
    const sec = db.prepare('SELECT * FROM sections WHERE node_id=?').get(nid)
    return NextResponse.json(sec || null)
  }
  if (!pid) return NextResponse.json({ error: 'missing project_id' }, { status: 400 })
  return NextResponse.json(db.prepare('SELECT * FROM sections WHERE project_id=?').all(pid))
}

// 保存正文（自动快照策略：force 或 距上次快照内容差异>200字）
export async function PUT(req: NextRequest) {
  const db = getDb()
  const b = await req.json()
  if (!b.node_id) return NextResponse.json({ error: 'missing node_id' }, { status: 400 })
  const aiMeta = b.ai_meta
    ? (typeof b.ai_meta === 'string' ? b.ai_meta : JSON.stringify(b.ai_meta))
    : null
  const t = now()
  const wc = countWords(b.content || '')
  const old = db.prepare('SELECT * FROM sections WHERE node_id=?').get(b.node_id) as any
  if (!old) return NextResponse.json({ error: 'section 不存在' }, { status: 404 })

  const shouldSnapshot = b.force_snapshot || Math.abs(countWords(old.content) - wc) > 200
  const tx = db.transaction(() => {
    if (shouldSnapshot && old.content.trim()) {
      const verId = uid()
      db.prepare('INSERT INTO versions (id,project_id,section_id,content,word_count,reason,ai_meta,created_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(verId, old.project_id, old.id, old.content, old.word_count, b.snapshot_reason || 'auto', aiMeta, t)
      // 每节保留最近 30 版
      db.prepare(`DELETE FROM versions WHERE section_id=? AND id NOT IN (
        SELECT id FROM versions WHERE section_id=? ORDER BY created_at DESC LIMIT 30)`).run(old.id, old.id)
      // AI 使用台账：带 ai_meta 的快照同步记一条事件
      if (aiMeta) {
        try {
          const meta = JSON.parse(aiMeta)
          db.prepare(`INSERT INTO ai_use_events (id,project_id,section_id,version_id,action,mode,citation_check_json,user_confirmed,occurred_at)
            VALUES (?,?,?,?,?,?,?,?,?)`)
            .run(uid(), old.project_id, old.id, verId, meta.action || '', meta.mode || '',
              meta.citationCheck ? JSON.stringify(meta.citationCheck) : null, 1, t)
        } catch { /* meta 解析失败不阻断保存 */ }
      }
    }
    db.prepare('UPDATE sections SET content=?, word_count=?, updated_at=? WHERE node_id=?').run(b.content || '', wc, t, b.node_id)
    db.prepare('UPDATE projects SET updated_at=? WHERE id=?').run(t, old.project_id)
  })
  tx()
  return NextResponse.json({ ok: true, word_count: wc, snapshotted: shouldSnapshot })
}
