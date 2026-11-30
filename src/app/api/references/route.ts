import { NextRequest, NextResponse } from 'next/server'
import { getDb, uid, now } from '@/lib/db'
import { fetchByDoi, parseBibtex, parseRis, ParsedRef } from '@/lib/importers'
import { formatRef } from '@/lib/citation'
import { extractPdfHints, PdfHints } from '@/lib/pdfmeta'

// /api/references?project_id=xx  GET 列表 / POST 新增（含批量导入）/ PUT / DELETE
export async function GET(req: NextRequest) {
  const db = getDb()
  const pid = req.nextUrl.searchParams.get('project_id')
  if (!pid) return NextResponse.json({ error: 'missing project_id' }, { status: 400 })
  const style = req.nextUrl.searchParams.get('style') || 'gbt7714'
  const rows = db.prepare('SELECT * FROM "references" WHERE project_id=? ORDER BY created_at DESC').all(pid) as any[]
  const withFormatted = rows.map(r => ({ ...r, formatted: formatRef(r, style) }))
  return NextResponse.json(withFormatted)
}

export async function POST(req: NextRequest) {
  const db = getDb()
  const b = await req.json()
  const pid = b.project_id
  if (!pid) return NextResponse.json({ error: 'missing project_id' }, { status: 400 })

  let parsedList: ParsedRef[] = []
  let pdfHints: PdfHints | null = null
  if (b.mode === 'pdf') {
    if (!b.pdf_base64) return NextResponse.json({ error: '缺少 PDF 数据' }, { status: 400 })
    if (typeof b.pdf_base64 !== 'string' || b.pdf_base64.length > 30_000_000) return NextResponse.json({ error: 'PDF 过大（上限约 20MB）' }, { status: 400 })
    const buf = Buffer.from(b.pdf_base64, 'base64')
    if (buf.subarray(0, 5).toString() !== '%PDF-') return NextResponse.json({ error: '不是有效的 PDF 文件' }, { status: 400 })
    const hints = await extractPdfHints(buf)
    if (hints.doi) {
      try {
        // DOI 命中 Crossref：可信源，直接入库
        parsedList = [await fetchByDoi(hints.doi)]
      } catch {
        pdfHints = hints  // Crossref 查询失败（离线/DOI 不存在）→ 降级为人工确认
      }
    } else {
      pdfHints = hints   // 无 DOI：返回猜测，由用户在表单里确认，不静默入库
    }
    if (pdfHints) {
      return NextResponse.json({ needConfirm: true, hints: pdfHints }, { status: 200 })
    }
  } else if (b.mode === 'doi') {
    if (!b.doi?.trim()) return NextResponse.json({ error: 'DOI 必填' }, { status: 400 })
    parsedList = [await fetchByDoi(b.doi)]
  } else if (b.mode === 'bibtex') {
    parsedList = parseBibtex(b.raw || '')
  } else if (b.mode === 'ris') {
    parsedList = parseRis(b.raw || '')
  } else {
    // 手工
    parsedList = [{ title: b.title || '', authors: b.authors || '', year: b.year || '', venue: b.venue || '', doi: b.doi || '', url: b.url || '', type: b.type || 'article', source: 'manual' }]
  }
  parsedList = parsedList.filter(r => r.title?.trim())
  if (!parsedList.length) return NextResponse.json({ error: '未解析出有效文献（需要标题）' }, { status: 400 })

  const insert = db.prepare(`INSERT INTO "references" (id,project_id,title,authors,year,venue,doi,url,type,tags,group_name,notes,abstract,source,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
  const tnow = new Date().toISOString()
  const ids: string[] = []
  let inserted = 0
  const tx = db.transaction(() => {
    for (const r of parsedList) {
      // DOI 去重
      if (r.doi) {
        const dup = db.prepare('SELECT id FROM "references" WHERE project_id=? AND doi=?').get(pid, r.doi)
        if (dup) { ids.push((dup as any).id); continue }
      }
      const id = uid()
      insert.run(id, pid, r.title, r.authors, r.year, r.venue, r.doi, r.url, r.type, b.tags || '', b.group_name || '', '', r.abstract || '', r.source, tnow)
      ids.push(id)
      inserted++
    }
  })
  tx()
  return NextResponse.json({ ids, count: inserted, parsed: parsedList.length }, { status: 201 })
}

export async function PUT(req: NextRequest) {
  const db = getDb()
  const b = await req.json()
  if (!b.id) return NextResponse.json({ error: 'missing id' }, { status: 400 })
  const fields = ['title', 'authors', 'year', 'venue', 'doi', 'url', 'type', 'tags', 'group_name', 'notes', 'abstract']
  const sets: string[] = [], vals: any[] = []
  fields.forEach(f => { if (b[f] !== undefined) { sets.push(`${f}=?`); vals.push(b[f]) } })
  if (sets.length) {
    vals.push(b.id)
    db.prepare(`UPDATE "references" SET ${sets.join(',')} WHERE id=?`).run(...vals)
  }
  return NextResponse.json({ ok: true })
}

export async function DELETE(req: NextRequest) {
  const db = getDb()
  const id = req.nextUrl.searchParams.get('id')
  if (!id) return NextResponse.json({ error: 'missing id' }, { status: 400 })
  db.prepare('DELETE FROM "references" WHERE id=?').run(id)
  return NextResponse.json({ ok: true })
}
