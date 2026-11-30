import { NextRequest, NextResponse } from 'next/server'
import { getDb, uid, now } from '@/lib/db'
import { applyTemplate } from '@/lib/templates'

// /api/projects CRUD
export async function GET() {
  const db = getDb()
  const rows = db.prepare('SELECT * FROM projects WHERE archived=0 ORDER BY updated_at DESC').all()
  return NextResponse.json(rows)
}

export async function POST(req: NextRequest) {
  const db = getDb()
  const b = await req.json()
  if (!b.title?.trim()) return NextResponse.json({ error: '题目必填' }, { status: 400 })
  const id = uid(), t = now()
  // 按语言自动选引用格式：题目/学科含中文 → GB/T 7714，否则 APA（用户可后续手动覆盖）
  const zh = /[一-鿿]/.test(`${b.title || ''}${b.discipline || ''}`)
  db.prepare(`INSERT INTO projects (id,title,type,discipline,requirements,deadline,advisor,format_style,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(id, b.title.trim(), b.type || 'course', b.discipline || '', b.requirements || '', b.deadline || '', b.advisor || '', b.format_style || (zh ? 'gbt7714' : 'apa'), t, t)
  // 5 分钟上手：自动套用类型模板生成大纲（含每节写作要求），减少空白页决策负担；用户可在大纲页自由改
  if (b.auto_outline !== false) {
    const tplType = ['course', 'thesis', 'journal', 'report'].includes(b.type) ? b.type : 'course'
    try {
      const tx = db.transaction(() => applyTemplate(db, uid, id, tplType, t))
      tx()
    } catch { /* 模板生成失败不阻断项目创建 */ }
  }
  return NextResponse.json({ id }, { status: 201 })
}

export async function PUT(req: NextRequest) {
  const db = getDb()
  const b = await req.json()
  if (!b.id) return NextResponse.json({ error: 'missing id' }, { status: 400 })
  const fields = ['title', 'type', 'discipline', 'requirements', 'deadline', 'advisor', 'format_style', 'abstract', 'keywords', 'archived', 'docx_template']
  const sets: string[] = [], vals: (string | number)[] = []
  fields.forEach(f => { if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]) } })
  if (!sets.length) return NextResponse.json({ error: '无更新字段' }, { status: 400 })
  sets.push('updated_at=?'); vals.push(now()); vals.push(b.id)
  db.prepare(`UPDATE projects SET ${sets.join(',')} WHERE id=?`).run(...vals)
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest) {
  const db = getDb()
  const id = req.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'missing id' }, { status: 400 })
  db.prepare('DELETE FROM projects WHERE id=?').run(id)
  return NextResponse.json({ ok: true })
}
