import { NextRequest, NextResponse } from 'next/server'
import { getDb, uid, now } from '@/lib/db'
import { findMatches, normalizeWithMap, SourceDoc } from '@/lib/similarity'
import { auditStyle } from '@/lib/styleAudit'
import { aiChat, getAiConfig } from '@/lib/ai'

// /api/integrity —— 原创性与 AI 合规工作台
// GET  ?project_id=          历史扫描 + 摘要
// GET  ?project_id=&report=1 合规报告数据
// POST action=local_scan | rescan  本地查重 + 引用审计 + 风格审计
// POST action=rewrite_coach  复写辅导卡（不输出规避检测的改写）
// POST action=external_scan  外部检测（需 consent=true 且已配置 provider，默认关闭）

const DISCLAIMER = '本地自查只覆盖你的文献库、摘录和历史版本，不能替代 Turnitin、知网、学校系统等外部查重结果。'

export async function GET(req: NextRequest) {
  const db = getDb()
  const pid = req.nextUrl.searchParams.get('project_id')
  if (!pid) return NextResponse.json({ error: 'missing project_id' }, { status: 400 })
  const scanId = req.nextUrl.searchParams.get('scan_id')
  const wantReport = req.nextUrl.searchParams.get('report')

  const scans = db.prepare('SELECT * FROM integrity_scans WHERE project_id=? ORDER BY created_at DESC LIMIT 20').all(pid) as any[]
  const latest = scanId ? scans.find(s => s.id === scanId) : scans[0]
  const matches = latest ? db.prepare('SELECT * FROM integrity_matches WHERE scan_id=? ORDER BY similarity DESC').all(latest.id) : []
  const risks = latest ? db.prepare('SELECT * FROM ai_risk_segments WHERE scan_id=?').all(latest.id) : []
  const aiEvents = db.prepare(`SELECT e.*, n.title as section_title FROM ai_use_events e
    LEFT JOIN sections s ON e.section_id = s.id LEFT JOIN outline_nodes n ON s.node_id = n.id
    WHERE e.project_id=? ORDER BY e.occurred_at DESC LIMIT 100`).all(pid) as any[]

  // 引用审计（实时复用导出逻辑，不入库）
  const citeAudit = auditCitations(db, pid)

  const scanHistory = scans.map(scan => summarizeScan(db, scan))
  if (wantReport) {
    return NextResponse.json(buildReport(db, pid, latest, matches, risks, aiEvents, citeAudit, scanHistory))
  }
  return NextResponse.json({ scans: scanHistory, latest: latest || null, matches, risks, aiEvents, citeAudit, disclaimer: DISCLAIMER })
}

function summarizeScan(db: any, scan: any) {
  const matchStats = db.prepare(`SELECT
    COUNT(*) as matches,
    SUM(CASE WHEN citation_status='uncited' THEN 1 ELSE 0 END) as uncited,
    SUM(CASE WHEN citation_status='self_overlap' THEN 1 ELSE 0 END) as self_overlap
    FROM integrity_matches WHERE scan_id=?`).get(scan.id) as any
  const riskStats = db.prepare(`SELECT
    SUM(CASE WHEN risk_level='high' THEN 1 ELSE 0 END) as high
    FROM ai_risk_segments WHERE scan_id=?`).get(scan.id) as any
  const stored = JSON.parse(scan.summary_json || '{}') as any
  const citationIssues = Number.isFinite(Number(stored.citationIssues)) ? Number(stored.citationIssues) : null
  const uncited = Number(matchStats.uncited || 0)
  const highRisk = Number(riskStats.high || 0)
  return {
    ...scan,
    summary: {
      matches: Number(matchStats.matches || 0),
      uncited,
      selfOverlap: Number(matchStats.self_overlap || 0),
      highRisk,
      citationIssues,
      openItems: Number.isFinite(Number(stored.openItems)) ? Number(stored.openItems) : uncited + highRisk,
    },
  }
}

function auditCitations(db: any, pid: string) {
  const secs = db.prepare(`SELECT s.id, s.node_id, s.content, n.title FROM sections s JOIN outline_nodes n ON s.node_id=n.id WHERE s.project_id=? AND s.content != ''`).all(pid) as any[]
  const allRefs = db.prepare('SELECT * FROM "references" WHERE project_id=?').all(pid) as any[]
  const surname = (authors: string): string => {
    const first = (authors.split(';')[0] || '').trim()
    if (!first) return ''
    if (/[一-鿿]/.test(first)) return first
    if (first.includes(',')) return first.split(',')[0].trim()
    const segs = first.split(/\s+/)
    return segs[segs.length - 1]
  }
  const unmatched: { section: string; cite: string; context: string }[] = []
  const uncitedClaims: { section: string; sentence: string }[] = []
  for (const sec of secs) {
    const cites = sec.content.match(/\[[^\[\]]{1,60}\]/g) || []
    for (const c of cites) {
      const inner = c.slice(1, -1).trim()
      if (/^\d/.test(inner)) continue // 数字编号交给导出处理
      const inYear = inner.match(/(19|20)\d{2}/)?.[0] || ''
      const inName = inner.replace(/(19|20)\d{2}/g, '').replace(/[,，]/g, ' ').trim().split(/\s+/)[0] || ''
      const nm = inName.toLowerCase()
      const hit = allRefs.find(r => {
        const first = (r.authors || '').split(';')[0].trim()
        const sn = surname(r.authors || '')
        if (!sn || !inName) return false
        return sn.toLowerCase() === nm || first.toLowerCase() === nm || first.toLowerCase().split(/\s+/)[0] === nm
          ? (!inYear || !r.year || r.year === inYear)
          : false
      })
      if (!hit) {
        const idx = sec.content.indexOf(c)
        unmatched.push({ section: sec.title, cite: c, context: sec.content.slice(Math.max(0, idx - 30), idx + c.length + 10).replace(/\n/g, ' ') })
      }
    }
    // 无引用具体论断
    const sents = sec.content.split(/[。！？!?\n]+/)
    for (const s of sents) {
      const t = s.trim()
      if (t.length > 40 && /\d/.test(t) && !/\[[^\]]+\]/.test(t) && !/^#/.test(t)) {
        uncitedClaims.push({ section: sec.title, sentence: t.slice(0, 80) })
      }
    }
  }
  return { unmatched, uncitedClaims: uncitedClaims.slice(0, 30) }
}

function buildReport(db: any, pid: string, latest: any, matches: any[], risks: any[], aiEvents: any[], citeAudit: any, scanHistory: any[]) {
  const proj = db.prepare('SELECT * FROM projects WHERE id=?').get(pid) as any
  const uncited = matches.filter(m => m.citation_status === 'uncited')
  const selfOverlap = matches.filter(m => m.citation_status === 'self_overlap')
  const cited = matches.filter(m => m.citation_status === 'cited' || m.citation_status === 'direct_quote')
  const riskDist = { low: 0, medium: 0, high: 0 }
  risks.forEach(r => { riskDist[r.risk_level as keyof typeof riskDist] = (riskDist[r.risk_level as keyof typeof riskDist] || 0) + 1 })
  const versionCount = (db.prepare('SELECT COUNT(*) c FROM versions WHERE project_id=?').get(pid) as any)?.c ?? 0
  return {
    project: { title: proj?.title, id: pid },
    generatedAt: now(),
    disclaimer: DISCLAIMER,
    versionCount,
    summary: {
      matches: matches.length, uncited: uncited.length, selfOverlap: selfOverlap.length, cited: cited.length,
      citationIssues: citeAudit.unmatched.length + citeAudit.uncitedClaims.length,
      aiUses: aiEvents.length,
      riskDist,
      openItems: uncited.length + citeAudit.unmatched.length + riskDist.high,
    },
    matches, risks, aiEvents, citeAudit, scanHistory,
  }
}

// 判定 citation_status：命中区间附近是否有 [引用]，来源类型决定自我重复
function classifyStatus(content: string, hit: { start: number; end: number }, sourceType: string): string {
  if (sourceType === 'version' || sourceType === 'section') return 'self_overlap'
  // 命中段后 30 字符内是否有 [作者, 年份] 或 [n]
  const after = content.slice(hit.end, hit.end + 30)
  const before = content.slice(Math.max(0, hit.start - 10), hit.start)
  if (/\[[^\[\]]{1,40}\]/.test(after) || /\[[^\[\]]{1,40}\]\s*$/.test(before)) {
    // 有直接引语标记则视为规范直接引用
    return /["「『"]/.test(content.slice(Math.max(0, hit.start - 3), hit.start + 3)) ? 'direct_quote' : 'cited'
  }
  return 'uncited'
}

export async function POST(req: NextRequest) {
  const db = getDb()
  const b = await req.json()
  const pid = b.project_id
  if (!pid) return NextResponse.json({ error: 'missing project_id' }, { status: 400 })

  // ---------- 自证材料包：汇总写作过程证据，供误判申诉提交 ----------
  if (b.action === 'evidence_pack') {
    const proj = db.prepare('SELECT * FROM projects WHERE id=?').get(pid) as any
    if (!proj) return NextResponse.json({ error: '项目不存在' }, { status: 404 })
    // 版本快照（全部，含章节标题与原因）
    const versions = db.prepare(`SELECT v.id, v.word_count, v.reason, v.ai_meta, v.created_at, n.title as section_title
      FROM versions v JOIN sections s ON v.section_id=s.id JOIN outline_nodes n ON s.node_id=n.id
      WHERE v.project_id=? ORDER BY v.created_at ASC`).all(pid) as any[]
    // 抽样对比：取第一节的首版 vs 最新版（证明逐步写作）
    const firstSection = db.prepare(`SELECT s.id, n.title FROM sections s JOIN outline_nodes n ON s.node_id=n.id
      WHERE s.project_id=? AND s.content != '' ORDER BY n.order_no LIMIT 1`).get(pid) as any
    let evolution: { section: string; firstAt: string; lastAt: string; firstWords: number; lastWords: number; firstExcerpt: string; lastExcerpt: string } | null = null
    if (firstSection) {
      const vs = db.prepare('SELECT content, word_count, created_at FROM versions WHERE section_id=? ORDER BY created_at ASC').all(firstSection.id) as any[]
      const cur = db.prepare('SELECT content, word_count FROM sections WHERE id=?').get(firstSection.id) as any
      if (vs.length && cur) {
        evolution = {
          section: firstSection.title,
          firstAt: vs[0].created_at, lastAt: cur ? (db.prepare('SELECT updated_at FROM sections WHERE id=?').get(firstSection.id) as any)?.updated_at || '' : '',
          firstWords: vs[0].word_count, lastWords: cur.word_count,
          firstExcerpt: vs[0].content.slice(0, 200), lastExcerpt: cur.content.slice(0, 200),
        }
      }
    }
    // AI 台账
    const aiEvents = db.prepare(`SELECT e.*, n.title as section_title FROM ai_use_events e
      LEFT JOIN sections s ON e.section_id=s.id LEFT JOIN outline_nodes n ON s.node_id=n.id
      WHERE e.project_id=? ORDER BY e.occurred_at ASC`).all(pid) as any[]
    // 文献清单
    const refs = db.prepare('SELECT title, authors, year, venue, doi, source FROM "references" WHERE project_id=? ORDER BY created_at').all(pid) as any[]
    // 当前字数
    const totalWords = (db.prepare('SELECT COALESCE(SUM(word_count),0) c FROM sections WHERE project_id=?').get(pid) as any).c
    const sectionsWithContent = (db.prepare("SELECT COUNT(*) c FROM sections WHERE project_id=? AND content != ''").get(pid) as any).c
    return NextResponse.json({
      project: { title: proj.title, type: proj.type, discipline: proj.discipline, created_at: proj.created_at },
      generatedAt: now(),
      totalWords, sectionsWithContent,
      versions, evolution, aiEvents, refs,
      versionCount: versions.length,
    })
  }

  // ---------- 本地扫描 ----------
  if (b.action === 'local_scan' || b.action === 'rescan') {
    const secs = db.prepare(`SELECT s.*, n.title as node_title FROM sections s JOIN outline_nodes n ON s.node_id=n.id WHERE s.project_id=? AND s.content != ''`).all(pid) as any[]
    if (!secs.length) return NextResponse.json({ error: '还没有正文内容，先去写作页写几节' }, { status: 400 })

    // 来源文档集
    const sources: SourceDoc[] = []
    const snips = db.prepare(`SELECT sn.*, r.title as ref_title FROM snippets sn JOIN "references" r ON sn.ref_id=r.id WHERE sn.project_id=?`).all(pid) as any[]
    snips.forEach(s => sources.push({ id: s.id, type: 'snippet', title: s.ref_title, text: s.text }))
    const refs = db.prepare(`SELECT id, title, abstract FROM "references" WHERE project_id=? AND abstract != ''`).all(pid) as any[]
    refs.forEach(r => sources.push({ id: r.id, type: 'abstract', title: r.title, text: r.abstract }))
    const vers = db.prepare('SELECT v.id, v.content, n.title FROM versions v JOIN sections s ON v.section_id=s.id JOIN outline_nodes n ON s.node_id=n.id WHERE v.project_id=?').all(pid) as any[]
    vers.forEach(v => sources.push({ id: v.id, type: 'version', title: v.title, text: v.content }))
    if (b.compare_text?.trim()) sources.push({ id: 'manual-1', type: 'manual', title: '用户上传对照文本', text: b.compare_text })

    const citeAudit = auditCitations(db, pid)
    const citationIssues = citeAudit.unmatched.length + citeAudit.uncitedClaims.length
    const scanId = uid()
    const t = now()
    const insMatch = db.prepare(`INSERT INTO integrity_matches (id,scan_id,section_id,node_id,start_offset,end_offset,matched_text,source_type,source_id,source_title,similarity,citation_status,explanation)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    const insRisk = db.prepare(`INSERT INTO ai_risk_segments (id,scan_id,section_id,node_id,start_offset,end_offset,text,risk_level,reasons_json,suggestions_json)
      VALUES (?,?,?,?,?,?,?,?,?,?)`)

    let totalMatches = 0
    let uncited = 0
    let selfOverlap = 0
    let highRisk = 0
    const tx = db.transaction(() => {
      db.prepare(`INSERT INTO integrity_scans (id,project_id,scan_type,status,created_at,completed_at,summary_json) VALUES (?,?,?,?,?,?,?)`)
        .run(scanId, pid, 'local', 'running', t, null, '{}')
      for (const sec of secs) {
        // 其他章节作为来源（不含自己）
        const otherSections: SourceDoc[] = secs.filter(s => s.id !== sec.id)
          .map(s => ({ id: s.id, type: 'section' as const, title: s.node_title, text: s.content }))
        const { norm } = normalizeWithMap(sec.content)
        const hits = findMatches(norm, [...sources, ...otherSections])
        for (const h of hits) {
          const status = classifyStatus(sec.content, h, h.source.type)
          // norm 坐标 → 原坐标近似：直接用 norm 坐标切片原文前 min(len) 范围展示
          insMatch.run(uid(), scanId, sec.id, sec.node_id, h.start, h.end, h.matchedText.slice(0, 200),
            h.source.type, h.source.id, h.source.title, h.similarity, status, h.explanation)
          totalMatches++
          if (status === 'uncited') uncited++
          if (status === 'self_overlap') selfOverlap++
        }
        // 风格审计（实证校准：短文本误报显著更高，<300 词拒绝评估而非给不可靠提示）
        const audit = auditStyle(sec.content)
        if (!audit.tooShort) {
          for (const seg of audit.segments) {
            if (seg.riskLevel === 'high') highRisk++
            insRisk.run(uid(), scanId, sec.id, sec.node_id, seg.start, seg.end, seg.text, seg.riskLevel,
              JSON.stringify(seg.reasons), JSON.stringify(seg.suggestions))
          }
        }
      }
      const summary = {
        matches: totalMatches,
        uncited,
        selfOverlap,
        highRisk,
        citationIssues,
        openItems: uncited + citationIssues + highRisk,
        disclaimer: DISCLAIMER,
      }
      db.prepare(`UPDATE integrity_scans SET status='completed', completed_at=?, summary_json=? WHERE id=?`)
        .run(t, JSON.stringify(summary), scanId)
    })
    tx()
    return NextResponse.json({ scanId, matches: totalMatches, disclaimer: DISCLAIMER }, { status: 201 })
  }

  // ---------- 复写辅导 ----------
  if (b.action === 'rewrite_coach') {
    const matchId = b.match_id
    const m = matchId ? db.prepare('SELECT * FROM integrity_matches WHERE id=?').get(matchId) as any : null
    const targetText = m ? m.matched_text : (b.text || '')
    if (!targetText.trim()) return NextResponse.json({ error: '缺少需要辅导的文本' }, { status: 400 })

    // 无 AI 时给规则化辅导卡
    const ruleCard = {
      diagnosis: m ? `该段与${m.source_type === 'snippet' ? '文献摘录' : m.source_type === 'version' ? '你的历史版本' : '项目内其他章节'}「${m.source_title}」重合 ${m.similarity * 100 | 0}%${m.citation_status === 'uncited' ? '，且未标注引用' : ''}` : '该段存在重复或风格风险',
      comprehensionQuestions: [
        '这段内容的核心观点是什么？你能不看原文用自己的话复述吗？',
        '原文的证据/数据支撑是什么？你引用的来源具体页码是哪页？',
        '这个观点与你的研究问题是什么关系？为什么值得写在这里？',
      ],
      rewriteOutline: [
        '先用一句话说清你要论证什么（论点先行）',
        '再给出证据：数据、实验、文献页码，标注来源',
        '最后说明限制条件或与本文的关系',
      ],
      mustKeep: ['原论点', '关键数据与条件', '引用标记 [作者, 年份]', '结论的限定范围'],
      checklist: ['我能否不看来源复述这个观点？', '我是否保留了原意？', '我是否标注了来源？', '我是否没有引入新事实？'],
      forbiddenGoal: false,
      note: '辅导目标是帮你理解和重写，不承诺降低任何检测分数。改完建议重新扫描自查。',
    }

    const cfg = getAiConfig()
    if (cfg.provider === 'none') return NextResponse.json({ card: ruleCard, aiGenerated: false })

    // 有 AI：让 AI 按辅导卡格式输出（禁止承诺降检测分）
    try {
      const sys = `你是学术原创性教练。用户有一段文字与来源重合或风格有风险。你的任务：帮助用户理解问题并用自己的语言重写。
硬规则：不帮助规避查重/AI 检测；不承诺修改能降低检测分数；不新增事实/数据/引用；不删除限制条件；保留论点与引用标记；对缺少依据的论断提示补文献或降低表述强度。
只输出 JSON：{"diagnosis":"...","comprehensionQuestions":["...","...","..."],"rewriteOutline":["...","...","..."],"mustKeep":["..."],"checklist":["..."],"forbiddenGoal":false}`
      const user = `问题文本：\n${targetText.slice(0, 800)}\n\n来源信息：${m ? `${m.source_title}（相似度 ${m.similarity}，状态 ${m.citation_status}）` : '风格风险提示'}`
      const raw = await aiChat(sys, user, { temperature: 0.3, maxTokens: 1200 })
      const jm = raw.match(/\{[\s\S]*\}/)
      const card = jm ? JSON.parse(jm[0]) : ruleCard
      card.forbiddenGoal = false
      return NextResponse.json({ card, aiGenerated: true })
    } catch {
      return NextResponse.json({ card: ruleCard, aiGenerated: false })
    }
  }

  // ---------- 外部检测（默认关闭，需 consent；密钥只存本机，仅服务端调用） ----------
  if (b.action === 'external_scan') {
    if (b.consent !== true) return NextResponse.json({ error: '需要明确授权（consent=true）才能发送文本到第三方' }, { status: 400 })
    const get = (k: string) => (db.prepare('SELECT value FROM settings WHERE key=?').get(k) as any)?.value || ''
    const provider = get('ext_provider')
    const apiKey = get('ext_api_key')
    if (!provider || !apiKey) return NextResponse.json({ error: '外部检测未配置。设置 → 外部检测 选择服务商并填 API Key（默认关闭）' }, { status: 400 })

    // 发送范围：仅当前项目正文（拼接各节），不含文献/笔记
    const secs = db.prepare(`SELECT s.content, n.title FROM sections s JOIN outline_nodes n ON s.node_id=n.id WHERE s.project_id=? AND s.content != ''`).all(pid) as any[]
    if (!secs.length) return NextResponse.json({ error: '还没有正文内容' }, { status: 400 })
    const text = secs.map(s => s.content).join('\n\n').slice(0, 100_000) // 上限 10 万字符
    const t = now()
    const scanId = uid()

    try {
      let score = 0, confidence = 0, label = '', raw: any = {}
      if (provider === 'gptzero') {
        // GPTZero v2 API
        const resp = await fetch('https://api.gptzero.me/v2/predict/text', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
          body: JSON.stringify({ document: text }),
          signal: AbortSignal.timeout(60000),
        })
        if (!resp.ok) throw new Error(`GPTZero ${resp.status}: ${(await resp.text()).slice(0, 150)}`)
        raw = await resp.json()
        const doc = raw.documents?.[0] || raw
        score = Math.round((doc.completely_generated_prob ?? 0) * 100)
        confidence = Math.round((doc.confidence ?? 0) * 100)
        label = doc.predicted_class === 'AI' ? '疑似 AI 生成' : doc.predicted_class === 'HUMAN' ? '疑似人工写作' : '混合'
      } else if (provider === 'originality') {
        // Originality.ai API
        const resp = await fetch('https://api.originality.ai/api/v1/scan/ai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-OAI-API-KEY': apiKey },
          body: JSON.stringify({ content: text }),
          signal: AbortSignal.timeout(60000),
        })
        if (!resp.ok) throw new Error(`Originality ${resp.status}: ${(await resp.text()).slice(0, 150)}`)
        raw = await resp.json()
        score = Math.round((raw.score?.ai ?? 0))
        confidence = 0
        label = score >= 50 ? '疑似 AI 生成比例较高' : '疑似人工写作为主'
      } else {
        return NextResponse.json({ error: `未知服务商：${provider}` }, { status: 400 })
      }

      db.prepare(`INSERT INTO integrity_scans (id,project_id,scan_type,provider,status,created_at,completed_at,summary_json) VALUES (?,?,?,?,?,?,?,?)`)
        .run(scanId, pid, 'external', provider, 'completed', t, t,
          JSON.stringify({ score, confidence, label, chars: text.length, disclaimer: '第三方检测结果，仅供风险提示，需人工复核；不等于学校/期刊判定。' }))
      return NextResponse.json({ scanId, provider, score, confidence, label, chars: text.length, disclaimer: '第三方检测结果，仅供风险提示，需人工复核。' }, { status: 201 })
    } catch (e) {
      db.prepare(`INSERT INTO integrity_scans (id,project_id,scan_type,provider,status,created_at,completed_at,summary_json) VALUES (?,?,?,?,?,?,?,?)`)
        .run(scanId, pid, 'external', provider, 'failed', t, t, JSON.stringify({ error: e instanceof Error ? e.message : String(e) }))
      return NextResponse.json({ error: '外部检测失败：' + (e instanceof Error ? e.message : String(e)) }, { status: 502 })
    }
  }

  return NextResponse.json({ error: 'unknown action' }, { status: 400 })
}
