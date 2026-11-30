'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'

interface Project {
  id: string; title: string; type: string; discipline: string; deadline: string; updated_at: string; format_style: string
}
interface Stats { projects: number; refs: number; words: number; versions: number; aiUses: number; scans: number }

const TYPE_NAMES: Record<string, string> = { course: '课程论文', thesis: '毕业论文', journal: '期刊论文', report: '研究报告' }

// 功能矩阵：对应墨得问题的功能入口区，全部指向已有合规功能
const FEATURES = [
  { icon: '✍️', title: '分节写作', desc: '按章节推进，AI 润色需你确认，全程留版本快照', href: 'write', tag: '' },
  { icon: '🛡️', title: '原创性自查', desc: '比对文献库、摘录与历史版本，命中给解释', href: 'integrity', tag: 'FREE' },
  { icon: '🔍', title: '引用审计', desc: '未匹配引用、缺少依据论断逐项列出', href: 'integrity', tag: 'FREE' },
  { icon: '📚', title: '文献工具', desc: 'DOI/PDF/BibTeX 导入，引用只认你的文献库', href: 'library', tag: '' },
  { icon: '🗺️', title: '大纲搭建', desc: '类型模板或 AI 生成，拖拽排序，逐节绑文献', href: 'outline', tag: '' },
  { icon: '📊', title: '风格风险自查', desc: '句长/词汇/模板词启发式提示，非检测结论', href: 'integrity', tag: 'FREE' },
  { icon: '📤', title: '多格式导出', desc: 'Markdown / Word / 修改说明 / 合规报告', href: 'export', tag: '' },
  { icon: '🧭', title: '复写辅导', desc: '理解来源观点后用自己的话重写，不降检测分', href: 'integrity', tag: '' },
]

// 结构模板：给章节骨架与写作要点，不给成品正文
const TEMPLATES = [
  {
    type: 'thesis', name: '毕业论文 · 标准结构', words: '约 8-15 章',
    outline: ['摘要与关键词', '第一章 绪论（背景/现状/内容安排）', '第二章 理论与技术基础', '第三章 方法/系统设计', '第四章 实验与结果分析', '第五章 结论与展望', '参考文献'],
    points: '每章给出 2-4 个必须回答的问题；绪论需绑定 5+ 篇文献',
  },
  {
    type: 'journal', name: '期刊论文 · IMRaD', words: '约 6-8 节',
    outline: ['Abstract', 'Introduction（问题与贡献）', 'Related Work（缺口定位）', 'Method', 'Experiments', 'Discussion', 'Conclusion'],
    points: 'Introduction 末尾需明确贡献列表；Related Work 按主题分组而非逐篇罗列',
  },
  {
    type: 'course', name: '课程论文 · 五段式', words: '约 5 章',
    outline: ['引言', '相关工作', '方法', '实验与分析', '结论'],
    points: '适合 3000-8000 字；每节绑定 2-3 篇核心文献即可',
  },
  {
    type: 'report', name: '开题报告 · 论证导向', words: '约 4 部分',
    outline: ['研究背景与意义', '国内外研究现状（文献缺口）', '研究内容与技术路线', '进度安排与预期成果'],
    points: '核心是"缺口论证"：现有研究没解决什么、为什么你能解决',
  },
]

export default function Home() {
  const [projects, setProjects] = useState<Project[]>([])
  const [stats, setStats] = useState<Stats | null>(null)
  const [title, setTitle] = useState('')
  const [type, setType] = useState('course')
  const [creating, setCreating] = useState(false)
  const [showTpl, setShowTpl] = useState<string | null>(null)
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null)
  const router = useRouter()

  useEffect(() => {
    fetch('/api/projects').then(r => r.json()).then(setProjects)
    fetch('/api/stats').then(r => r.json()).then(setStats).catch(() => {})
    fetch('/api/settings').then(r => r.json()).then(s => setAiConfigured(s.ai_provider !== 'none')).catch(() => {})
  }, [])

  const create = async () => {
    if (!title.trim()) return alert('先输入论文题目')
    setCreating(true)
    const r = await fetch('/api/projects', { method: 'POST', body: JSON.stringify({ title: title.trim(), type }) })
    const j = await r.json().catch(() => ({}))
    setCreating(false)
    if (!r.ok || !j.id) return alert(j.error || '创建失败，请重试')
    router.push(`/p/${j.id}`)
  }

  const applyTemplate = async (tplType: string) => {
    if (!title.trim()) return alert('先在上方输入论文题目，再套用模板')
    setCreating(true)
    // 创建时会按类型自动套用模板（含每节写作要求），无需再单独请求
    const r = await fetch('/api/projects', { method: 'POST', body: JSON.stringify({ title: title.trim(), type: tplType }) })
    const j = await r.json().catch(() => ({}))
    setCreating(false)
    if (!r.ok || !j.id) { return alert(j.error || '创建失败') }
    router.push(`/p/${j.id}/outline`)
  }

  return (
    <div className="min-h-screen bg-stone-50">
      {/* 顶部条 */}
      <header className="bg-white border-b border-stone-200">
        <div className="max-w-5xl mx-auto px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-lg font-bold text-stone-800">笔耕</span>
            <span className="text-xs text-stone-400">PaperTill · 本地优先</span>
          </div>
          <nav className="flex items-center gap-4 text-sm text-stone-500">
            <Link href="#templates" className="hover:text-stone-800">写作模板</Link>
            <a href="#my" className="hover:text-stone-800">我的创作</a>
            <Link href="/settings" className="hover:text-stone-800">设置</Link>
          </nav>
        </div>
      </header>

      {/* Hero：选题引导 */}
      <section className="bg-white border-b border-stone-200">
        <div className="max-w-3xl mx-auto px-6 py-14 text-center">
          {aiConfigured === false && (
            <Link href="/settings" className="block mb-5 bg-blue-50 border border-blue-300 rounded-xl px-4 py-3 text-left hover:bg-blue-100 transition group">
              <div className="flex items-center gap-2 text-sm font-semibold text-blue-800">
                🔑 还没配置 AI —— 点这里填你自己的 API Key
                <span className="group-hover:translate-x-0.5 transition">→</span>
              </div>
              <p className="text-xs text-blue-600 mt-1">用你自己的 DeepSeek / OpenAI / Claude / Ollama Key，只存本机、直连服务商。不配也能用：文献、大纲、写作、自查全部本地功能不受影响。</p>
            </Link>
          )}
          <h1 className="text-3xl font-bold text-stone-800 mb-2">把论文想清楚，再写明白</h1>
          <p className="text-sm text-stone-500 mb-8">输入题目，先搭结构、备文献、分节写——AI 只做教练，不做枪手</p>
          <div className="bg-white border border-stone-300 rounded-2xl p-2 shadow-sm flex flex-col sm:flex-row gap-2">
            <select value={type} onChange={e => setType(e.target.value)}
              className="sm:w-36 border-0 border-r border-stone-200 px-3 py-3 text-sm bg-white rounded-xl sm:rounded-r-none focus:outline-none">
              {Object.entries(TYPE_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <input value={title} onChange={e => setTitle(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && create()}
              className="flex-1 px-3 py-3 text-sm focus:outline-none"
              placeholder="输入创作主题，例如：人工智能在医疗行业的应用研究" />
            <button onClick={create} disabled={creating || !title.trim()}
              className="px-6 py-3 bg-stone-800 text-white rounded-xl text-sm font-medium hover:bg-stone-700 disabled:opacity-40 whitespace-nowrap">
              {creating ? '创建中…' : '开始创作 →'}
            </button>
          </div>
          <p className="text-[11px] text-stone-400 mt-3">创建后进入写作向导：构思澄清 → 文献准备 → 大纲生成 → 分节写作。没有「一键生成全文」——那是代写，不是辅助。</p>
        </div>
      </section>

      {/* 功能矩阵 */}
      <section className="max-w-5xl mx-auto px-6 py-10">
        <h2 className="text-lg font-semibold mb-1">选择功能</h2>
        <p className="text-xs text-stone-400 mb-4">覆盖选题 → 文献 → 大纲 → 写作 → 自查 → 导出全流程</p>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {FEATURES.map(f => (
            <div key={f.title} className="relative bg-white border border-stone-200 rounded-xl p-4 hover:border-stone-400 transition group">
              {f.tag && <span className="absolute top-2 right-2 text-[10px] px-1.5 py-0.5 bg-green-100 text-green-700 rounded font-medium">{f.tag}</span>}
              <div className="text-xl mb-1.5">{f.icon}</div>
              <div className="font-medium text-sm mb-1">{f.title}</div>
              <p className="text-[11px] text-stone-400 leading-relaxed">{f.desc}</p>
              {projects.length > 0 && f.href && (
                <Link href={`/p/${projects[0].id}/${f.href}`} className="absolute inset-0" aria-label={f.title} />
              )}
            </div>
          ))}
        </div>
        {!projects.length && <p className="text-[11px] text-stone-400 mt-2">创建一个项目后，以上功能即可从卡片直接进入。</p>}
      </section>

      {/* 平台实况（真实本地数据） */}
      {stats && (
        <section className="max-w-5xl mx-auto px-6 pb-10">
          <div className="bg-white border border-stone-200 rounded-xl p-5">
            <div className="flex items-center gap-2 mb-3">
              <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
              <span className="text-xs font-semibold text-stone-500">本机实况 · 数据不出你的电脑</span>
            </div>
            <div className="grid grid-cols-3 md:grid-cols-6 gap-4 text-center">
              {[
                [stats.projects, '论文项目'], [stats.refs, '文献条目'], [stats.words.toLocaleString(), '累计字数'],
                [stats.versions, '版本快照'], [stats.aiUses, 'AI 辅助(留痕)'], [stats.scans, '自查扫描'],
              ].map(([num, label]) => (
                <div key={label as string}>
                  <div className="text-xl font-bold text-stone-800">{num}</div>
                  <div className="text-[11px] text-stone-400 mt-0.5">{label}</div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 写作模板库 */}
      <section id="templates" className="max-w-5xl mx-auto px-6 pb-10">
        <h2 className="text-lg font-semibold mb-1">写作模板库</h2>
        <p className="text-xs text-stone-400 mb-4">结构骨架 + 每节写作要点——给方法，不给成品。填入题目后一键套用。</p>
        <div className="grid md:grid-cols-2 gap-3">
          {TEMPLATES.map(t => (
            <div key={t.type} className="bg-white border border-stone-200 rounded-xl p-5 hover:border-stone-400 transition">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-semibold text-sm">{t.name}</h3>
                <span className="text-[11px] text-stone-400">{t.words}</span>
              </div>
              <button onClick={() => setShowTpl(showTpl === t.type ? null : t.type)} className="text-xs text-stone-500 hover:text-stone-800 mb-2">
                {showTpl === t.type ? '收起结构 ↑' : '查看章节结构 ↓'}
              </button>
              {showTpl === t.type && (
                <ol className="text-xs text-stone-600 space-y-1 mb-3 border-l-2 border-stone-200 pl-3">
                  {t.outline.map((o, i) => <li key={i}>{o}</li>)}
                </ol>
              )}
              <p className="text-[11px] text-stone-400 mb-3">要点：{t.points}</p>
              <button onClick={() => applyTemplate(t.type)} disabled={creating}
                className="text-xs px-3 py-1.5 border border-stone-300 rounded-lg hover:border-stone-600 disabled:opacity-40">
                用此模板创建 →
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* 我的创作 */}
      <section id="my" className="max-w-5xl mx-auto px-6 pb-10">
        <h2 className="text-lg font-semibold mb-4">我的创作</h2>
        <div className="grid gap-3">
          {projects.map(p => (
            <Link key={p.id} href={`/p/${p.id}`}
              className="bg-white border border-stone-200 rounded-xl p-4 hover:border-stone-400 transition group">
              <div className="flex items-center justify-between">
                <span className="font-semibold group-hover:text-stone-950">{p.title}</span>
                <span className="text-xs text-stone-400">{TYPE_NAMES[p.type] || p.type}</span>
              </div>
              <div className="flex gap-4 text-xs text-stone-400 mt-1">
                {p.discipline && <span>{p.discipline}</span>}
                {p.deadline && <span>截止 {p.deadline}</span>}
                <span>更新于 {new Date(p.updated_at).toLocaleDateString('zh-CN')}</span>
              </div>
            </Link>
          ))}
          {!projects.length && <p className="text-sm text-stone-400 text-center py-8">还没有论文项目。在上方输入题目开始，或从模板库套用结构。</p>}
        </div>
      </section>

      {/* 信任背书 */}
      <section className="border-t border-stone-200 bg-white">
        <div className="max-w-5xl mx-auto px-6 py-8 grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
          {[
            ['🔒', '本地优先 · 不收录', '数据只存本机，不上传、不进任何比对库——无送检泄露风险'],
            ['🧾', '写作过程证据', '版本历史+修改留痕=误判申诉的第一证据（媒体与高校指南共识）'],
            ['🚫', '引用防幻觉', '引用只认你的文献库与 Crossref 实时查询'],
            ['📜', '合规设计', '不做代写、不降检测分，按学校政策披露'],
          ].map(([icon, title, desc]) => (
            <div key={title as string}>
              <div className="text-xl mb-1">{icon}</div>
              <div className="text-sm font-medium">{title}</div>
              <div className="text-[11px] text-stone-400 mt-0.5">{desc}</div>
            </div>
          ))}
        </div>
        <div className="border-t border-stone-100 py-4 text-center text-[11px] text-stone-400">
          笔耕 PaperTill · 辅助思考与表达，不代写
        </div>
      </section>
    </div>
  )
}
