// 本地相似度引擎：文本规范化 → 中英混合 shingle → Jaccard 初筛 → 命中合并
// 只服务于"自查"：比对用户自己的文献库/摘录/历史版本/其他章节，不访问外部语料

export interface SourceDoc {
  id: string
  type: 'snippet' | 'abstract' | 'version' | 'section' | 'manual'
  title: string
  text: string
}

export interface MatchHit {
  start: number
  end: number
  matchedText: string
  source: SourceDoc
  similarity: number
  explanation: string
}

const isZhChar = (c: string) => /[一-鿿]/.test(c)

// 规范化：NFKC、小写、去除空白与标点（保留字符映射回原文坐标）
export function normalizeWithMap(text: string): { norm: string; map: number[] } {
  const normChars: string[] = []
  const map: number[] = []
  const nfc = text.normalize('NFKC')
  let oi = 0
  for (const ch of nfc) {
    const origIdx = oi
    for (const c of ch.toLowerCase()) {
      // 只保留中英文与数字：空白、标点、符号全部去掉（对查重更稳）
      if (isZhChar(c) || /[a-z0-9]/.test(c)) { normChars.push(c); map.push(origIdx) }
    }
    oi += ch.length
  }
  map.push(text.length)
  return { norm: normChars.join(''), map }
}

// shingle：中文 8 字窗，英文 5 词窗；step=1 全相位（保证任意偏移的子串都能对齐窗口相位）
interface Shingle { key: string; start: number; end: number }
export function shingle(norm: string, mode: 'body' | 'source' = 'body'): Shingle[] {
  // body 用步长 3 降规模，source 用步长 1 全相位：这样正文里任意起点的内容
  // 至少能和来源的某个窗口对齐（步长 3+1 的组合会漏检相位错开的精确子串）
  const zhStep = mode === 'source' ? 1 : 3
  const enStep = mode === 'source' ? 1 : 2
  const out: Shingle[] = []
  interface Tok { s: string; i: number; zh: boolean }
  const toks: Tok[] = []
  let i = 0
  while (i < norm.length) {
    const c = norm[i]
    if (isZhChar(c)) { toks.push({ s: c, i, zh: true }); i++ }
    else if (/[a-z0-9]/.test(c)) {
      let j = i
      while (j < norm.length && /[a-z0-9]/.test(norm[j])) j++
      toks.push({ s: norm.slice(i, j), i, zh: false }); i = j
    } else i++
  }
  const zhRun: Tok[] = []
  const flushZh = () => {
    if (zhRun.length >= 4 && zhRun.length < 8) {
      // 短中文段（如摘录片段）：整体一个 key，避免窗口大于文本导致漏检
      out.push({ key: zhRun.map(t => t.s).join(''), start: zhRun[0].i, end: zhRun[zhRun.length - 1].i + 1 })
    } else {
      const WIN = 8, STEP = zhStep
      for (let k = 0; k + WIN <= zhRun.length; k += STEP) {
        const seg = zhRun.slice(k, k + WIN)
        out.push({ key: seg.map(t => t.s).join(''), start: seg[0].i, end: seg[seg.length - 1].i + 1 })
      }
    }
    zhRun.length = 0
  }
  const enRun: Tok[] = []
  const flushEn = () => {
    if (enRun.length >= 3 && enRun.length < 5) {
      out.push({ key: enRun.map(t => t.s).join(' '), start: enRun[0].i, end: enRun[enRun.length - 1].i + enRun[enRun.length - 1].s.length })
    } else {
      const WIN = 5, STEP = enStep
      for (let k = 0; k + WIN <= enRun.length; k += STEP) {
        const seg = enRun.slice(k, k + WIN)
        out.push({ key: seg.map(t => t.s).join(' '), start: seg[0].i, end: seg[seg.length - 1].i + seg[seg.length - 1].s.length })
      }
    }
    enRun.length = 0
  }
  for (const t of toks) {
    if (t.zh) { flushEn(); zhRun.push(t) } else { flushZh(); enRun.push(t) }
  }
  flushZh(); flushEn()
  return out
}

const TYPE_NAMES: Record<SourceDoc['type'], string> = {
  snippet: '文献摘录', abstract: '文献摘要', version: '历史版本', section: '其他章节', manual: '对照文本',
}

export function findMatches(bodyNorm: string, sources: SourceDoc[], opts: { minSim?: number; minLen?: number } = {}): MatchHit[] {
  const minSim = opts.minSim ?? 0.3
  const minLen = opts.minLen ?? 8
  const bodyShingles = shingle(bodyNorm)
  if (!bodyShingles.length) return []
  const bodyByKey = new Map<string, Shingle[]>()
  bodyShingles.forEach(s => { const arr = bodyByKey.get(s.key) || []; arr.push(s); bodyByKey.set(s.key, arr) })

  const hits: MatchHit[] = []
  for (const src of sources) {
    const { norm: srcNorm } = normalizeWithMap(src.text)
    const srcShingles = shingle(srcNorm, 'source')
    if (!srcShingles.length) continue
    const srcKeys = new Set(srcShingles.map(s => s.key))
    // 初筛：共有 key 数（Jaccard 对短来源太苛刻，改用命中 key 数阈值）
    let shared = 0
    for (const k of bodyByKey.keys()) if (srcKeys.has(k)) shared++
    if (!shared) continue
    // 复算：共有 key 的正文区间合并成连续命中段（允许 12 字符内间隙，覆盖窗口步长）
    const hitRanges: { start: number; end: number; count: number }[] = []
    for (const [key, arr] of bodyByKey) {
      if (!srcKeys.has(key)) continue
      for (const s of arr) {
        const last = hitRanges[hitRanges.length - 1]
        if (last && s.start <= last.end + 12) { last.end = Math.max(last.end, s.end); last.count++ }
        else hitRanges.push({ start: s.start, end: s.end, count: 1 })
      }
    }
    hitRanges.sort((a, b) => a.start - b.start)
    for (const r of hitRanges) {
      const len = r.end - r.start
      if (len < minLen) continue
      // 相似度：命中长度相对来源长度 与 窗口命中率 的加权
      const coverage = Math.min(1, len / Math.max(24, srcNorm.length))
      const density = Math.min(1, shared / Math.max(2, srcShingles.length))
      const sim = Math.min(1, 0.6 * coverage + 0.4 * density)
      if (sim < minSim) continue
      hits.push({
        start: r.start, end: r.end,
        matchedText: bodyNorm.slice(r.start, r.end),
        source: src,
        similarity: Math.round(sim * 100) / 100,
        explanation: `与${TYPE_NAMES[src.type]}「${src.title.slice(0, 40)}」有 ${len} 字符连续重合（相似度 ${(sim * 100).toFixed(0)}%）`,
      })
    }
  }
  hits.sort((a, b) => a.start - b.start || b.similarity - a.similarity)
  const merged: MatchHit[] = []
  for (const h of hits) {
    const dup = merged.find(m => m.source.id === h.source.id && h.start < m.end + 6 && h.end > m.start - 6)
    if (dup) {
      if (h.similarity > dup.similarity) dup.similarity = h.similarity
      dup.end = Math.max(dup.end, h.end)
      dup.matchedText = bodyNorm.slice(dup.start, dup.end)
    } else merged.push({ ...h })
  }
  return merged
}
