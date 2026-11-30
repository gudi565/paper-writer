'use client'
import { useEffect, useState, useCallback, useRef } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { computeReorder, persistReorder } from '@/lib/outlineReorder'

interface Node { id: string; parent_id: string | null; title: string; level: number; order_no: number; requirements: string; ref_ids: string; word_count?: number }
interface Ref { id: string; title: string; authors: string; year: string }

const AI_ACTIONS = [
  ['polish', '润色', '优化表达，不改内容'],
  ['expand', '扩写', '补充论证与衔接'],
  ['shorten', '缩写', '压缩到六成'],
  ['rewrite', '改写', '换表达保论点'],
  ['grammar', '语法', '只纠错不改写'],
] as const
const MODES = [['conservative', '保守润色'], ['restructure', '结构重写'], ['freeform', '自由扩写']] as const

export default function Write() {
  const { id } = useParams<{ id: string }>()
  const sp = useSearchParams()
  const [nodes, setNodes] = useState<Node[]>([])
  const [refs, setRefs] = useState<Ref[]>([])
  const [cur, setCur] = useState<string | null>(null)
  const [content, setContent] = useState('')
  const [saved, setSaved] = useState(true)
  const [aiOn, setAiOn] = useState(false)
  const [polishAllowed, setPolishAllowed] = useState(true)
  const [mode, setMode] = useState<string>('conservative')
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<{ action: string; output: string; label: string; citationCheck: { ok: boolean; violations: string[] } } | null>(null)
  const [insertRef, setInsertRef] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropHint, setDropHint] = useState<{ id: string; pos: 'before' | 'after' } | null>(null)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const initialLoad = useRef(true)

  const curNode = nodes.find(n => n.id === cur)
  const tops = nodes.filter(n => !n.parent_id).sort((a, b) => a.order_no - b.order_no)
  const childrenOf = (pid: string) => nodes.filter(n => n.parent_id === pid).sort((a, b) => a.order_no - b.order_no)

  const loadList = useCallback(async () => {
    const ns = await fetch(`/api/outline?project_id=${id}`).then(r => r.json())
    setNodes(ns)
    const target = sp.get('sec') || ns.find((n: Node) => !n.parent_id)?.id
    if (target && !cur) setCur(target)
  }, [id])
  useEffect(() => { loadList(); fetch(`/api/references?project_id=${id}`).then(r => r.json()).then(setRefs); fetch('/api/settings').then(r => r.json()).then(s => { setAiOn(s.ai_provider !== 'none'); setPolishAllowed(s.polish_allowed !== false) }) }, [id])
  useEffect(() => {
    if (cur) fetch(`/api/sections?node_id=${cur}`).then(r => r.json()).then(s => { setContent(s?.content || ''); initialLoad.current = false })
  }, [cur])

  // 防抖保存（2.5s）
  const scheduleSave = (val: string) => {
    setSaved(false)
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(async () => {
      await fetch('/api/sections', { method: 'PUT', body: JSON.stringify({ node_id: cur, content: val }) })
      setSaved(true); loadList()
    }, 2500)
  }
  const onEdit = (val: string) => { setContent(val); scheduleSave(val) }
  const manualSnapshot = async () => {
    const sec = await fetch(`/api/sections?node_id=${cur}`).then(r => r.json())
    if (sec?.id) await fetch('/api/versions', { method: 'PUT', body: JSON.stringify({ section_id: sec.id, reason: 'manual' }) })
    toast('已保存并快照')
  }
  const toast = (m: string) => { const t = document.createElement('div'); t.textContent = m; t.className = 'fixed bottom-6 left-1/2 -translate-x-1/2 bg-stone-800 text-white px-4 py-2 rounded-full text-sm z-50'; document.body.appendChild(t); setTimeout(() => t.remove(), 1800) }

  const runAi = async (action: string) => {
    if (!curNode) return
    setBusy(true); setPending(null)
    try {
      const r = await fetch('/api/ai', { method: 'POST', body: JSON.stringify({ action, mode, node_id: cur, section_title: curNode.title, content }) })
      const j = await r.json()
      if (!r.ok) { alert(j.error); return }
      setPending({ ...j, action })
    } finally { setBusy(false) }
  }
  // 按已确认的要点框架起草初稿（仅空白章节；走确认卡 + 快照 + AI 台账）
  const draftSection = async () => {
    if (!curNode) return
    if (content.trim()) return alert('本节已有内容。起草只用于空白章节；已有内容请用润色/扩写。')
    setBusy(true); setPending(null)
    try {
      const r = await fetch('/api/ai', { method: 'POST', body: JSON.stringify({ action: 'section_draft', node_id: cur, section_title: curNode.title }) })
      const j = await r.json()
      if (!r.ok) { alert(j.error); return }
      setPending({ ...j, action: 'section_draft' })
    } finally { setBusy(false) }
  }
  const acceptAi = () => {
    if (!pending) return
    onEdit(pending.output)
    setPending(null)
    // 接受后立即快照（reason=ai）
    fetch('/api/sections', {
      method: 'PUT',
      body: JSON.stringify({
        node_id: cur,
        content: pending.output,
        force_snapshot: true,
        snapshot_reason: 'ai',
        ai_meta: {
          label: pending.label,
          action: pending.action,
          mode,
          citationCheck: pending.citationCheck,
        },
      }),
    })
    toast('已应用，可在「版本」页回滚')
  }

  const insertCite = (r: Ref) => {
    const first = (r.authors.split(';')[0] || '佚名').trim()
    const cite = `[${first}, ${r.year || 'n.d.'}]`
    const ta = document.getElementById('editor') as HTMLTextAreaElement
    const pos = ta.selectionStart
    const next = content.slice(0, pos) + cite + content.slice(pos)
    onEdit(next)
    setInsertRef(false)
  }

  const boundRefIds = curNode ? JSON.parse(curNode.ref_ids || '[]') : []
  const boundRefs = refs.filter(r => boundRefIds.includes(r.id))

  // ---- 章节树拖拽（与大纲页共用 reorder API）----
  const onDragStart = (e: React.DragEvent, nid: string) => {
    setDragId(nid)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', nid)
  }
  const onDragOver = (e: React.DragEvent, nid: string) => {
    if (!dragId || dragId === nid) return
    e.preventDefault()
    const rect = e.currentTarget.getBoundingClientRect()
    const pos = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
    setDropHint({ id: nid, pos })
  }
  const onDrop = async (e: React.DragEvent, nid: string) => {
    e.preventDefault()
    const dragged = dragId
    const hint = dropHint
    setDragId(null); setDropHint(null)
    if (!dragged || !hint || dragged === nid) return
    const plan = computeReorder(nodes, dragged, nid, hint.pos)
    if (!plan) return
    const ok = await persistReorder(id, plan.parentId, plan.orderedIds)
    if (ok) loadList()
  }

  return (
    <div className="flex h-screen">
      {/* 章节树 */}
      <div className="w-56 border-r border-stone-200 bg-white overflow-auto py-3">
        <div className="px-3 pb-2 text-xs font-semibold text-stone-400">章节</div>
        {tops.map(n => (
          <div key={n.id}>
            <div
              draggable
              onDragStart={e => onDragStart(e, n.id)}
              onDragOver={e => onDragOver(e, n.id)}
              onDragLeave={() => setDropHint(h => (h?.id === n.id ? null : h))}
              onDrop={e => onDrop(e, n.id)}
              onDragEnd={() => { setDragId(null); setDropHint(null) }}
              className={`group ${cur === n.id ? 'bg-stone-800 text-white' : 'hover:bg-stone-100'} rounded cursor-grab active:cursor-grabbing
                ${dragId === n.id ? 'opacity-40' : ''}
                ${dropHint?.id === n.id && dropHint.pos === 'before' ? 'border-t-2 border-stone-500' : ''}
                ${dropHint?.id === n.id && dropHint.pos === 'after' ? 'border-b-2 border-stone-500' : ''}`}
            >
              <button onClick={() => setCur(n.id)} className={`w-full text-left px-3 py-1.5 text-sm ${cur === n.id ? '' : 'font-medium'}`}>
                {n.title} {n.word_count ? <span className="text-[10px] opacity-60">{n.word_count}字</span> : null}
              </button>
            </div>
            <div className="ml-3 border-l border-stone-100">
              {childrenOf(n.id).map(c => (
                <div
                  key={c.id}
                  draggable
                  onDragStart={e => onDragStart(e, c.id)}
                  onDragOver={e => onDragOver(e, c.id)}
                  onDragLeave={() => setDropHint(h => (h?.id === c.id ? null : h))}
                  onDrop={e => onDrop(e, c.id)}
                  onDragEnd={() => { setDragId(null); setDropHint(null) }}
                  className={`group rounded cursor-grab active:cursor-grabbing
                    ${cur === c.id ? 'bg-stone-200' : ''}
                    ${dragId === c.id ? 'opacity-40' : ''}
                    ${dropHint?.id === c.id && dropHint.pos === 'before' ? 'border-t-2 border-stone-400' : ''}
                    ${dropHint?.id === c.id && dropHint.pos === 'after' ? 'border-b-2 border-stone-400' : ''}`}
                >
                  <button onClick={() => setCur(c.id)} className={`w-full text-left px-3 py-1 text-xs ${cur === c.id ? '' : 'text-stone-500 hover:bg-stone-50'}`}>
                    {c.title}
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))}
        <Link href={`/p/${id}/outline`} className="block text-center text-xs text-stone-400 mt-4 hover:text-stone-600">＋ 在大纲页管理结构</Link>
      </div>

      {/* 编辑器 */}
      <div className="flex-1 flex flex-col min-w-0">
        <div className="border-b border-stone-200 px-6 py-3 flex items-center justify-between bg-white">
          <div className="min-w-0">
            <div className="font-semibold text-sm truncate">{curNode?.title || '选择章节'}</div>
            {curNode?.requirements && <div className="text-xs text-stone-400 truncate">要求：{curNode.requirements}</div>}
          </div>
          <div className="flex items-center gap-3 text-xs flex-shrink-0">
            {boundRefs.length > 0 && <span className="text-blue-500" title={boundRefs.map(r => r.title).join('\n')}>📎 {boundRefs.length} 篇可引</span>}
            <span className={saved ? 'text-green-600' : 'text-amber-500'}>{saved ? '已保存' : '保存中…'}</span>
            <button onClick={manualSnapshot} className="px-2 py-1 border border-stone-300 rounded hover:border-stone-500">快照</button>
            <Link href={`/p/${id}/versions${cur ? `?sec=${cur}` : ''}`} className="px-2 py-1 border border-stone-300 rounded hover:border-stone-500">版本</Link>
          </div>
        </div>

        <textarea id="editor" value={content} onChange={e => onEdit(e.target.value)}
          className="flex-1 pw-editor w-full p-8 bg-stone-50 resize-none text-[15px]"
          placeholder={curNode ? `在此撰写「${curNode.title}」…\n\n引用方法：点右上「引用」按钮插入 [作者, 年份] 标记，导出时自动编号` : '先在左侧选择章节'} />

        {/* AI 工具条 */}
        <div className="border-t border-stone-200 bg-white px-6 py-2.5 flex items-center gap-2">
          <button onClick={draftSection} disabled={!aiOn || busy || !curNode || !!content.trim()}
            title={!curNode?.requirements?.trim() ? '先到「大纲」页生成本节要点框架' : '按已确认的要点框架起草初稿（供你改写）'}
            className="px-2.5 py-1.5 text-xs rounded-lg bg-stone-800 text-white hover:bg-stone-700 disabled:opacity-30">
            ⚡ 按框架起草初稿
          </button>
          <div className="w-px h-5 bg-stone-200" />
          <div className="flex gap-1">
            {AI_ACTIONS.map(([act, label, hint]) => {
              const polishBlocked = !polishAllowed && ['polish', 'rewrite', 'grammar'].includes(act)
              return (
                <button key={act} onClick={() => runAi(act)} disabled={!aiOn || busy || !curNode || polishBlocked}
                  title={polishBlocked ? '已按你的学校规定关闭（设置 → AI 配置）' : aiOn ? hint : '需在设置中配置 AI'}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-stone-300 hover:border-stone-500 disabled:opacity-30">{label}</button>
              )
            })}
          </div>
          <select value={mode} onChange={e => setMode(e.target.value)} className="text-xs border border-stone-300 rounded-lg px-2 py-1.5 bg-white">
            {MODES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button onClick={() => setInsertRef(!insertRef)} className="px-2.5 py-1.5 text-xs rounded-lg border border-stone-300 hover:border-stone-500">引用</button>
          {!aiOn && <Link href="/settings" className="text-[11px] text-blue-600 underline underline-offset-2 hover:text-blue-800">🔑 填你自己的 API Key 启用 AI →</Link>}
          {busy && <span className="text-xs text-amber-600">AI 处理中…</span>}
          <span className="ml-auto text-xs text-stone-400">{content.replace(/\s/g, '').length} 字</span>
        </div>

        {/* 引用选择浮层 */}
        {insertRef && (
          <div className="absolute bottom-16 left-1/2 -translate-x-1/2 w-96 bg-white border border-stone-300 rounded-xl shadow-lg p-3 max-h-72 overflow-auto z-10">
            <div className="text-xs font-semibold text-stone-500 mb-2">{boundRefs.length ? '本节绑定的文献（建议）' : '未绑定文献，展示全部'}</div>
            {(boundRefs.length ? boundRefs : refs).map(r => (
              <button key={r.id} onClick={() => insertCite(r)} className="w-full text-left text-xs px-2 py-1.5 rounded hover:bg-stone-100">
                <span className="block truncate">{r.title}</span>
                <span className="text-stone-400">{r.authors.split(';')[0]} {r.year}</span>
              </button>
            ))}
            {!refs.length && <p className="text-xs text-stone-400">文献库为空</p>}
          </div>
        )}

        {/* AI 变更确认卡 */}
        {pending && (
          <div className="absolute inset-0 bg-black/30 flex items-center justify-center z-20 p-8">
            <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[80vh] overflow-auto p-6">
              <h3 className="font-bold mb-1">AI 建议 · {pending.label}</h3>
              <p className="text-xs text-stone-500 mb-3">模式：{MODES.find(m => m[0] === mode)?.[1]} · 应用前自动创建版本快照，可随时回滚</p>
              {pending.citationCheck && !pending.citationCheck.ok && (
                <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-xs text-red-700 mb-3">
                  ⚠️ 引用风险：{pending.citationCheck.violations.join('；')}
                </div>
              )}
              <div className="border rounded-xl overflow-hidden">
                <div className="grid grid-cols-2 text-xs">
                  <div className="p-3 bg-stone-100 border-r border-b font-semibold">修改后</div>
                  <div className="p-3 bg-stone-50 border-b font-semibold text-stone-400">当前版本</div>
                </div>
                <div className="grid grid-cols-2 text-xs max-h-72 overflow-auto">
                  <div className="p-3 bg-white border-r whitespace-pre-wrap">{pending.output}</div>
                  <div className="p-3 text-stone-400 whitespace-pre-wrap">{content}</div>
                </div>
              </div>
              <div className="flex justify-end gap-2 mt-4">
                <button onClick={() => setPending(null)} className="px-4 py-2 text-sm border rounded-lg hover:border-stone-500">放弃</button>
                <button onClick={acceptAi} className="px-4 py-2 text-sm bg-stone-800 text-white rounded-lg">应用并快照</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
