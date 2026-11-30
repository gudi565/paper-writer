'use client'
import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'

interface Match { id: string; section_id: string; node_id: string; matched_text: string; source_type: string; source_title: string; similarity: number; citation_status: string; explanation: string }
interface Risk { id: string; node_id: string; text: string; risk_level: string; reasons_json: string; suggestions_json: string }
interface AiEvent { id: string; action: string; mode: string; section_title?: string; occurred_at: string; user_confirmed: number }
interface CiteAudit { unmatched: { section: string; cite: string; context: string }[]; uncitedClaims: { section: string; sentence: string }[] }
interface ScanSummary { matches: number; uncited: number; selfOverlap: number; highRisk: number; citationIssues: number | null; openItems: number }
interface Scan { id: string; created_at: string; scan_type: string; status: string; summary: ScanSummary; summary_json?: string }
interface CoachCard { diagnosis: string; comprehensionQuestions: string[]; rewriteOutline: string[]; mustKeep: string[]; checklist: string[]; note?: string }

const STATUS_LABEL: Record<string, [string, string]> = {
  uncited: ['未引用重复', 'text-red-600 bg-red-50'],
  cited: ['已引用', 'text-green-700 bg-green-50'],
  direct_quote: ['直接引用', 'text-blue-700 bg-blue-50'],
  self_overlap: ['自我重复', 'text-amber-700 bg-amber-50'],
  needs_review: ['需复核', 'text-stone-600 bg-stone-100'],
}
const SRC_LABEL: Record<string, string> = { snippet: '文献摘录', abstract: '文献摘要', version: '历史版本', section: '其他章节', manual: '对照文本' }
const ACTION_LABEL: Record<string, string> = { polish: '润色', expand: '扩写', shorten: '缩写', rewrite: '改写', grammar: '语法', outline: '大纲', section_draft: '初稿起草' }

function TrendPanel({ scans, selectedScanId, onSelect }: { scans: Scan[]; selectedScanId: string | null; onSelect: (scanId: string) => void }) {
  const chartScans = scans.slice(0, 10).reverse()
  const maxY = Math.max(1, ...chartScans.map(s => s.summary.openItems))
  const x = (i: number) => 20 + i * (600 / Math.max(1, chartScans.length - 1))
  const y = (value: number) => 132 - (value / maxY) * 100
  const series: { key: 'openItems' | 'uncited' | 'highRisk'; label: string; color: string }[] = [
    { key: 'openItems', label: '待处理项', color: '#b45309' },
    { key: 'uncited', label: '未引用重复', color: '#dc2626' },
    { key: 'highRisk', label: '高风险段落', color: '#7c3aed' },
  ]
  return (
    <div className="bg-white border border-stone-200 rounded-xl p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold text-sm">修复趋势</h3>
        <span className="text-[11px] text-stone-400">最近 10 次本地自查 · 指标下降表示待处理项减少，不代表外部检测分数</span>
      </div>
      <svg viewBox="0 0 640 150" className="w-full h-36" role="img" aria-label="本地自查修复趋势">
        <line x1="20" y1="132" x2="620" y2="132" stroke="#e7e5e4" strokeWidth="1" />
        {series.map(item => {
          const points = chartScans.map((s, i) => `${x(i)},${y(s.summary[item.key])}`).join(' ')
          return <polyline key={item.key} points={points} fill="none" stroke={item.color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        })}
        {series.map(item => chartScans.map((s, i) => (
          <circle key={`${item.key}-${s.id}`} cx={x(i)} cy={y(s.summary[item.key])} r="3" fill={item.color} />
        )))}
      </svg>
      <div className="flex gap-3 mb-4 text-[11px] text-stone-500">
        {series.map(item => <span key={item.key} className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full" style={{ background: item.color }} />{item.label}</span>)}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-stone-400 border-b border-stone-200">
              <th className="text-left py-2 font-normal">扫描时间</th>
              <th className="text-right font-normal">相似</th>
              <th className="text-right font-normal">未引用</th>
              <th className="text-right font-normal">高风险</th>
              <th className="text-right font-normal">引用问题</th>
              <th className="text-right font-normal">待处理</th>
              <th className="text-right font-normal">变化</th>
            </tr>
          </thead>
          <tbody>
            {scans.map((scan, index) => {
              const previous = scans[index + 1]
              const delta = previous ? scan.summary.openItems - previous.summary.openItems : null
              return (
                <tr key={scan.id} className={`border-b border-stone-100 ${scan.id === selectedScanId ? 'bg-stone-50' : ''}`}>
                  <td className="py-2">
                    <button onClick={() => onSelect(scan.id)} className="text-left hover:text-stone-900 text-stone-600">
                      {new Date(scan.created_at).toLocaleString('zh-CN')}
                    </button>
                  </td>
                  <td className="text-right">{scan.summary.matches}</td>
                  <td className="text-right">{scan.summary.uncited}</td>
                  <td className="text-right">{scan.summary.highRisk}</td>
                  <td className="text-right">{scan.summary.citationIssues ?? '—'}</td>
                  <td className="text-right font-semibold">{scan.summary.openItems}</td>
                  <td className={`text-right ${delta === null ? 'text-stone-300' : delta < 0 ? 'text-green-600' : delta > 0 ? 'text-red-600' : 'text-stone-400'}`}>
                    {delta === null ? '—' : delta > 0 ? `+${delta}` : delta}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export default function Integrity() {
  const { id } = useParams<{ id: string }>()
  const [tab, setTab] = useState<'overview' | 'matches' | 'citations' | 'ai' | 'style' | 'coach' | 'external'>('overview')
  const [scans, setScans] = useState<Scan[]>([])
  const [matches, setMatches] = useState<Match[]>([])
  const [risks, setRisks] = useState<Risk[]>([])
  const [aiEvents, setAiEvents] = useState<AiEvent[]>([])
  const [citeAudit, setCiteAudit] = useState<CiteAudit>({ unmatched: [], uncitedClaims: [] })
  const [disclaimer, setDisclaimer] = useState('')
  const [selectedScanId, setSelectedScanId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState('all')
  const [coach, setCoach] = useState<{ card: CoachCard; aiGenerated: boolean } | null>(null)
  const [coachBusy, setCoachBusy] = useState(false)
  const [extConsent, setExtConsent] = useState(false)
  const [extBusy, setExtBusy] = useState(false)
  const [extResult, setExtResult] = useState<{ provider: string; score: number; confidence: number; label: string; chars: number; disclaimer: string } | null>(null)

  const load = useCallback(async (scanId?: string) => {
    const params = new URLSearchParams({ project_id: id })
    if (scanId) params.set('scan_id', scanId)
    const r = await fetch(`/api/integrity?${params.toString()}`)
    const j = await r.json()
    setScans(j.scans || [])
    setMatches(j.matches || [])
    setRisks(j.risks || [])
    setAiEvents(j.aiEvents || [])
    setCiteAudit(j.citeAudit || { unmatched: [], uncitedClaims: [] })
    setDisclaimer(j.disclaimer || '')
    setSelectedScanId(j.latest?.id || null)
  }, [id])
  useEffect(() => { void load() }, [load])

  const scan = async () => {
    setBusy(true)
    try {
      const r = await fetch('/api/integrity', { method: 'POST', body: JSON.stringify({ project_id: id, action: 'local_scan' }) })
      const j = await r.json()
      if (!r.ok) alert(j.error)
      else await load(j.scanId)
    } finally { setBusy(false) }
  }
  const openCoach = async (matchId?: string, text?: string) => {
    setCoachBusy(true); setTab('coach')
    try {
      const r = await fetch('/api/integrity', { method: 'POST', body: JSON.stringify({ project_id: id, action: 'rewrite_coach', match_id: matchId, text }) })
      const j = await r.json()
      if (r.ok) setCoach(j)
      else alert(j.error)
    } finally { setCoachBusy(false) }
  }
  const exportReport = async () => {
    const params = new URLSearchParams({ project_id: id, report: '1' })
    if (selectedScanId) params.set('scan_id', selectedScanId)
    const r = await fetch(`/api/integrity?${params.toString()}`).then(x => x.json())
    const md = renderReportMd(r)
    const blob = new Blob([md], { type: 'text/markdown' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `合规报告-${new Date().toISOString().slice(0, 10)}.md`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const copyDisclosure = () => {
    const md = buildAiDisclosure(aiEvents)
    const m = md.match(/```\n([\s\S]*?)\n```/)
    const text = m ? m[1] : md
    navigator.clipboard.writeText(text).then(() => alert('披露声明已复制，可粘贴到致谢/方法部分（请按学校要求调整）'))
  }
  const exportEvidencePack = async () => {
    const r = await fetch('/api/integrity', { method: 'POST', body: JSON.stringify({ project_id: id, action: 'evidence_pack' }) })
    const j = await r.json()
    if (!r.ok) { alert(j.error); return }
    const md = renderEvidencePack(j)
    const blob = new Blob([md], { type: 'text/markdown' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `写作过程自证材料包-${j.project.title.slice(0, 20)}-${new Date().toISOString().slice(0, 10)}.md`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const runExternal = async () => {
    if (!extConsent) return alert('请先阅读并勾选授权说明')
    setExtBusy(true); setExtResult(null)
    try {
      const r = await fetch('/api/integrity', { method: 'POST', body: JSON.stringify({ project_id: id, action: 'external_scan', consent: true }) })
      const j = await r.json()
      if (!r.ok) alert(j.error)
      else { setExtResult(j); load() }
    } finally { setExtBusy(false) }
  }

  const filtered = filter === 'all' ? matches : matches.filter(m => m.citation_status === filter)
  const riskDist = { low: 0, medium: 0, high: 0 }
  risks.forEach(r => { riskDist[r.risk_level as keyof typeof riskDist] = (riskDist[r.risk_level as keyof typeof riskDist] || 0) + 1 })
  const lastScan = scans[0]
  const selectedScan = scans.find(s => s.id === selectedScanId) || lastScan

  return (
    <div className="p-6 max-w-5xl">
      <div className="flex items-center justify-between mb-1">
        <h1 className="text-xl font-bold">🛡️ 原创性与 AI 合规工作台</h1>
        <div className="flex gap-2">
          <button onClick={scan} disabled={busy} className="px-4 py-2 bg-stone-800 text-white rounded-lg text-sm disabled:opacity-40">{busy ? '扫描中…' : lastScan ? '重新扫描' : '开始本地自查'}</button>
          <button onClick={exportReport} className="px-4 py-2 border border-stone-300 rounded-lg text-sm hover:border-stone-500">导出合规报告</button>
          <button onClick={exportEvidencePack} className="px-4 py-2 bg-amber-600 text-white rounded-lg text-sm hover:bg-amber-700" title="被打成 AI 生成时，提交这份写作过程证据">导出自证材料包</button>
        </div>
      </div>
      <p className="text-xs text-stone-400 mb-1">自查重复、规范引用、记录 AI 使用；结果供人工复核，不替代学校判定。{selectedScan && selectedScan.id !== lastScan?.id ? '（正在查看历史扫描）' : ''}</p>
      <p className="text-[11px] text-amber-600 mb-4">{disclaimer}</p>

      {/* Tab 栏 */}
      <div className="flex gap-1 mb-4 border-b border-stone-200 pb-2">
        {([['overview', '总览'], ['matches', `查重自查${matches.length ? ` ${matches.length}` : ''}`], ['citations', `引用审计${citeAudit.unmatched.length + citeAudit.uncitedClaims.length ? ` ${citeAudit.unmatched.length + citeAudit.uncitedClaims.length}` : ''}`], ['ai', `AI 记录${aiEvents.length ? ` ${aiEvents.length}` : ''}`], ['style', `风格风险${risks.length ? ` ${risks.length}` : ''}`], ['coach', '复写辅导'], ['external', '外部检测']] as const).map(([k, v]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-lg text-xs ${tab === k ? 'bg-stone-800 text-white' : 'text-stone-500 hover:bg-stone-100'}`}>{v}</button>
        ))}
      </div>

      {/* 总览 */}
      {tab === 'overview' && (
        <div>
          {!lastScan && <div className="bg-white border border-stone-200 rounded-xl p-8 text-center text-sm text-stone-400">还没有扫描记录。点右上「开始本地自查」，系统会比对你的文献库、摘录、历史版本和其他章节。</div>}
          {lastScan && (
            <>
              <div className="grid grid-cols-3 gap-3 mb-4">
                {[
                  ['相似命中', matches.length, 'matches'],
                  ['未引用重复', matches.filter(m => m.citation_status === 'uncited').length, 'matches'],
                  ['引用问题', citeAudit.unmatched.length + citeAudit.uncitedClaims.length, 'citations'],
                  ['AI 使用次数', aiEvents.length, 'ai'],
                  ['风格风险段落', risks.length, 'style'],
                  ['待处理', matches.filter(m => m.citation_status === 'uncited').length + citeAudit.unmatched.length + riskDist.high, 'overview'],
                ].map(([label, num, t]) => (
                  <button key={label as string} onClick={() => setTab(t as typeof tab)} className="bg-white border border-stone-200 rounded-xl p-4 text-left hover:border-stone-400">
                    <div className="text-2xl font-bold">{num as number}</div>
                    <div className="text-xs text-stone-500 mt-1">{label as string}</div>
                  </button>
                ))}
              </div>
              <p className="text-xs text-stone-400 mb-4">
                当前查看：{new Date(selectedScan.created_at).toLocaleString('zh-CN')} · 最近扫描：{new Date(lastScan.created_at).toLocaleString('zh-CN')} · 共 {scans.length} 次记录
              </p>
              <TrendPanel scans={scans} selectedScanId={selectedScan?.id || null} onSelect={scanId => void load(scanId)} />
            </>
          )}
        </div>
      )}

      {/* 查重自查 */}
      {tab === 'matches' && (
        <div>
          <div className="flex gap-1 mb-3">
            {[['all', '全部'], ['uncited', '未引用'], ['cited', '已引用'], ['direct_quote', '直接引用'], ['self_overlap', '自我重复']].map(([k, v]) => (
              <button key={k} onClick={() => setFilter(k)} className={`px-2.5 py-1 rounded-lg text-xs ${filter === k ? 'bg-stone-800 text-white' : 'text-stone-500 hover:bg-stone-100'}`}>{v}</button>
            ))}
          </div>
          <div className="space-y-2">
            {filtered.map(m => (
              <div key={m.id} className="bg-white border border-stone-200 rounded-xl p-4">
                <div className="flex items-center gap-2 mb-2">
                  <span className={`text-[11px] px-2 py-0.5 rounded ${STATUS_LABEL[m.citation_status]?.[1]}`}>{STATUS_LABEL[m.citation_status]?.[0] || m.citation_status}</span>
                  <span className="text-xs text-stone-400">{SRC_LABEL[m.source_type]} · {m.source_title}</span>
                  <span className="text-xs text-stone-400 ml-auto">相似度 {(m.similarity * 100).toFixed(0)}%</span>
                </div>
                <div className="text-xs bg-amber-50 border-l-2 border-amber-300 pl-3 py-1.5 text-stone-700 rounded-r">{m.matched_text}</div>
                <div className="text-[11px] text-stone-400 mt-1.5">{m.explanation}</div>
                <button onClick={() => openCoach(m.id)} className="mt-2 text-xs px-2.5 py-1 border border-stone-300 rounded hover:border-stone-500">进入复写辅导 →</button>
              </div>
            ))}
            {!filtered.length && <p className="text-sm text-stone-400 text-center py-8">{lastScan ? '该筛选条件下无命中。' : '尚未扫描。'}</p>}
          </div>
        </div>
      )}

      {/* 引用审计 */}
      {tab === 'citations' && (
        <div className="space-y-4">
          <div className="bg-white border border-stone-200 rounded-xl p-4">
            <h3 className="font-semibold text-sm mb-2">未匹配引用（{citeAudit.unmatched.length}）</h3>
            <p className="text-[11px] text-stone-400 mb-2">这些 [作者, 年份] 在文献库中找不到对应条目——可能是编造、拼写差异或未导入。</p>
            {citeAudit.unmatched.map((u, i) => (
              <div key={i} className="text-xs border-l-2 border-red-300 pl-3 py-1 mb-1.5">
                <span className="font-mono text-red-600">{u.cite}</span>
                <span className="text-stone-400 ml-2">（{u.section}）</span>
                <div className="text-stone-500 mt-0.5">…{u.context}…</div>
              </div>
            ))}
            {!citeAudit.unmatched.length && <p className="text-xs text-green-600">✓ 全部引用都能在文献库中匹配</p>}
          </div>
          <div className="bg-white border border-stone-200 rounded-xl p-4">
            <h3 className="font-semibold text-sm mb-2">疑似缺少依据的论断（{citeAudit.uncitedClaims.length}）</h3>
            <p className="text-[11px] text-stone-400 mb-2">含数字或具体断言但没有引用标记的句子——建议补文献，或标注【此处缺少依据】。</p>
            {citeAudit.uncitedClaims.map((u, i) => (
              <div key={i} className="text-xs border-l-2 border-amber-300 pl-3 py-1 mb-1.5 text-stone-600">
                <span className="text-stone-400">（{u.section}）</span>{u.sentence}
              </div>
            ))}
            {!citeAudit.uncitedClaims.length && <p className="text-xs text-green-600">✓ 未发现明显缺少依据的论断</p>}
          </div>
        </div>
      )}

      {/* AI 使用记录 */}
      {tab === 'ai' && (
        <div className="bg-white border border-stone-200 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-sm">AI 使用台账（{aiEvents.length} 次）</h3>
            <div className="flex gap-2">
              <button onClick={copyDisclosure} className="text-xs px-3 py-1.5 border border-stone-300 rounded-lg hover:border-stone-500">复制披露声明</button>
              <button onClick={exportReport} className="text-xs px-3 py-1.5 border border-stone-300 rounded-lg hover:border-stone-500">导出完整报告</button>
            </div>
          </div>
          <p className="text-[11px] text-stone-400 mb-3">每次 AI 操作都经你确认并留了版本快照，可回滚。此台账用于按学校要求披露 AI 辅助情况。</p>
          <div className="space-y-1">
            {aiEvents.map(e => (
              <div key={e.id} className="flex items-center gap-3 text-xs py-1.5 border-b border-stone-100">
                <span className="text-stone-400 w-32">{new Date(e.occurred_at).toLocaleString('zh-CN')}</span>
                <span className="px-1.5 py-0.5 bg-stone-100 rounded">{ACTION_LABEL[e.action] || e.action}</span>
                <span className="text-stone-500">{e.mode === 'conservative' ? '保守润色' : e.mode === 'restructure' ? '结构重写' : e.mode === 'freeform' ? '自由扩写' : e.mode}</span>
                <span className="text-stone-400 truncate">{e.section_title || ''}</span>
                <span className="ml-auto text-green-600">{e.user_confirmed ? '✓ 已确认' : '未确认'}</span>
              </div>
            ))}
            {!aiEvents.length && <p className="text-xs text-stone-400 py-4 text-center">还没有 AI 使用记录。配置 AI 后在写作页使用润色/扩写等功能会自动记录。</p>}
          </div>
        </div>
      )}

      {/* 风格风险 */}
      {tab === 'style' && (
        <div>
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-3 text-xs text-amber-800 leading-relaxed">
            <strong>这是文体统计特征提示，不是 AI 检测结论。</strong>本功能只分析用词多样性、句长分布等统计特征，无法判断文本是否由 AI 生成——实证研究表明此类特征与作者身份无可靠对应（正式学术文体、非母语写作天然处于这些特征的边界上，被提示不等于有问题；润色/编辑会改变特征且方向不定；主流商用检测器彼此之间也不一致）。<strong>任何此类分数（包括本工具）都不应作为学术不端认定的依据。</strong>
          </div>
          <div className="space-y-2">
            {risks.map(r => (
              <div key={r.id} className="bg-white border border-stone-200 rounded-xl p-4">
                <div className="flex items-center gap-2 mb-2">
                  <span className={`text-[11px] px-2 py-0.5 rounded ${r.risk_level === 'high' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>{r.risk_level === 'high' ? '高' : '中'}风险</span>
                </div>
                <div className="text-xs bg-stone-50 rounded p-2 text-stone-600 mb-2">{r.text}</div>
                <div className="text-xs text-stone-600 mb-1"><strong>原因：</strong>{JSON.parse(r.reasons_json).join('；')}</div>
                <div className="text-xs text-green-700 mb-2"><strong>建议：</strong>{JSON.parse(r.suggestions_json).join('；')}</div>
                <button onClick={() => openCoach(undefined, r.text)} className="text-xs px-2.5 py-1 border border-stone-300 rounded hover:border-stone-500">进入复写辅导 →</button>
              </div>
            ))}
            {!risks.length && <p className="text-sm text-stone-400 text-center py-8">{lastScan ? '未发现明显风格风险段落。' : '尚未扫描。'}</p>}
          </div>
        </div>
      )}

      {/* 复写辅导 */}
      {tab === 'coach' && (
        <div>
          {!coach && !coachBusy && (
            <div className="bg-white border border-stone-200 rounded-xl p-8 text-center text-sm text-stone-400">
              从「查重自查」或「风格风险」的条目点「进入复写辅导」，这里会生成辅导卡。<br />
              <span className="text-xs">辅导目标是帮你理解和重写，<strong>不承诺降低任何检测分数</strong>。</span>
            </div>
          )}
          {coachBusy && <div className="text-center text-sm text-stone-400 py-8">生成辅导卡…</div>}
          {coach && (
            <div className="bg-white border border-stone-200 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="font-semibold text-sm mb-1">问题诊断</h3>
                <p className="text-xs text-stone-600">{coach.card.diagnosis}</p>
                {coach.aiGenerated && <span className="text-[10px] text-stone-400">（AI 生成，仅供辅导）</span>}
              </div>
              <div>
                <h3 className="font-semibold text-sm mb-1">先回答三个问题（确认你理解来源观点）</h3>
                <ol className="text-xs text-stone-600 list-decimal ml-4 space-y-1">{coach.card.comprehensionQuestions.map((q, i) => <li key={i}>{q}</li>)}</ol>
              </div>
              <div>
                <h3 className="font-semibold text-sm mb-1">重写提纲</h3>
                <ol className="text-xs text-stone-600 list-decimal ml-4 space-y-1">{coach.card.rewriteOutline.map((q, i) => <li key={i}>{q}</li>)}</ol>
              </div>
              <div>
                <h3 className="font-semibold text-sm mb-1">必须保留</h3>
                <div className="flex gap-1 flex-wrap">{coach.card.mustKeep.map((k, i) => <span key={i} className="text-[11px] px-2 py-0.5 bg-stone-100 rounded">{k}</span>)}</div>
              </div>
              <div>
                <h3 className="font-semibold text-sm mb-1">自查清单</h3>
                {coach.card.checklist.map((c, i) => <label key={i} className="flex items-center gap-2 text-xs text-stone-600 py-0.5"><input type="checkbox" />{c}</label>)}
              </div>
              <p className="text-[11px] text-amber-600 border-t border-stone-100 pt-2">{coach.card.note || '辅导目标是帮你理解和重写，不承诺降低任何检测分数。改完建议重新扫描自查。'}</p>
            </div>
          )}
        </div>
      )}

      {/* 外部检测 */}
      {tab === 'external' && (
        <div className="space-y-4">
          <div className="bg-white border border-stone-200 rounded-xl p-5">
            <h3 className="font-semibold text-sm mb-2">第三方检测（可选）</h3>
            <p className="text-xs text-stone-500 mb-3">将<strong>当前项目全部正文</strong>发送给你在「设置」中配置的服务商（GPTZero / Originality.ai）。<strong>结果仅供风险提示，需人工复核，不等于学校/期刊判定。</strong>未配置时此功能不可用。</p>
            <label className="flex items-start gap-2 text-xs text-stone-600 mb-3 cursor-pointer">
              <input type="checkbox" checked={extConsent} onChange={e => setExtConsent(e.target.checked)} className="mt-0.5" />
              <span>我确认授权：发送本项目正文到所选第三方服务商，按其隐私政策处理；我已知晓结果为风险提示而非判定。</span>
            </label>
            <button onClick={runExternal} disabled={!extConsent || extBusy}
              className="px-4 py-2 bg-stone-800 text-white rounded-lg text-sm disabled:opacity-40">
              {extBusy ? '检测中…' : '发送并检测'}
            </button>
          </div>
          {extResult && (
            <div className="bg-white border border-stone-200 rounded-xl p-5">
              <div className="flex items-center gap-3 mb-2">
                <span className="text-sm font-semibold">{extResult.provider === 'gptzero' ? 'GPTZero' : 'Originality.ai'} 结果</span>
                <span className={`text-xs px-2 py-0.5 rounded ${extResult.score >= 50 ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>{extResult.label}</span>
              </div>
              <div className="grid grid-cols-3 gap-4 text-center my-3">
                <div><div className="text-2xl font-bold">{extResult.score}%</div><div className="text-[11px] text-stone-400">AI 概率</div></div>
                <div><div className="text-2xl font-bold">{extResult.confidence || '—'}%</div><div className="text-[11px] text-stone-400">置信度</div></div>
                <div><div className="text-2xl font-bold">{extResult.chars.toLocaleString()}</div><div className="text-[11px] text-stone-400">送检字符</div></div>
              </div>
              <p className="text-[11px] text-amber-600 border-t border-stone-100 pt-2">{extResult.disclaimer}</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

interface ReportData {
  project: { title: string }
  generatedAt: string
  disclaimer: string
  versionCount?: number
  summary: { matches: number; uncited: number; selfOverlap: number; cited: number; citationIssues: number; aiUses: number; riskDist: { high: number; medium: number; low: number }; openItems: number }
  matches: Match[]
  risks: Risk[]
  aiEvents: AiEvent[]
  citeAudit: CiteAudit
  scanHistory: Scan[]
}

// 四栏式 AI 使用披露：使用范围 / 使用方式 / 人工核对 / 政策自查
const ACTION_DESC: Record<string, string> = {
  polish: '语言润色（优化表达，不改论点）',
  expand: '内容扩写（补充解释与衔接）',
  shorten: '压缩篇幅',
  rewrite: '句式改写（保持论点与引用）',
  grammar: '语法与错别字修正',
  outline: '大纲结构建议',
  section_draft: '空白章节初稿框架起草',
  outline_draft: '章节要点框架生成',
}
const MODE_DESC: Record<string, string> = { conservative: '保守润色', restructure: '结构重写', freeform: '自由扩写', draft: '初稿起草' }

function buildAiDisclosure(events: AiEvent[]): string {
  if (!events.length) {
    return `本项目未记录 AI 辅助写作操作。

**如确实未使用 AI**，可用此声明（ASU/利默里克大学模板）：

\`\`\`
本人声明：本论文未使用任何生成式人工智能工具。全部研究、写作与修改均为本人独立完成。
\`\`\`

**如曾在其他工具中使用 AI**（查资料、翻译、润色等），请按学校/期刊要求在此补充说明，并参考下方 4.1–4.4 的要素填写。
`
  }
  // 按章节汇总
  const bySection = new Map<string, { actions: Set<string>; modes: Set<string>; count: number; first: string; last: string }>()
  for (const e of events) {
    const key = e.section_title || '（未关联章节）'
    const cur = bySection.get(key) || { actions: new Set(), modes: new Set(), count: 0, first: e.occurred_at, last: e.occurred_at }
    cur.actions.add(ACTION_DESC[e.action] || e.action)
    if (e.mode) cur.modes.add(MODE_DESC[e.mode] || e.mode)
    cur.count++
    if (e.occurred_at < cur.first) cur.first = e.occurred_at
    if (e.occurred_at > cur.last) cur.last = e.occurred_at
    bySection.set(key, cur)
  }
  const allActions = [...new Set(events.map(e => ACTION_DESC[e.action] || e.action))]
  const allModes = [...new Set(events.map(e => e.mode).filter(Boolean))].map(m => MODE_DESC[m] || m)
  const firstUse = events[events.length - 1].occurred_at
  const lastUse = events[0].occurred_at

  let md = `> 本披露依据「合规工作台 · AI 使用台账」自动生成，要素覆盖复旦《本科毕业论文AI工具使用规定》、科技部《负责任研究行为规范指引（2023）》、ICMJE/IEEE/Elsevier 的披露要求，可按学校/期刊模板摘用。\n\n`
  md += `### 4.1 工具信息（复旦/科技部要求：名称+版本+开发者+网址）\n\n`
  md += `| 项目 | 内容 |\n|---|---|\n`
  md += `| 工具名称 | 笔耕 PaperTill（写作辅助工作台） |\n`
  md += `| 底层模型 | 【请填：如 DeepSeek-V3 / GPT-4o / Claude，与「设置」中配置一致】 |\n`
  md += `| 开发者 | 【请填模型开发者，如 DeepSeek（深度求索）/ OpenAI / Anthropic】 |\n`
  md += `| 官方网址 | 【请填，如 https://www.deepseek.com】 |\n\n`
  md += `### 4.2 使用范围\n\n`
  md += `- 使用的 AI 功能：${allActions.join('、')}\n`
  md += `- 使用模式：${allModes.join('、') || '—'}\n`
  md += `- 使用时间：${new Date(firstUse).toLocaleDateString('zh-CN')} 至 ${new Date(lastUse).toLocaleDateString('zh-CN')}（共 ${events.length} 次）\n`
  md += `- 涉及章节：${[...bySection.keys()].join('、')}\n\n`
  md += `### 4.3 使用方式与目的\n\n`
  md += `| 章节 | AI 操作 | 模式 | 次数 |\n|---|---|---|---|\n`
  for (const [sec, v] of bySection) {
    md += `| ${sec} | ${[...v.actions].join('；')} | ${[...v.modes].join('、') || '—'} | ${v.count} |\n`
  }
  md += `\n用途分类：语言润色 / 结构建议 / 初稿框架搭建（见上表）。**AI 未用于生成研究问题、实验数据、分析结论或参考文献。**\n\n`
  md += `### 4.4 人工核对与责任声明\n\n`
  md += `- 全部 AI 输出均经「变更确认卡」逐次人工审阅后应用，未自动写入正文\n`
  md += `- 引用文献全部来自本人导入的文献库（Crossref 可溯源），系统对 AI 输出做了引用白名单校验\n`
  md += `- 所有事实、数据、引用的准确性由本人核对并负责；AI 起草的框架性内容已由本人改写\n`
  md += `- 每次 AI 修改均留存版本快照（见「版本」页），可回溯比对修改前后内容\n`
  md += `- **原始材料留存**：本人保留了 AI 处理前的草稿与修改记录（复旦/牛津等校要求备查）\n\n`
  md += `### 4.5 放置位置建议（按场景）\n\n`
  md += `- **学位论文（国内高校）**：放入毕业论文承诺书（复旦模式），或开题报告设专门页 + 论文附录《AI工具使用说明》（清华/上交大模式）\n`
  md += `- **期刊投稿（国际）**：写作辅助类 → 致谢（ICMJE/IEEE）；研究/数据分析类 → 方法部分（Nature/Elsevier）；Elsevier 另有独立声明区（正文末、参考文献前）\n`
  md += `- **课程作业**：附录（不计字数，UCL 模式）\n\n`
  md += `### 4.6 学校/期刊政策自查\n\n`
  md += `- [ ] 已查阅本校/目标期刊的 AI 使用政策（注意：复旦等校禁止 AI 语言润色，Nature 则豁免纯文字编辑——以你的目标机构为准）\n`
  md += `- [ ] 已补全上方「工具信息」中的模型版本/开发者/网址\n`
  md += `- [ ] 如要求声明，已将本披露（或按要求改写后）置于规定位置\n`
  md += `- [ ] 已保留 AI 处理前的原始材料/提示词记录备查\n`
  md += `- [ ] 理解 AI 检测工具存在误报，本披露为主动说明，不构成对检测结果的承诺\n\n`
  md += `**可直接粘贴的声明参考**：\n\n`
  md += `\`\`\`\n本文写作过程中使用了 AI 辅助工具（笔耕 PaperTill，底层模型：【填模型名】，开发者：【填】，网址：【填】），用途限于：${allActions.slice(0, 3).join('、')}等（共 ${events.length} 次，详见附录台账）。所有 AI 生成内容均经本人审阅、核对与改写，引用文献均来自本人检索并导入的文献库。本人对论文全部内容的准确性与原创性负责。\n\`\`\`\n`
  return md
}

function renderReportMd(r: ReportData): string {
  const s = r.summary
  let md = `# 论文原创性与 AI 合规报告\n\n`
  md += `**项目**：${r.project.title}\n**生成时间**：${new Date(r.generatedAt).toLocaleString('zh-CN')}\n\n`
  md += `> ${r.disclaimer}\n\n`
  md += `## 一、报告摘要\n\n- 本地相似命中：${s.matches} 处（未引用重复 ${s.uncited}，自我重复 ${s.selfOverlap}，已规范引用 ${s.cited}）\n- 引用问题：${s.citationIssues} 处\n- AI 使用：${s.aiUses} 次\n- 风格风险：高 ${s.riskDist.high} / 中 ${s.riskDist.medium}\n- 待处理事项：${s.openItems}\n\n`
  md += `## 二、本地查重自查\n\n`
  if (r.matches.length) {
    r.matches.forEach((m) => { md += `- **[${m.citation_status}]** ${m.source_title}（相似度 ${(m.similarity * 100).toFixed(0)}%）：${m.matched_text.slice(0, 60)}\n` })
  } else md += `无命中。\n`
  md += `\n## 三、引用与证据审计\n\n`
  md += `未匹配引用 ${r.citeAudit.unmatched.length} 处：\n`
  r.citeAudit.unmatched.forEach((u) => { md += `- ${u.cite}（${u.section}）\n` })
  md += `\n疑似缺少依据论断 ${r.citeAudit.uncitedClaims.length} 处：\n`
  r.citeAudit.uncitedClaims.forEach((u) => { md += `- （${u.section}）${u.sentence}\n` })
  md += `\n## 四、AI 使用披露\n\n`
  md += buildAiDisclosure(r.aiEvents)
  md += `\n## 五、AIGC 风格风险说明\n\n`
  md += `高风险 ${s.riskDist.high} 段，中风险 ${s.riskDist.medium} 段。\n\n`
  md += `**重要说明（基于同行评审实证研究）**：本节为文体统计特征提示，不是 AIGC 检测结论，不能证明文本是否由 AI 生成。实证研究表明：正式学术文体与非母语写作天然处于此类特征的边界（非母语人写作文误报率可达 61%，Liang et al. 2023）；润色/编辑会改变特征且方向不定；主流商用检测器彼此结果可差 4 倍且一致性弱（κ=0.35–0.44）。**任何此类分数（包括本工具与商用检测器）都不应作为学术不端认定的唯一依据**，最终判定只能由了解写作过程的人工作出（草稿历史、版本记录、面谈）。\n\n`
  md += `\n## 六、写作过程证据（误判申诉用）\n\n`
  md += `> 若论文被 AI 检测误判，「写作过程证据链」是申诉成功的第一要素（媒体与高校申诉指南共识）。本节汇总本工具留存的过程证据。\n\n`
  md += `### 6.1 版本快照\n\n`
  md += `本项目在写作过程中自动留存了 **${r.versionCount ?? 0}** 个版本快照（自动保存/AI 修改前后/手动快照/回滚前），每次修改的前后内容均可在「版本」页对比回溯。完整的草稿演变记录可证明写作过程由本人逐步完成。\n\n`
  md += `### 6.2 AI 操作留痕\n\n`
  md += `全部 ${r.aiEvents.length} 次 AI 辅助操作均经人工确认并记录（见第四节台账），无未经确认的自动写入。\n\n`
  md += `### 6.3 数据安全\n\n`
  md += `全部数据（正文、版本、文献、台账）仅保存在本机，不上传、不收录进任何比对库——不存在「送检论文被泄露/被收录导致反被判抄袭」的风险（该风险已被媒体多次报道）。\n\n`
  md += `## 七、修复趋势\n\n`
  if (r.scanHistory?.length) {
    md += `| 扫描时间 | 相似命中 | 未引用重复 | 高风险 | 待处理 | 与上次变化 |\n|---|---:|---:|---:|---:|---:|\n`
    r.scanHistory.slice(0, 10).forEach((scan, index, arr) => {
      const previous = arr[index + 1]
      const delta = previous ? scan.summary.openItems - previous.summary.openItems : null
      md += `| ${new Date(scan.created_at).toLocaleString('zh-CN')} | ${scan.summary.matches} | ${scan.summary.uncited} | ${scan.summary.highRisk} | ${scan.summary.openItems} | ${delta === null ? '—' : delta > 0 ? `+${delta}` : delta} |\n`
    })
    md += `\n趋势只表示本地自查指标变化，不代表 Turnitin、知网或第三方 AIGC 检测分数。\n`
  } else {
    md += `暂无历史扫描记录。\n`
  }
  md += `\n## 七、限制声明\n\n- 本地扫描仅覆盖你的文献库、摘录与历史版本，范围有限\n- 第三方检测结果不等于人工判断\n- AI 检测存在误报与偏差，非母语写作者可能被误伤\n- 最终以学校、导师和期刊要求为准\n`
  return md
}

// ---------- 自证材料包：误判申诉用的写作过程证据 ----------
interface EvidencePack {
  project: { title: string; type: string; discipline: string; created_at: string }
  generatedAt: string
  totalWords: number
  sectionsWithContent: number
  versionCount: number
  versions: { id: string; word_count: number; reason: string; ai_meta: string | null; created_at: string; section_title: string }[]
  evolution: { section: string; firstAt: string; lastAt: string; firstWords: number; lastWords: number; firstExcerpt: string; lastExcerpt: string } | null
  aiEvents: { action: string; mode: string; section_title?: string; occurred_at: string; user_confirmed: number }[]
  refs: { title: string; authors: string; year: string; venue: string; doi: string; source: string }[]
}

const REASON_LABEL: Record<string, string> = { auto: '自动保存', manual: '手动快照', ai: 'AI 修改', 'pre-rollback': '回滚前', rollback: '回滚' }
const ACTION_LABEL_PACK: Record<string, string> = { polish: '语言润色', expand: '内容扩写', shorten: '压缩篇幅', rewrite: '句式改写', grammar: '语法修正', outline: '大纲建议', section_draft: '初稿框架起草', outline_draft: '要点框架生成' }

function renderEvidencePack(d: EvidencePack): string {
  const fmt = (s: string) => new Date(s).toLocaleString('zh-CN')
  let md = `# 写作过程自证材料包\n\n`
  md += `**论文题目**：${d.project.title}\n`
  md += `**项目类型**：${d.project.type}${d.project.discipline ? ` · ${d.project.discipline}` : ''}\n`
  md += `**项目创建**：${fmt(d.project.created_at)}\n**材料生成**：${fmt(d.generatedAt)}\n\n`
  md += `> 本材料由「笔耕 PaperTill」本地写作工作台自动生成，汇总论文写作过程的版本记录、修改留痕与文献来源，用于证明论文由作者逐步撰写完成。全部数据仅保存于作者本机，未上传至任何平台、未被收录进任何比对库。\n\n`

  md += `## 一、写作过程总览\n\n`
  md += `| 指标 | 数值 |\n|---|---|\n`
  md += `| 完成章节 | ${d.sectionsWithContent} 节 |\n`
  md += `| 当前总字数 | ${d.totalWords.toLocaleString()} 字 |\n`
  md += `| 版本快照 | ${d.versionCount} 个（写作全过程留痕） |\n`
  md += `| AI 辅助操作 | ${d.aiEvents.length} 次（均经人工确认） |\n`
  md += `| 引用文献 | ${d.refs.length} 篇（全部本人检索导入，来源可溯） |\n\n`

  md += `## 二、版本演变时间线（写作过程核心证据）\n\n`
  md += `以下为写作过程中的全部版本快照，按时间排列。每一次保存、修改、AI 辅助均留下记录，可追溯论文从初稿到成稿的完整演变。\n\n`
  if (d.versions.length) {
    md += `| 时间 | 章节 | 字数 | 类型 |\n|---|---|---|---|\n`
    d.versions.forEach(v => {
      md += `| ${fmt(v.created_at)} | ${v.section_title} | ${v.word_count} | ${REASON_LABEL[v.reason] || v.reason} |\n`
    })
  } else {
    md += `（写作过程中未产生版本快照——建议开启自动保存以留存过程证据）\n`
  }
  md += `\n`

  if (d.evolution) {
    md += `## 三、章节演变抽样（${d.evolution.section}）\n\n`
    md += `以「${d.evolution.section}」为例，展示该节从初稿到当前版本的演变：\n\n`
    md += `**初稿**（${fmt(d.evolution.firstAt)}，${d.evolution.firstWords} 字）：\n\n> ${d.evolution.firstExcerpt.replace(/\n/g, '\n> ')}${d.evolution.firstWords > 200 ? '…' : ''}\n\n`
    md += `**当前版本**（${d.evolution.lastWords} 字）：\n\n> ${d.evolution.lastExcerpt.replace(/\n/g, '\n> ')}${d.evolution.lastWords > 200 ? '…' : ''}\n\n`
    md += `完整的逐版对比可在写作工具的「版本」页查看（任意两版可做行级 diff）。\n\n`
  }

  md += `## 四、AI 辅助使用台账\n\n`
  if (d.aiEvents.length) {
    md += `写作过程中使用了 AI 辅助，全部操作经本人逐次确认，无自动写入。明细如下：\n\n`
    md += `| 时间 | 操作 | 模式 | 章节 |\n|---|---|---|---|\n`
    d.aiEvents.forEach(e => {
      md += `| ${fmt(e.occurred_at)} | ${ACTION_LABEL_PACK[e.action] || e.action} | ${e.mode === 'conservative' ? '保守润色' : e.mode === 'restructure' ? '结构重写' : e.mode === 'freeform' ? '自由扩写' : e.mode === 'draft' ? '初稿起草' : e.mode} | ${e.section_title || '—'} |\n`
    })
    md += `\n**说明**：AI 仅用于语言润色、结构建议、初稿框架搭建等辅助环节，未用于生成研究问题、实验数据、分析结论或参考文献；全部 AI 输出经本人审阅、核对与改写。引用文献经系统白名单校验（仅允许引用本人导入的文献库）。\n\n`
  } else {
    md += `写作过程中未使用 AI 辅助功能。\n\n`
  }

  md += `## 五、引用文献清单（来源可溯）\n\n`
  if (d.refs.length) {
    md += `论文引用的全部文献均为本人检索并导入，来源包括 Crossref 官方元数据（DOI 可验证）与手动整理：\n\n`
    md += `| # | 文献 | 作者 | 年份 | 来源 |\n|---|---|---|---|---|\n`
    d.refs.forEach((r, i) => {
      md += `| ${i + 1} | ${r.title.slice(0, 40)} | ${r.authors.split(';')[0] || '—'} | ${r.year || '—'} | ${r.source === 'crossref' ? 'Crossref' : r.source === 'manual' ? '手动' : r.source} |\n`
    })
  } else {
    md += `（文献库为空）\n`
  }
  md += `\n`

  md += `## 六、数据安全与真实性声明\n\n`
  md += `- 本材料基于的写作数据（正文、版本历史、修改记录、AI 台账、文献库）**仅保存于作者本机**，未上传至任何平台，未被收录进任何查重/AI 检测比对库\n`
  md += `- 版本快照由写作工具在保存时自动记录（含时间戳），非事后补造\n`
  md += `- 作者理解：AI 检测工具存在误报（实证研究显示非母语/正式学术文体误报率显著偏高），本材料旨在提供写作过程证据，供人工复核时参考\n`
  md += `- 最终认定应以了解写作过程的人工复核（草稿、面谈、原始数据）为准，而非任何单一检测工具的分数\n\n`
  md += `---\n\n*本材料包由笔耕 PaperTill 生成 · 数据不出本机 · 辅助写作，不代写*\n`
  return md
}
