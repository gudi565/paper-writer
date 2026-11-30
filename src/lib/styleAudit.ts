// AIGC 风格风险启发式：只输出 low/medium/high 风格提示 + 可解释原因
// 硬边界：这不是 AIGC 检测结论，不判断"是否由 AI 生成"，只做写作风格自查

export interface StyleSegment {
  start: number
  end: number
  text: string
  riskLevel: 'low' | 'medium' | 'high'
  reasons: string[]
  suggestions: string[]
}

const TEMPLATE_PHRASES = [
  '综上所述', '总而言之', '值得注意的是', '不可忽视的是', '由此可见', '众所周知',
  '随着社会的不断发展', '在当今时代', '在当今社会', '首先其次最后', '一方面另一方面',
  'furthermore', 'moreover', 'in conclusion', 'it is worth noting', 'it is important to note',
  'in today\'s society', 'with the development of', 'on the other hand', 'in summary',
]
const HEDGE_VAGUE = ['在一定程度上', '某种意义上', '通常情况下', '一般来说', '或多或少', 'generally speaking', 'to some extent', 'in a sense']

interface Sent { text: string; start: number; end: number }

function splitSentences(text: string): Sent[] {
  const out: Sent[] = []
  const re = /[^。！？!?.；;\n]+[。！？!?.；;]?/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const t = m[0].trim()
    if (t.length >= 4) out.push({ text: t, start: m.index, end: m.index + m[0].length })
  }
  return out
}

function ttr(sents: Sent[]): number {
  const words = sents.flatMap(s => s.text.toLowerCase().match(/[a-z]{3,}|[一-鿿]/g) || [])
  if (!words.length) return 1
  return new Set(words).size / words.length
}

function variance(nums: number[]): number {
  if (nums.length < 2) return 0
  const mean = nums.reduce((a, b) => a + b, 0) / nums.length
  return nums.reduce((a, n) => a + (n - mean) ** 2, 0) / nums.length
}

// 按段落评估：返回段落级风险 + 全篇指标
export function auditStyle(text: string): { segments: StyleSegment[]; docStats: { sentences: number; avgLen: number; burstiness: number; ttr: number; templateRatio: number }; tooShort: boolean } {
  const paras: { text: string; start: number }[] = []
  let off = 0
  for (const p of text.split(/\n+/)) {
    if (p.trim().length >= 20) paras.push({ text: p, start: off })
    off += p.length + 1
  }
  const segments: StyleSegment[] = []
  let totalSents = 0, totalLen = 0, allLens: number[] = []

  // 全篇模板词统计（不依赖段落长度）
  const lowerAll = text.toLowerCase()
  const docTemplates = TEMPLATE_PHRASES.filter(p => lowerAll.includes(p.toLowerCase()))

  for (const para of paras) {
    const sents = splitSentences(para.text)
    if (sents.length < 2) continue
    const lens = sents.map(s => s.text.replace(/\s/g, '').length)
    totalSents += sents.length
    allLens = allLens.concat(lens)
    totalLen += lens.reduce((a, b) => a + b, 0)
    const avg = lens.reduce((a, b) => a + b, 0) / lens.length
    const varianceV = variance(lens)
    const burstiness = avg > 0 ? Math.sqrt(varianceV) / avg : 0  // 变异系数：低 = 句长均匀
    const paraTtr = ttr(sents)
    const lower = para.text.toLowerCase()
    const templates = TEMPLATE_PHRASES.filter(p => lower.includes(p.toLowerCase()))
    const hedges = HEDGE_VAGUE.filter(p => lower.includes(p.toLowerCase()))
    // 无引用具体论断：长句含数字/断言但无 [引用] 标记
    const claimNoCite = sents.filter(s => s.text.length > 40 && /\d/.test(s.text) && !/\[[^\]]+\]/.test(s.text)).length

    const reasons: string[] = []
    const suggestions: string[] = []
    let score = 0
    if (burstiness < 0.25 && sents.length >= 3) { score += 2; reasons.push(`句长变化低（变异系数 ${burstiness.toFixed(2)}），节奏过于均匀`); suggestions.push('长短句交错：用一个短句强调关键判断') }
    if (paraTtr < 0.45 && sents.length >= 3) { score += 1; reasons.push(`词汇多样性偏低（TTR ${paraTtr.toFixed(2)}）`); suggestions.push('替换重复用词，用具体术语替代泛化表达') }
    if (templates.length) { score += templates.length; reasons.push(`模板连接词密集：${templates.slice(0, 3).join('、')}`); suggestions.push('删掉模板套话，直接进入论点') }
    if (hedges.length >= 2) { score += 1; reasons.push(`模糊限定词偏多：${hedges.slice(0, 2).join('、')}`); suggestions.push('把"在一定程度上"换成具体条件或数据范围') }
    if (claimNoCite >= 2) { score += 1; reasons.push(`${claimNoCite} 处含数字/具体论断但无引用标记`); suggestions.push('为这些论断补充文献来源，或标注【此处缺少依据】') }
    // 段落结构对称：多句等长排比
    if (sents.length >= 4 && varianceV < 30) { score += 1; reasons.push('段落结构过度对称（多句长度几乎一致）'); suggestions.push('打破排比结构，按论证需要组织句序') }

    if (score >= 2) {
      segments.push({
        start: para.start, end: para.start + para.text.length,
        text: para.text.slice(0, 120) + (para.text.length > 120 ? '…' : ''),
        riskLevel: score >= 5 ? 'high' : 'medium',
        reasons, suggestions,
      })
    }
  }
  const avgLen = totalSents ? totalLen / totalSents : 0
  return {
    segments,
    docStats: {
      sentences: totalSents,
      avgLen: Math.round(avgLen),
      burstiness: allLens.length > 1 ? Math.round((Math.sqrt(variance(allLens)) / (allLens.reduce((a, b) => a + b, 0) / allLens.length)) * 100) / 100 : 0,
      ttr: Math.round(ttr(splitSentences(text)) * 100) / 100,
      templateRatio: totalSents ? Math.round((docTemplates.length / totalSents) * 100) / 100 : 0,
    },
    tooShort: totalSents < 8,  // <300 词左右：实证上短文本误报显著更高，拒绝评估（Style as a Confound / Turnitin 最小长度实践）
  }
}
