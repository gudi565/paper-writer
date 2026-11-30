import { NextRequest, NextResponse } from 'next/server'
import { getDb, uid, now } from '@/lib/db'
import { diffLines, diffStats } from '@/lib/diff'

// /api/versions —— 版本历史 / diff / 回滚
export async function GET(req: NextRequest) {
  const db = getDb()
  const sp = req.nextUrl.searchParams
  const sectionId = sp.get('section_id')
  const projectId = sp.get('project_id')
  if (sectionId) {
    const rows = db.prepare('SELECT id, word_count, reason, ai_meta, created_at FROM versions WHERE section_id=? ORDER BY created_at DESC LIMIT 50').all(sectionId)
    // diff 参数
    const a = sp.get('diff_a'), b = sp.get('diff_b')
    if (a && b) {
      const va = db.prepare('SELECT content FROM versions WHERE id=?').get(a) as any
      const vb = db.prepare('SELECT content FROM versions WHERE id=?').get(b) as any
      if (va && vb) {
        const ops = diffLines(va.content, vb.content)
        return NextResponse.json({ ops, stats: diffStats(ops) })
      }
    }
    return NextResponse.json(rows)
  }
  if (projectId) {
    return NextResponse.json(db.prepare(`SELECT v.id, v.section_id, v.word_count, v.reason, v.ai_meta, v.created_at, n.title
      FROM versions v JOIN sections s ON v.section_id=s.id JOIN outline_nodes n ON s.node_id=n.id
      WHERE v.project_id=? ORDER BY v.created_at DESC LIMIT 100`).all(projectId))
  }
  return NextResponse.json({ error: 'missing param' }, { status: 400 })
}

// 回滚
export async function POST(req: NextRequest) {
  const db = getDb()
  const b = await req.json()
  if (!b.version_id) return NextResponse.json({ error: 'missing version_id' }, { status: 400 })
  const v = db.prepare('SELECT * FROM versions WHERE id=?').get(b.version_id) as any
  if (!v) return NextResponse.json({ error: '版本不存在' }, { status: 404 })
  const sec = db.prepare('SELECT * FROM sections WHERE id=?').get(v.section_id) as any
  const t = now()
  const tx = db.transaction(() => {
    // 回滚前先快照当前
    if (sec.content.trim()) {
      db.prepare('INSERT INTO versions (id,project_id,section_id,content,word_count,reason,created_at) VALUES (?,?,?,?,?,?,?)')
        .run(uid(), sec.project_id, sec.id, sec.content, sec.word_count, 'pre-rollback', t)
    }
    db.prepare('UPDATE sections SET content=?, word_count=?, updated_at=? WHERE id=?').run(v.content, v.word_count, t, sec.id)
    db.prepare('DELETE FROM versions WHERE id=?').run(b.version_id)
  })
  tx()
  return NextResponse.json({ ok: true })
}

// 手动快照
export async function PUT(req: NextRequest) {
  const db = getDb()
  const b = await req.json()
  if (!b.section_id) return NextResponse.json({ error: 'missing section_id' }, { status: 400 })
  const aiMeta = b.ai_meta
    ? (typeof b.ai_meta === 'string' ? b.ai_meta : JSON.stringify(b.ai_meta))
    : null
  const sec = db.prepare('SELECT * FROM sections WHERE id=?').get(b.section_id) as any
  if (!sec) return NextResponse.json({ error: 'section 不存在' }, { status: 404 })
  db.prepare('INSERT INTO versions (id,project_id,section_id,content,word_count,reason,ai_meta,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(uid(), sec.project_id, sec.id, sec.content, sec.word_count, b.reason || 'manual', aiMeta, now())
  return NextResponse.json({ ok: true }, { status: 201 })
}
