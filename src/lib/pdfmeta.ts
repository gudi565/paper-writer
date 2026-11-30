// PDF 文献解析：提取文本 → 识别 DOI / arXiv / 标题等元数据线索
// 原则：识别到 DOI 走 Crossref 精确入库；识别不到只做"猜测 + 人工确认"，绝不静默入库

import { PDFParse } from 'pdf-parse'

export interface PdfHints {  doi: string
  arxiv: string
  titleGuess: string
  yearGuess: string
  authorsGuess: string
  firstPageText: string   // 供前端预览确认
}

const DOI_RE = /\b(10\.\d{4,9}\/[^\s"'<>)\]，。；]+)/gi
const ARXIV_RE = /(?:arxiv:?\s*|arxiv\.org\/(?:abs|pdf)\/)(\d{4}\.\d{4,5}(?:v\d+)?)/i
// 期刊论文首页常见 "Title\nAuthors\nAffiliation/Abstract" 结构：取前 40 行分析
const YEAR_RE = /\b(19[89]\d|20[0-2]\d)\b/g

export async function extractPdfHints(buf: Buffer): Promise<PdfHints> {
  const parser = new PDFParse({ data: new Uint8Array(buf) })
  try {
    const result = await parser.getText({ first: 3 }) // 只取前 3 页，够识别且省内存
    const raw = result.text || ''
    // 归一化：getText 的行分隔可能是 \t 或 \n，页分隔符为 "-- n of m --"
    const text = raw.replace(/\t/g, '\n').replace(/\n?-- \d+ of \d+ --\n?/g, '\n')
    const head = text.slice(0, 6000)

    // DOI：全文找，去重取第一个（首页页脚/参考文献里出现的通常在正文 DOI 行之后）
    const dois = [...head.matchAll(DOI_RE)].map(m => m[1].replace(/[.,;]$/, ''))
    const doi = dois[0] || ''

    const arxiv = head.match(ARXIV_RE)?.[1] || ''

    // 标题猜测：第一页去掉 arXiv/期刊横幅后的第一个非空行块
    const lines = head.split('\n').map(l => l.trim())
    let titleStart = 0
    for (let i = 0; i < Math.min(lines.length, 15); i++) {
      const l = lines[i].toLowerCase()
      if (/^(arxiv|preprint|research article|original article|article|review|open access|copyright|©|https?:\/\/)/.test(l)) continue
      if (/^vol\.|^volume|^journal|^doi|^abstract$/i.test(lines[i])) { titleStart = i + 1; break }
      if (lines[i].length >= 8 && !/[.:!?]$/.test(lines[i]) && titleStart === 0) { titleStart = i; break }
    }
    // 标题行可能是 1~3 行（PDF 换行打散）：合并到长度不再显著增长为止
    const titleLines: string[] = []
    for (let i = titleStart; i < Math.min(lines.length, titleStart + 5); i++) {
      const l = lines[i]
      if (!l || /^(abstract|keywords|introduction|摘要|关键词)/i.test(l)) break
      // 含年份/工作论文标记的行不属于标题
      if (titleLines.length && /(19|20)\d{2}|working paper|preprint|arxiv/i.test(l)) break
      titleLines.push(l)
      const joined = titleLines.join(' ')
      // 标题一般 < 200 字符；下一行若以小写开头且当前行无明显结束，继续合并的启发式太脆，直接按长度截断
      if (joined.length > 30 && /[.:!?]$/.test(l)) break
      if (joined.length > 120) break
    }
    const titleGuess = titleLines.join(' ').replace(/\s+/g, ' ').trim().slice(0, 200)

    // 作者猜测：标题行之后到 Abstract 之前的行，过滤机构/邮箱特征
    const authorsZone: string[] = []
    for (let i = titleStart + titleLines.length; i < Math.min(lines.length, titleStart + titleLines.length + 12); i++) {
      const l = lines[i]
      if (!l) { if (authorsZone.length) break; continue }
      if (/^(abstract|keywords|introduction|摘要|关键词)/i.test(l)) break
      if (/@|university|institute|department|laboratory|college|school of|©|http/i.test(l)) continue
      // 作者行：逗号/and 分隔的人名，或中文姓名
      if (l.length <= 200 && /^[\p{L}\p{M}·\s,'’\-()&]+$/u.test(l) && l.split(/\s+and\s+|,/).length >= 1) authorsZone.push(l)
      if (authorsZone.length >= 3) break
    }
    const authorsGuess = authorsZone.join(', ').replace(/\s+/g, ' ').replace(/, (?=[a-z])/g, ', ').trim().slice(0, 300)

    // 年份：优先 arXiv 号前 4 位，否则取前 3000 字符中最常见年份
    const yearCandidates = [...text.slice(0, 3000).matchAll(YEAR_RE)].map(m => m[1])
    const yearCount: Record<string, number> = {}
    yearCandidates.forEach(y => { yearCount[y] = (yearCount[y] || 0) + 1 })
    const yearGuess = arxiv ? arxiv.slice(0, 4)
      : Object.entries(yearCount).sort((a, b) => b[1] - a[1])[0]?.[0] || ''

    return { doi, arxiv, titleGuess, yearGuess, authorsGuess, firstPageText: text.slice(0, 1500) }
  } finally {
    await parser.destroy()
  }
}
