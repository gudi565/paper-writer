// 引用格式化引擎：APA / GB/T 7714 / MLA / Chicago
// 输入统一为 references 表行对象，输出字符串

export interface RefRow {
  id: string
  title: string
  authors: string       // 分号分隔 "张三; 李四; Wang, J.; Smith, A. B."
  year: string
  venue: string         // 期刊/出版社/会议
  doi: string
  url: string
  type: string          // article | book | chapter | conference | thesis | web
}

function splitAuthors(a: string): string[] {
  return (a || '').split(/[;；]/).map(s => s.trim()).filter(Boolean)
}

// 判断是否中文作者名（含汉字）
const isZh = (s: string) => /[一-鿿]/.test(s)

// ---------- GB/T 7714-2015 ----------
// 作者. 题名[J]. 刊名, 年, 卷(期): 页码. —— MVP 不存卷期页，输出能确定的部分
function fmtGBT(r: RefRow): string {
  const auths = splitAuthors(r.authors)
  let authorStr = ''
  if (!auths.length) authorStr = '佚名'
  else if (auths.length <= 3) authorStr = auths.join(', ')
  else authorStr = `${auths.slice(0, 3).join(', ')} 等`
  const typeMark: Record<string, string> = { article: '[J]', book: '[M]', chapter: '[M]', conference: '[C]', thesis: '[D]', web: '[EB/OL]' }
  const tm = typeMark[r.type] || '[Z]'
  const parts = [`${authorStr}. ${r.title}${tm}.`]
  if (r.venue) parts.push(`${r.venue}`)
  if (r.year) parts.push(`${r.year}.`)
  if (r.doi) parts.push(`DOI:${r.doi}.`)
  else if (r.url) parts.push(`${r.url}.`)
  return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
}

// ---------- APA 7th ----------
// Author, A. A., & Author, B. B. (Year). Title. Venue. DOI
function apaAuthor(a: string, i: number, all: string[]): string {
  // 已是 "Wang, J." 形式保留；"张三" 保留；"John Smith" → "Smith, J."
  if (a.includes(',') || isZh(a)) return a
  const segs = a.trim().split(/\s+/)
  if (segs.length === 1) return a
  const last = segs[segs.length - 1]
  const initials = segs.slice(0, -1).map(s => s[0].toUpperCase() + '.').join(' ')
  return `${last}, ${initials}`
}
function fmtAPA(r: RefRow): string {
  const auths = splitAuthors(r.authors).map((a, i, all) => apaAuthor(a, i, all))
  let authorStr: string
  if (!auths.length) authorStr = ''
  else if (auths.length === 1) authorStr = auths[0]
  else if (auths.length <= 20) authorStr = auths.slice(0, -1).join(', ') + ', & ' + auths[auths.length - 1]
  else authorStr = auths.slice(0, 19).join(', ') + ', ... ' + auths[auths.length - 1]
  const year = r.year ? `(${r.year}).` : '(n.d.).'
  const parts = [authorStr, year, `${r.title}.`]
  if (r.venue) {
    const it = r.type === 'article' || r.type === 'conference' ? `${r.venue}.` : `<i>${r.venue}</i>.`
    parts.push(it)
  }
  if (r.doi) parts.push(`https://doi.org/${r.doi}`)
  else if (r.url) parts.push(r.url)
  return parts.filter(Boolean).join(' ')
}

// ---------- MLA 9th ----------
// Author. "Title." Venue, Year, url.
function fmtMLA(r: RefRow): string {
  const auths = splitAuthors(r.authors)
  const authorStr = auths.length > 2 ? `${auths[0]} et al.` : auths.join(', ')
  const title = r.type === 'article' || r.type === 'conference' ? `"${r.title}."` : `<i>${r.title}</i>.`
  const parts = [authorStr ? authorStr + '.' : '', title]
  if (r.venue) parts.push(`${r.venue},`)
  if (r.year) parts.push(`${r.year},`)
  if (r.doi) parts.push(`https://doi.org/${r.doi}.`)
  else if (r.url) parts.push(`${r.url}.`)
  return parts.filter(Boolean).join(' ')
}

// ---------- Chicago（notes-bibliography 简化版） ----------
// Author. "Title." Venue (Year). url.
function fmtChicago(r: RefRow): string {
  const auths = splitAuthors(r.authors).map(a => a.includes(',') || isZh(a) ? a : a)
  let authorStr = ''
  if (auths.length === 1) authorStr = auths[0] + '.'
  else if (auths.length > 1) authorStr = auths.slice(0, -1).join(', ') + ', and ' + auths[auths.length - 1] + '.'
  const title = r.type === 'article' || r.type === 'conference' ? `"${r.title}."` : `<i>${r.title}</i>.`
  const parts = [authorStr, title]
  if (r.venue && r.year) parts.push(`${r.venue} (${r.year}).`)
  else if (r.venue) parts.push(`${r.venue}.`)
  else if (r.year) parts.push(`${r.year}.`)
  if (r.doi) parts.push(`https://doi.org/${r.doi}.`)
  else if (r.url) parts.push(`${r.url}.`)
  return parts.filter(Boolean).join(' ')
}

// ---------- Harvard（author-date，Cite Them Right 风格） ----------
// Author, A.A. and Author, B.B. (Year) 'Title', Journal, Available at: DOI (Accessed: n.d.).
function fmtHarvard(r: RefRow): string {
  const auths = splitAuthors(r.authors).map(a => {
    if (a.includes(',') || isZh(a)) return a
    const segs = a.trim().split(/\s+/)
    if (segs.length === 1) return a
    const last = segs[segs.length - 1]
    const initials = segs.slice(0, -1).map(s => s[0].toUpperCase() + '.').join('')
    return `${last}, ${initials}`
  })
  let authorStr = ''
  if (auths.length === 1) authorStr = auths[0]
  else if (auths.length > 1) authorStr = auths.slice(0, -1).join(', ') + ' and ' + auths[auths.length - 1]
  const year = r.year ? `(${r.year})` : '(n.d.)'
  const title = r.type === 'article' || r.type === 'conference' ? `'${r.title}',` : `${r.title},`
  const parts = [authorStr, year, title]
  if (r.venue) parts.push(r.type === 'article' ? `${r.venue},` : `${r.venue},`)
  if (r.doi) parts.push(`Available at: https://doi.org/${r.doi}.`)
  else if (r.url) parts.push(`Available at: ${r.url}.`)
  return parts.filter(Boolean).join(' ')
}

export function formatRef(r: RefRow, style: string): string {
  switch (style) {
    case 'apa': return fmtAPA(r)
    case 'mla': return fmtMLA(r)
    case 'chicago': return fmtChicago(r)
    case 'harvard': return fmtHarvard(r)
    case 'gbt7714':
    default: return fmtGBT(r)
  }
}

export const STYLE_NAMES: Record<string, string> = {
  gbt7714: 'GB/T 7714', apa: 'APA 7', mla: 'MLA 9', chicago: 'Chicago', harvard: 'Harvard',
}
