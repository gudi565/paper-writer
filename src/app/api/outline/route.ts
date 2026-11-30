import { NextRequest, NextResponse } from 'next/server'
import { getDb, uid, now } from '@/lib/db'
import { applyTemplate } from '@/lib/templates'

// 大纲 + 章节：/api/outline
// GET ?project_id → 树 + 各节正文统计
// POST {project_id, mode:'template'|'ai'|'manual', ...} 生成/添加节点
// PUT 移动/编辑节点
// DELETE 删节点（保留 section 可恢复→MVP 直接级联删）

interface NodeRow { id: string; project_id: string; parent_id: string | null; title: string; level: number; order_no: number; requirements: string; notes: string; ref_ids: string; created_at: string; updated_at: string }

export async function GET(req: NextRequest) {
  const db = getDb()
  const pid = req.nextUrl.searchParams.get('project_id')
  if (!pid) return NextResponse.json({ error: 'missing project_id' }, { status: 400 })
  const nodes = db.prepare('SELECT * FROM outline_nodes WHERE project_id=? ORDER BY level, order_no').all(pid) as NodeRow[]
  const sections = db.prepare('SELECT node_id, word_count, updated_at FROM sections WHERE project_id=?').all(pid) as { node_id: string; word_count: number; updated_at: string }[]
  const secMap = Object.fromEntries(sections.map(s => [s.node_id, s]))
  return NextResponse.json(nodes.map(n => ({ ...n, word_count: secMap[n.id]?.word_count ?? 0 })))
}

export async function POST(req: NextRequest) {
  const db = getDb()
  const b = await req.json()
  const pid = b.project_id
  if (!pid) return NextResponse.json({ error: 'missing project_id' }, { status: 400 })
  const t = now()

  if (b.mode === 'template') {
    // 清空旧大纲重建（确认由前端负责）
    const tx = db.transaction(() => applyTemplate(db, uid, pid, b.paperType || 'course', t))
    const count = tx()
    return NextResponse.json({ ok: true, count }, { status: 201 })
  }

  // manual / ai 添加单节点
  const parentId = b.parent_id || null
  const level = b.level || (parentId ? 2 : 1)
  const maxOrder = (db.prepare('SELECT COALESCE(MAX(order_no),-1) m FROM outline_nodes WHERE project_id=? AND parent_id IS ?').get(pid, parentId) as any).m
  const id = uid()
  db.prepare(`INSERT INTO outline_nodes (id,project_id,parent_id,title,level,order_no,requirements,notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(id, pid, parentId, b.title || '新章节', level, maxOrder + 1, b.requirements || '', b.notes || '', t, t)
  db.prepare(`INSERT OR IGNORE INTO sections (id,project_id,node_id,content,word_count,updated_at) VALUES (?,?,?,?,?,?)`).run(uid(), pid, id, '', 0, t)
  return NextResponse.json({ id }, { status: 201 })
}

export async function PUT(req: NextRequest) {
  const db = getDb()
  const b = await req.json()
  // reorder: 拖拽排序——同 parent 内按 ordered_ids 批量写 order_no（不带单节点 id）
  if (b.action === 'reorder') {
    const pid = b.project_id
    const ids: string[] = Array.isArray(b.ordered_ids) ? b.ordered_ids : []
    if (!pid || !ids.length) return NextResponse.json({ error: 'missing project_id / ordered_ids' }, { status: 400 })
    // 校验：所有节点属于该项目且父节点一致（防跨级/跨项目错位）
    const ph = ids.map(() => '?').join(',')
    const rows = db.prepare(`SELECT id, parent_id FROM outline_nodes WHERE project_id=? AND id IN (${ph})`).all(pid, ...ids) as { id: string; parent_id: string | null }[]
    if (rows.length !== ids.length) return NextResponse.json({ error: '存在不属于该项目的节点' }, { status: 400 })
    const parentId = rows[0].parent_id
    if (rows.some(r => r.parent_id !== parentId)) return NextResponse.json({ error: '只能同级内排序' }, { status: 400 })
    const t = now()
    const upd = db.prepare('UPDATE outline_nodes SET order_no=?, updated_at=? WHERE id=?')
    const tx = db.transaction(() => ids.forEach((nid, i) => upd.run(i, t, nid)))
    tx()
    return NextResponse.json({ ok: true, count: ids.length })
  }
  if (!b.id) return NextResponse.json({ error: 'missing id' }, { status: 400 })
  // move: up/down 在同 parent 内换 order_no
  if (b.action === 'move') {
    const node = db.prepare('SELECT * FROM outline_nodes WHERE id=?').get(b.id) as NodeRow | undefined
    if (!node) return NextResponse.json({ error: '节点不存在' }, { status: 404 })
    const dir = b.direction === 'up' ? -1 : 1
    const sib = db.prepare('SELECT * FROM outline_nodes WHERE project_id=? AND parent_id IS ? AND order_no=?')
      .get(node.project_id, node.parent_id, node.order_no + dir) as NodeRow | undefined
    if (!sib) return NextResponse.json({ ok: true, moved: false })
    const t = now()
    const tx = db.transaction(() => {
      db.prepare('UPDATE outline_nodes SET order_no=?, updated_at=? WHERE id=?').run(sib.order_no, t, node.id)
      db.prepare('UPDATE outline_nodes SET order_no=?, updated_at=? WHERE id=?').run(node.order_no, t, sib.id)
    })
    tx()
    return NextResponse.json({ ok: true, moved: true })
  }
  // 普通编辑
  const fields = ['title', 'requirements', 'notes', 'ref_ids']
  const sets: string[] = [], vals: any[] = []
  fields.forEach(f => { if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(f === 'ref_ids' && typeof b[f] !== 'string' ? JSON.stringify(b[f]) : b[f]) } })
  if (sets.length) { sets.push('updated_at=?'); vals.push(now()); vals.push(b.id); db.prepare(`UPDATE outline_nodes SET ${sets.join(',')} WHERE id=?`).run(...vals) }
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest) {
  const db = getDb()
  const id = req.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'missing id' }, { status: 400 })
  const tx = db.transaction(() => {
    // 收集子树
    const all = db.prepare('SELECT id, parent_id FROM outline_nodes').all() as { id: string; parent_id: string | null }[]
    const toDelete = [id]
    let grew = true
    while (grew) {
      grew = false
      for (const n of all) if (n.parent_id && toDelete.includes(n.parent_id) && !toDelete.includes(n.id)) { toDelete.push(n.id); grew = true }
    }
    toDelete.forEach(nid => {
      db.prepare('DELETE FROM sections WHERE node_id=?').run(nid)
      db.prepare('DELETE FROM outline_nodes WHERE id=?').run(nid)
    })
  })
  tx()
  return NextResponse.json({ ok: true })
}
