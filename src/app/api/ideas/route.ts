import { NextRequest, NextResponse } from 'next/server'
import { getDb, uid, now } from '@/lib/db'

// /api/ideas —— 构思区六栏看板 + /api/comments 导师意见 + /api/snippets 片段
// 合并到一个文件减少样板（MVP）
export async function GET(req: NextRequest) {
  const db = getDb()
  const sp = req.nextUrl.searchParams
  const pid = sp.get('project_id')
  const kind = sp.get('kind') || 'ideas'
  if (!pid) return NextResponse.json({ error: 'missing project_id' }, { status: 400 })
  if (kind === 'ideas') return NextResponse.json(db.prepare('SELECT * FROM ideas WHERE project_id=? ORDER BY column, order_no').all(pid))
  if (kind === 'comments') return NextResponse.json(db.prepare('SELECT * FROM comments WHERE project_id=? ORDER BY created_at DESC').all(pid))
  if (kind === 'snippets') {
    if (sp.get('ref_id')) return NextResponse.json(db.prepare('SELECT * FROM snippets WHERE ref_id=?').all(sp.get('ref_id')))
    return NextResponse.json(db.prepare('SELECT * FROM snippets WHERE project_id=?').all(pid))
  }
  return NextResponse.json({ error: 'unknown kind' }, { status: 400 })
}

export async function POST(req: NextRequest) {
  const db = getDb()
  const b = await req.json()
  if (!b.project_id) return NextResponse.json({ error: 'missing project_id' }, { status: 400 })
  if (b.kind === 'ideas') {
    const max = (db.prepare('SELECT COALESCE(MAX(order_no),-1) m FROM ideas WHERE project_id=? AND column=?').get(b.project_id, b.column) as any).m
    const id = uid()
    db.prepare('INSERT INTO ideas (id,project_id,column,content,order_no,created_at) VALUES (?,?,?,?,?,?)')
      .run(id, b.project_id, b.column || 'background', b.content || '', max + 1, now())
    return NextResponse.json({ id }, { status: 201 })
  }
  if (b.kind === 'comments') {
    const id = uid()
    db.prepare('INSERT INTO comments (id,project_id,section_id,text,created_at) VALUES (?,?,?,?,?)')
      .run(id, b.project_id, b.section_id || null, b.text || '', now())
    return NextResponse.json({ id }, { status: 201 })
  }
  if (b.kind === 'snippets') {
    const id = uid()
    db.prepare('INSERT INTO snippets (id,ref_id,project_id,text,page,note,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(id, b.ref_id, b.project_id, b.text || '', b.page || '', b.note || '', now())
    return NextResponse.json({ id }, { status: 201 })
  }
  return NextResponse.json({ error: 'unknown kind' }, { status: 400 })
}

export async function PUT(req: NextRequest) {
  const db = getDb()
  const b = await req.json()
  if (!b.id) return NextResponse.json({ error: 'missing id' }, { status: 400 })
  if (b.kind === 'ideas') {
    db.prepare('UPDATE ideas SET content=?, column=? WHERE id=?').run(b.content ?? '', b.column ?? 'background', b.id)
  } else if (b.kind === 'comments') {
    if (b.status) {
      db.prepare('UPDATE comments SET status=?, reply=?, resolved_at=? WHERE id=?')
        .run(b.status, b.reply || '', b.status === 'resolved' ? now() : null, b.id)
    } else {
      db.prepare('UPDATE comments SET text=? WHERE id=?').run(b.text ?? '', b.id)
    }
  } else if (b.kind === 'snippets') {
    db.prepare('UPDATE snippets SET text=?, page=?, note=? WHERE id=?').run(b.text ?? '', b.page ?? '', b.note ?? '', b.id)
  }
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest) {
  const db = getDb()
  const id = req.nextUrl.searchParams.get('id')
  const kind = req.nextUrl.searchParams.get('kind')
  if (!id) return NextResponse.json({ error: 'missing id' }, { status: 400 })
  if (kind === 'ideas') db.prepare('DELETE FROM ideas WHERE id=?').run(id)
  else if (kind === 'comments') db.prepare('DELETE FROM comments WHERE id=?').run(id)
  else if (kind === 'snippets') db.prepare('DELETE FROM snippets WHERE id=?').run(id)
  return NextResponse.json({ ok: true })
}
