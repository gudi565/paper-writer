'use client'
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { computeReorder, persistReorder } from '@/lib/outlineReorder'

interface Node { id: string; parent_id: string | null; title: string; level: number; order_no: number; requirements: string; notes: string; ref_ids: string; word_count?: number }
interface Ref { id: string; title: string; authors: string; year: string }

export default function Outline() {
  const { id } = useParams<{ id: string }>()
  const [nodes, setNodes] = useState<Node[]>([])
  const [refs, setRefs] = useState<Ref[]>([])
  const [sel, setSel] = useState<string | null>(null)
  const [genTab, setGenTab] = useState<'template' | 'ai'>('template')
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [aiAvailable, setAiAvailable] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropHint, setDropHint] = useState<{ id: string; pos: 'before' | 'after' } | null>(null)

  const load = () => {
    fetch(`/api/outline?project_id=${id}`).then(r => r.json()).then(setNodes)
    fetch(`/api/references?project_id=${id}`).then(r => r.json()).then(setRefs)
  }
  useEffect(() => {
    load()
    fetch('/api/settings').then(r => r.json()).then(s => setAiAvailable(s.ai_provider !== 'none'))
  }, [id])

  const tops = nodes.filter(n => !n.parent_id).sort((a, b) => a.order_no - b.order_no)
  const childrenOf = (pid: string) => nodes.filter(n => n.parent_id === pid).sort((a, b) => a.order_no - b.order_no)
  const selNode = nodes.find(n => n.id === sel)

  const clearOutline = async () => {
    const cur = await fetch(`/api/outline?project_id=${id}`).then(r => r.json())
    for (const n of cur) if (!n.parent_id) await fetch(`/api/outline?id=${n.id}`, { method: 'DELETE' })
  }
  const genTemplate = async (type: string) => {
    if (nodes.length && !confirm('已有大纲，重新生成会覆盖现有结构（章节正文会删除）。继续？')) return
    setBusy(true)
    await clearOutline()
    await fetch('/api/outline', { method: 'POST', body: JSON.stringify({ project_id: id, mode: 'template', paperType: type }) })
    setBusy(false); load()
  }
  const genAi = async () => {
    if (nodes.length && !confirm('已有大纲，重新生成会覆盖现有结构（章节正文会删除）。继续？')) return
    if (!question.trim()) return alert('请先填写研究问题（也可以先去构思区整理）')
    setBusy(true)
    try {
      const projR = await fetch('/api/projects').then(r => r.json())
      const proj = projR.find((p: { id: string }) => p.id === id)
      if (!proj) { alert('项目不存在'); return }
      const r = await fetch('/api/ai', { method: 'POST', body: JSON.stringify({ action: 'outline', project_id: id, title: proj.title, type: proj.type, discipline: proj.discipline, question }) })
      const j = await r.json()
      if (!r.ok) { alert(j.error); return }
      await clearOutline()
      // 写入
      for (const sec of j.sections) {
        const top = await fetch('/api/outline', { method: 'POST', body: JSON.stringify({ project_id: id, title: sec.title, requirements: (sec.points || []).join('；') }) }).then(x => x.json())
        for (const ch of sec.children || []) {
          await fetch('/api/outline', { method: 'POST', body: JSON.stringify({ project_id: id, parent_id: top.id, title: ch.title, requirements: (ch.points || []).join('；') }) })
        }
      }
      load()
    } finally { setBusy(false) }
  }
  const addNode = async (parentId: string | null) => {
    const title = prompt('章节标题') ; if (!title) return
    await fetch('/api/outline', { method: 'POST', body: JSON.stringify({ project_id: id, title, parent_id: parentId }) })
    load()
  }
  // 批量生成各节要点框架：只填 requirements 为空的节点，逐节请求，结果写入后由用户在章节设置里确认修改
  const batchDraft = async () => {
    if (!aiAvailable) return alert('需先在设置中配置 AI')
    const empty = nodes.filter(n => !(n.requirements || '').trim() && !['摘要', '参考文献'].includes(n.title))
    if (!empty.length) return alert('所有章节都已有要点框架')
    if (!confirm(`将为 ${empty.length} 个空章节生成要点框架（写什么/证据放哪/建议绑哪几篇文献）。生成后可逐节点开修改确认。继续？`)) return
    setBusy(true)
    let done = 0, failed = 0
    try {
      for (const n of empty) {
        const r = await fetch('/api/ai', { method: 'POST', body: JSON.stringify({ action: 'outline_draft', node_id: n.id }) })
        const j = await r.json()
        if (!r.ok || !j.points) { failed++; continue }
        const reqText = [
          ...j.points.map((p: string, i: number) => `${i + 1}. ${p}`),
          j.evidencePlan ? `证据组织：${j.evidencePlan}` : '',
          j.gap && j.gap !== '暂无' ? `⚠ 缺口：${j.gap}` : '',
        ].filter(Boolean).join('\n')
        await fetch('/api/outline', { method: 'PUT', body: JSON.stringify({ id: n.id, requirements: reqText, ref_ids: j.suggestedRefs || [] }) })
        done++
      }
      load()
      alert(`完成：${done} 节已生成框架${failed ? `，${failed} 节失败可重试` : ''}。\n\n下一步：到「写作」页逐节检查框架 → 改写成自己的判断 → 点「按框架起草初稿」。`)
    } finally { setBusy(false) }
  }
  const move = async (nid: string, dir: 'up' | 'down') => {
    await fetch('/api/outline', { method: 'PUT', body: JSON.stringify({ id: nid, action: 'move', direction: dir }) }); load()
  }
  const del = async (nid: string) => {
    if (!confirm('删除该章节及其子章节？（对应正文将一并删除）')) return
    await fetch(`/api/outline?id=${nid}`, { method: 'DELETE' }); setSel(null); load()
  }
  const saveSel = async () => {
    if (!selNode) return
    const bound = JSON.parse(selNode.ref_ids || '[]')
    await fetch('/api/outline', { method: 'PUT', body: JSON.stringify({ id: selNode.id, title: (document.getElementById('n-title') as HTMLInputElement).value, requirements: (document.getElementById('n-req') as HTMLTextAreaElement).value, notes: (document.getElementById('n-notes') as HTMLTextAreaElement).value, ref_ids: bound }) })
    load()
  }
  const toggleRef = (rid: string) => {
    if (!selNode) return
    const bound = JSON.parse(selNode.ref_ids || '[]')
    const next = bound.includes(rid) ? bound.filter((x: string) => x !== rid) : [...bound, rid]
    selNode.ref_ids = JSON.stringify(next)
    setNodes([...nodes])
  }

  // ---- 拖拽排序（同级内；↑↓ 按钮保留作兜底）----
  const onDragStart = (e: React.DragEvent, nid: string) => {
    setDragId(nid)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', nid) // Firefox 需要非空 data 才启动拖放
  }
  const onDragOver = (e: React.DragEvent, nid: string) => {
    if (!dragId || dragId === nid) return
    e.preventDefault() // 允许放置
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
    if (!plan) return // 跨级拖拽：MVP 静默忽略（提示文案在树头部说明）
    const ok = await persistReorder(id as string, plan.parentId, plan.orderedIds)
    if (ok) load()
  }

  const renderNode = (n: Node, depth: number) => (
    <div key={n.id}>
      <div
        draggable
        onDragStart={e => onDragStart(e, n.id)}
        onDragOver={e => onDragOver(e, n.id)}
        onDragLeave={() => setDropHint(h => (h?.id === n.id ? null : h))}
        onDrop={e => onDrop(e, n.id)}
        onDragEnd={() => { setDragId(null); setDropHint(null) }}
        className={`group flex items-center gap-2 py-2 px-2 rounded-lg hover:bg-stone-100 cursor-grab active:cursor-grabbing
          ${sel === n.id ? 'bg-stone-100' : ''}
          ${dragId === n.id ? 'opacity-40' : ''}
          ${dropHint?.id === n.id && dropHint.pos === 'before' ? 'border-t-2 border-stone-700' : ''}
          ${dropHint?.id === n.id && dropHint.pos === 'after' ? 'border-b-2 border-stone-700' : ''}`}
      >
        <span className="text-stone-300 text-xs w-4">{n.level === 1 ? '▸' : '·'}</span>
        <button onClick={() => setSel(n.id)} className="flex-1 text-left text-sm min-w-0">
          <span className={n.level === 1 ? 'font-semibold' : 'text-stone-600'}>{n.title}</span>
          {n.word_count ? <span className="text-xs text-stone-300 ml-2">{n.word_count}字</span> : null}
          {JSON.parse(n.ref_ids || '[]').length ? <span className="text-xs text-blue-400 ml-2">📎{JSON.parse(n.ref_ids).length}</span> : null}
        </button>
        <div className="opacity-0 group-hover:opacity-100 flex gap-0.5">
          <button onClick={() => move(n.id, 'up')} className="px-1 text-xs text-stone-400 hover:text-stone-800">↑</button>
          <button onClick={() => move(n.id, 'down')} className="px-1 text-xs text-stone-400 hover:text-stone-800">↓</button>
          {n.level === 1 && <button onClick={() => addNode(n.id)} className="px-1 text-xs text-stone-400 hover:text-stone-800">+</button>}
          <button onClick={() => del(n.id)} className="px-1 text-xs text-red-400">✕</button>
        </div>
      </div>
      <div style={{ marginLeft: depth * 16 }}>{childrenOf(n.id).map(c => renderNode(c, depth + 1))}</div>
    </div>
  )

  return (
    <div className="flex h-screen">
      <div className="flex-1 p-6 overflow-auto">
        <div className="flex items-center justify-between mb-1">
          <h1 className="text-xl font-bold">🗺️ 大纲</h1>
          <div className="flex gap-2">
            {nodes.length > 0 && aiAvailable && (
              <button onClick={batchDraft} disabled={busy} className="text-sm px-3 py-1.5 border border-stone-300 rounded-lg hover:border-stone-500 disabled:opacity-40">
                {busy ? '生成中…' : '⚡ 批量生成要点框架'}
              </button>
            )}
            <Link href={`/p/${id}/write`} className="text-sm px-3 py-1.5 bg-stone-800 text-white rounded-lg">去写作 →</Link>
          </div>
        </div>
        {nodes.length > 0 && <p className="text-[11px] text-stone-400 mb-2">拖拽章节可调整顺序（同级内）；跨级移动请用 ↑↓ 或重组结构</p>}

        {!nodes.length && (
          <div className="bg-white border border-stone-200 rounded-xl p-5 mb-4">
            <div className="flex gap-1 mb-3">
              <button onClick={() => setGenTab('template')} className={`px-3 py-1.5 rounded-lg text-xs ${genTab === 'template' ? 'bg-stone-800 text-white' : 'text-stone-500'}`}>类型模板</button>
              <button onClick={() => setGenTab('ai')} className={`px-3 py-1.5 rounded-lg text-xs ${genTab === 'ai' ? 'bg-stone-800 text-white' : 'text-stone-500'}`} disabled={!aiAvailable} title={aiAvailable ? '' : '需先配置 AI'}>{aiAvailable ? 'AI 生成' : 'AI 生成（未配置）'}</button>
            </div>
            {genTab === 'template' ? (
              <div className="flex gap-2 flex-wrap">
                {[['thesis', '学位论文模板'], ['journal', '期刊论文模板'], ['course', '课程论文模板'], ['report', '报告模板']].map(([t, n]) => (
                  <button key={t} onClick={() => genTemplate(t)} disabled={busy} className="px-4 py-2 border border-stone-300 rounded-lg text-sm hover:border-stone-500">{n}</button>
                ))}
              </div>
            ) : (
              <div>
                <textarea value={question} onChange={e => setQuestion(e.target.value)} rows={3} className="w-full border rounded-lg p-2 text-sm" placeholder="你的研究问题是什么？（建议先到构思区整理六栏卡片）" />
                <button onClick={genAi} disabled={busy} className="mt-2 px-4 py-2 bg-stone-800 text-white rounded-lg text-sm">{busy ? '生成中…' : '依据文献库生成大纲'}</button>
              </div>
            )}
          </div>
        )}

        {tops.map(n => renderNode(n, 0))}
        {nodes.length > 0 && <button onClick={() => addNode(null)} className="mt-3 text-sm text-stone-400 border border-dashed border-stone-300 rounded-lg px-4 py-2 hover:text-stone-600">+ 一级章节</button>}
      </div>

      {/* 右侧属性面板 */}
      {selNode && (
        <div key={selNode.id} className="w-80 border-l border-stone-200 bg-white p-4 overflow-auto">
          <div className="flex justify-between items-center mb-3">
            <h2 className="font-semibold text-sm">章节设置</h2>
            <button onClick={() => setSel(null)} className="text-stone-400">✕</button>
          </div>
          <label className="block text-xs text-stone-500 mb-1">标题</label>
          <input id="n-title" defaultValue={selNode.title} className="w-full border rounded-lg px-2 py-1.5 text-sm mb-3" />
          <label className="block text-xs text-stone-500 mb-1">写作要求（该节要回答什么）</label>
          <textarea id="n-req" defaultValue={selNode.requirements} rows={3} className="w-full border rounded-lg px-2 py-1.5 text-xs mb-3" />
          <label className="block text-xs text-stone-500 mb-1">备注</label>
          <textarea id="n-notes" defaultValue={selNode.notes} rows={2} className="w-full border rounded-lg px-2 py-1.5 text-xs mb-3" />
          <label className="block text-xs text-stone-500 mb-2">绑定参考文献（写作时 AI 只能引用这些）</label>
          <div className="space-y-1 max-h-60 overflow-auto">
            {refs.map(r => {
              const bound = JSON.parse(selNode.ref_ids || '[]').includes(r.id)
              return (
                <label key={r.id} className="flex items-start gap-2 text-xs p-1.5 rounded hover:bg-stone-50 cursor-pointer">
                  <input type="checkbox" checked={bound} onChange={() => toggleRef(r.id)} className="mt-0.5" />
                  <span className="min-w-0"><span className="block truncate">{r.title}</span><span className="text-stone-400">{r.authors.split(';')[0]} {r.year}</span></span>
                </label>
              )
            })}
            {!refs.length && <p className="text-xs text-stone-400">文献库为空。先去「文献库」导入。</p>}
          </div>
          <button onClick={saveSel} className="mt-3 w-full py-2 bg-stone-800 text-white rounded-lg text-sm">保存</button>
        </div>
      )}
    </div>
  )
}
