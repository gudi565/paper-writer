// 文献导入器：Crossref(DOI) / BibTeX / RIS / 纯URL
// 全部服务端使用；产出统一对象供 references 表插入

export interface ParsedRef {
  title: string
  authors: string       // 分号分隔
  year: string
  venue: string
  doi: string
  url: string
  type: string
  abstract?: string
  source: string
}

// ---------- Crossref DOI ----------
interface CrossrefMsg {
  title?: string[]
  author?: { given?: string; family?: string; name?: string }[]
  issued?: { 'date-parts'?: number[][] }
  'container-title'?: string[]
  DOI?: string
  URL?: string
  type?: string
  abstract?: string
}
export async function fetchByDoi(doi: string): Promise<ParsedRef> {
  const clean = doi.trim().replace(/^https?:\/\/doi\.org\//i, '').replace(/^doi:/i, '')
  const resp = await fetch(`https://api.crossref.org/works/${encodeURIComponent(clean)}`, {
    headers: { 'User-Agent': 'PaperTill/0.1 (mailto:local@paper.till)' },
    signal: AbortSignal.timeout(15000),
  })
  if (!resp.ok) throw new Error(`Crossref ${resp.status}：DOI 不存在或网络问题`)
  const j = await resp.json()
  const m: CrossrefMsg = j.message || {}
  const authors = (m.author || []).map(a => a.name || [a.family, a.given].filter(Boolean).join(', ')).filter(Boolean).join('; ')
  const year = String(m.issued?.['date-parts']?.[0]?.[0] || '')
  const typeMap: Record<string, string> = {
    'journal-article': 'article', 'book': 'book', 'book-chapter': 'chapter',
    'proceedings-article': 'conference', 'report': 'report', 'dissertation': 'thesis', 'posted-content': 'web',
  }
  return {
    title: (m.title?.[0] || '').replace(/<[^>]+>/g, ''),
    authors, year,
    venue: (m['container-title']?.[0] || '').replace(/<[^>]+>/g, ''),
    doi: m.DOI || clean,
    url: m.URL || '',
    type: typeMap[m.type || ''] || 'article',
    abstract: m.abstract ? m.abstract.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1000) : '',
    source: 'crossref',
  }
}

// ---------- BibTeX ----------
export function parseBibtex(src: string): ParsedRef[] {
  const out: ParsedRef[] = []
  const re = /@(\w+)\s*\{[\s\S]*?(?=@\w+\s*\{|\s*$)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) {
    const entryType = m[1].toLowerCase()
    // m[0] 是整个 entry（含 "@type{"），body = 去掉头部后的字段区；跳过 citekey（首个逗号前）
    let body = m[0].slice(m[0].indexOf('{') + 1)
    const firstComma = body.indexOf(',')
    if (firstComma > 0) body = body.slice(firstComma + 1)
    const fields: Record<string, string> = {}
    // 手工扫描字段：key = value，value 可为 {...}（内含逗号/嵌套一层）、"..." 或裸值
    let pos = 0
    while (pos < body.length) {
      const km = body.slice(pos).match(/^[\s\n,]*([A-Za-z]+)\s*=\s*/)
      if (!km) break
      pos += km[0].length
      let val = ''
      if (body[pos] === '{') {
        // 平衡花括号扫描
        let depth = 1, end = pos + 1
        while (end < body.length && depth > 0) { if (body[end] === '{') depth++; else if (body[end] === '}') depth--; end++ }
        val = body.slice(pos + 1, end - 1); pos = end
      } else if (body[pos] === '"') {
        const end = body.indexOf('"', pos + 1)
        val = body.slice(pos + 1, end > 0 ? end : body.length); pos = end > 0 ? end + 1 : body.length
      } else {
        const end = body.indexOf(',', pos)
        val = body.slice(pos, end > 0 ? end : body.length); pos = end > 0 ? end : body.length
      }
      fields[km[1].toLowerCase()] = val.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim()
    }
    const authors = (fields.author || fields.editor || '')
      .split(/\s+and\s+/i).map(cleanLatex).filter(Boolean).join('; ')
    const typeMap: Record<string, string> = { article: 'article', book: 'book', inbook: 'chapter', incollection: 'chapter', inproceedings: 'conference', phdthesis: 'thesis', mastersthesis: 'thesis', techreport: 'report', misc: 'web', online: 'web' }
    if (!fields.title) continue
    out.push({
      title: cleanLatex(fields.title),
      authors,
      year: fields.year || '',
      venue: cleanLatex(fields.journal || fields.booktitle || fields.publisher || ''),
      doi: (fields.doi || '').replace(/^https?:\/\/doi\.org\//i, ''),
      url: fields.url || '',
      type: typeMap[entryType] || 'article',
      source: 'bibtex',
    })
  }
  return out
}
function cleanLatex(s: string): string {
  return s.replace(/\\[a-zA-Z]+\{([^}]*)\}/g, '$1').replace(/[{}\\]/g, '').trim()
}

// ---------- RIS ----------
export function parseRis(src: string): ParsedRef[] {
  const records = src.split(/TY\s*-\s*/).slice(1)
  return records.map(rec => {
    const fields: Record<string, string[]> = {}
    rec.split(/\r?\n/).forEach(line => {
      const m = line.match(/^([A-Z][A-Z0-9])\s*-\s*(.*)$/)
      if (m) (fields[m[1]] = fields[m[1]] || []).push(m[2].trim())
    })
    const typeMap: Record<string, string> = { JOUR: 'article', BOOK: 'book', CHAP: 'chapter', CONF: 'conference', THES: 'thesis' }
    return {
      title: (fields.TI?.[0] || fields.T1?.[0] || ''),
      authors: (fields.AU || fields.A1 || []).join('; '),
      year: (fields.PY?.[0] || fields.Y1?.[0] || '').slice(0, 4),
      venue: fields.JO?.[0] || fields.JF?.[0] || fields.T2?.[0] || fields.PB?.[0] || '',
      doi: (fields.DO?.[0] || '').replace(/^https?:\/\/doi\.org\//i, ''),
      url: fields.UR?.[0] || '',
      type: typeMap[fields.TY?.[0] || ''] || 'article',
      source: 'ris',
    }
  }).filter(r => r.title)
}
