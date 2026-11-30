import { NextRequest, NextResponse } from 'next/server'
import { getDb } from '@/lib/db'
import { formatRef } from '@/lib/citation'
import { buildRevisionNotes } from '@/lib/revisionNotes'
import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } from 'docx'

// /api/export —— Markdown / docx 导出（含引用编号重排 + 参考文献表）
export async function POST(req: NextRequest) {
  const db = getDb()
  const b = await req.json()
  const pid = b.project_id
  if (!pid) return NextResponse.json({ error: 'missing project_id' }, { status: 400 })
  const fmt = b.format || 'markdown'
  const proj = db.prepare('SELECT * FROM projects WHERE id=?').get(pid) as any
  if (!proj) return NextResponse.json({ error: '项目不存在' }, { status: 404 })

  if (fmt === 'revision-notes') {
    const report = buildRevisionNotes(db, pid)
    if (!report) return NextResponse.json({ error: '项目不存在' }, { status: 404 })
    return NextResponse.json({ ...report, ext: 'md', mime: 'text/markdown' })
  }

  // 收集正文章节（按大纲顺序）
  const nodes = db.prepare('SELECT * FROM outline_nodes WHERE project_id=? ORDER BY level, order_no').all(pid) as any[]
  const secs = db.prepare('SELECT * FROM sections WHERE project_id=?').all(pid) as any[]
  const secMap = Object.fromEntries(secs.map(s => [s.node_id, s]))
  // 构建树序（一级按 order，二级挂父节点后）
  const tops = nodes.filter(n => !n.parent_id).sort((a, b2) => a.order_no - b2.order_no)
  const ordered: any[] = []
  const walk = (n: any) => { ordered.push(n); nodes.filter(c => c.parent_id === n.id).sort((a, b2) => a.order_no - b2.order_no).forEach(walk) }
  tops.forEach(walk)

  // 全部正文合并，收集用到的 [作者, 年份] / [n] 引用
  const allText = ordered.map(n => secMap[n.id]?.content || '').join('\n')
  const allRefs = db.prepare('SELECT * FROM "references" WHERE project_id=? ORDER BY created_at').all(pid) as any[]

  // 引用匹配：文本中的 [Authors, Year] → 对应 ref → 编号
  const usedRefs: any[] = []
  const refIndex = new Map<string, number>()
  // 取第一作者的"姓氏"：'Zhang, Wei'→'Zhang'；'张三'→'张三'；'John Smith'→'Smith'
  const surname = (authors: string): string => {
    const first = (authors.split(';')[0] || '').trim()
    if (!first) return ''
    if (/[一-鿿]/.test(first)) return first            // 中文全名
    if (first.includes(',')) return first.split(',')[0].trim()  // 已是 Last, First
    const segs = first.split(/\s+/)
    return segs[segs.length - 1]                        // First Last → Last
  }
  const resolveCite = (raw: string): string => {
    const inner = raw.slice(1, -1).trim()
    // 纯数字编号：按文献库顺序（created_at）解析为对应文献后统一重排
    if (/^\d+([,，]\s*\d+)*$/.test(inner)) {
      const nums = inner.split(/[,，]\s*/).map(Number)
      const parts = nums.map(n => {
        const ref = allRefs[n - 1]
        if (!ref) return `${n}⚠`
        if (!refIndex.has(ref.id)) { usedRefs.push(ref); refIndex.set(ref.id, usedRefs.length) }
        return `${refIndex.get(ref.id)}`
      })
      return `[${parts.join(', ')}]`
    }
    const inYear = inner.match(/(19|20)\d{2}/)?.[0] || ''
    const inName = inner.replace(/(19|20)\d{2}/g, '').replace(/[,，]/g, ' ').trim().split(/\s+/)[0] || ''
    if (!inName && !inYear) return raw
    const nm = inName.toLowerCase()
    const hit = allRefs.find(r => {
      const first = (r.authors || '').split(';')[0].trim()
      const sn = surname(r.authors || '')
      if (!sn || !inName) return false
      // 精确匹配姓氏/全名/全名首词（避免 Chen/Cheng、Li/Lin 前缀串配）
      const nameHit = sn.toLowerCase() === nm || first.toLowerCase() === nm
        || first.toLowerCase().split(/\s+/)[0] === nm
      const yearHit = !inYear || !r.year || r.year === inYear
      return nameHit && yearHit
    })
    if (!hit) return raw + '⚠'  // 未匹配标记
    if (!refIndex.has(hit.id)) { usedRefs.push(hit); refIndex.set(hit.id, usedRefs.length) }
    return `[${refIndex.get(hit.id)}]`
  }
  const processed = ordered.map(n => {
    let content = secMap[n.id]?.content || ''
    content = content.replace(/\[[^\[\]]{1,60}\]/g, (m: string) => { try { return resolveCite(m) } catch { return m } })
    return { node: n, content }
  })

  // ---------- Markdown ----------
  if (fmt === 'markdown') {
    let md = `# ${proj.title}\n\n`
    if (proj.abstract) md += `**摘要**：${proj.abstract}\n\n`
    if (proj.keywords) md += `**关键词**：${proj.keywords}\n\n`
    processed.forEach(({ node, content }) => {
      const h = node.level === 1 ? '##' : '###'
      md += `${h} ${node.title}\n\n${content}\n\n`
    })
    if (usedRefs.length) {
      md += `\n## 参考文献\n\n`
      usedRefs.forEach((r, i) => { md += `[${i + 1}] ${formatRef(r, proj.format_style)}\n` })
    }
    // 引用校验报告
    const warnCount = (md.match(/⚠/g) || []).length
    return NextResponse.json({ content: md, refCount: usedRefs.length, warnings: warnCount, ext: 'md', mime: 'text/markdown' })
  }

  // ---------- docx ----------
  // 格式模板：standard 通用学术 / cn-thesis 中文高校（宋体小四、1.5 倍行距、首行缩进）/ compact 紧凑投稿
  const tpl = b.docx_template || proj.docx_template || 'standard'
  const TPL: Record<string, { font: string; size: number; line: number; indent: number; h1Size: number; h2Size: number }> = {
    standard: { font: 'Times New Roman', size: 24, line: 360, indent: 0, h1Size: 32, h2Size: 28 },          // 12pt, 1.5 倍
    'cn-thesis': { font: '宋体', size: 24, line: 360, indent: 480, h1Size: 32, h2Size: 28 },                 // 小四宋体，首行缩进 2 字符
    compact: { font: 'Times New Roman', size: 21, line: 276, indent: 0, h1Size: 28, h2Size: 24 },            // 10.5pt, 单倍偏紧
  }
  const s = TPL[tpl] || TPL.standard
  const bodyRun = (text: string, extra: Record<string, unknown> = {}) => new TextRun({ text, font: s.font, size: s.size, ...extra })
  const paras: Paragraph[] = []
  paras.push(new Paragraph({ children: [new TextRun({ text: proj.title, bold: true, size: s.h1Size + 8, font: s.font })], heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER, spacing: { after: 240 } }))
  if (proj.abstract) {
    paras.push(new Paragraph({ children: [bodyRun(`摘要：${proj.abstract}`, { bold: true })], spacing: { after: 120 } }))
  }
  if (proj.keywords) {
    paras.push(new Paragraph({ children: [bodyRun(`关键词：${proj.keywords}`, { bold: true })], spacing: { after: 240 } }))
  }
  processed.forEach(({ node, content }) => {
    paras.push(new Paragraph({ children: [new TextRun({ text: node.title, bold: true, size: node.level === 1 ? s.h1Size : s.h2Size, font: s.font })], heading: node.level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2, spacing: { before: 200, after: 120 } }))
    content.split('\n').filter(Boolean).forEach((line: string) => {
      paras.push(new Paragraph({ children: [bodyRun(line.replace(/⚠/g, ''))], spacing: { line: s.line }, indent: s.indent ? { firstLine: s.indent } : undefined }))
    })
  })
  if (usedRefs.length) {
    paras.push(new Paragraph({ children: [new TextRun({ text: '参考文献', bold: true, size: s.h1Size, font: s.font })], heading: HeadingLevel.HEADING_1, spacing: { before: 240 } }))
    usedRefs.forEach((r, i) => {
      paras.push(new Paragraph({ children: [bodyRun(`[${i + 1}] ${formatRef(r, proj.format_style)}`.replace(/<[^>]+>/g, ''))], spacing: { after: 80 } }))
    })
  }
  const doc = new Document({ sections: [{ children: paras }] })
  const buf = await Packer.toBuffer(doc)
  const base64 = buf.toString('base64')
  const processedWarn = (processed.map(p => p.content).join('\n').match(/⚠/g) || []).length
  return NextResponse.json({ content: base64, refCount: usedRefs.length, warnings: processedWarn, ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
}
