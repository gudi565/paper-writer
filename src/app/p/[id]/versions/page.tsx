'use client'
import { useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'next/navigation'

interface Ver { id: string; section_id: string; word_count: number; reason: string; created_at: string; title?: string }
interface DiffOp { type: 'same' | 'add' | 'del'; text: string }
interface Comment { id: string; text: string; status: string; reply: string; created_at: string }

const REASON_LABEL: Record<string, string> = { auto: '自动', manual: '手动', 'pre-rollback': '回滚前', ai: 'AI 修改前' }

export default function Versions() {
  const { id } = useParams<{ id: string }>()
  const sp = useSearchParams()
  const secFilter = sp.get('sec')
  const [vers, setVers] = useState<Ver[]>([])
  const [comments, setComments] = useState<Comment[]>([])
  const [diff, setDiff] = useState<{ ops: DiffOp[]; stats: { add: number; del: number; changed: number } } | null>(null)
  const [sel, setSel] = useState<string[]>([])
  const [newComment, setNewComment] = useState('')

  const load = () => {
    const q = secFilter ? `section_id=${secFilter}` : `project_id=${id}`
    fetch(`/api/versions?${q}`).then(r => r.json()).then(setVers)
    fetch(`/api/ideas?project_id=${id}&kind=comments`).then(r => r.json()).then(setComments)
  }
  useEffect(() => { load() }, [id, secFilter])

  const doDiff = async (a: string, b: string) => {
    const secId = vers[0]?.section_id
    const r = await fetch(`/api/versions?section_id=${secId}&diff_a=${a}&diff_b=${b}`).then(x => x.json())
    setDiff(r)
  }
  const rollback = async (vid: string) => {
    if (!confirm('回滚到该版本？当前内容会先自动快照。')) return
    await fetch('/api/versions', { method: 'POST', body: JSON.stringify({ version_id: vid }) })
    load(); setDiff(null)
  }
  const addComment = async () => {
    if (!newComment.trim()) return
    await fetch('/api/ideas', { method: 'POST', body: JSON.stringify({ kind: 'comments', project_id: id, text: newComment }) })
    setNewComment(''); load()
  }
  const toggleComment = async (c: Comment) => {
    await fetch('/api/ideas', { method: 'PUT', body: JSON.stringify({ kind: 'comments', id: c.id, status: c.status === 'open' ? 'resolved' : 'open', reply: c.reply }) })
    load()
  }

  return (
    <div className="p-8 max-w-4xl">
      <h1 className="text-xl font-bold mb-1">🕘 版本与审阅 {secFilter && <span className="text-xs font-normal text-stone-400">（已筛选当前章节）</span>}</h1>
      <p className="text-[11px] text-stone-400 mb-4">版本历史 = 写作过程证据。若论文被误判为 AI 生成，完整的草稿演变记录是申诉的第一证据（媒体与高校申诉指南共识）。数据只存本机，不上传、不被收录。</p>

      {/* 导师意见 */}
      <div className="bg-white border border-stone-200 rounded-xl p-4 mb-6">
        <h2 className="font-semibold text-sm mb-2">导师意见清单</h2>
        <div className="flex gap-2 mb-3">
          <input value={newComment} onChange={e => setNewComment(e.target.value)} placeholder="记录导师意见，如：摘要太长，压缩到300字"
            className="flex-1 border border-stone-300 rounded-lg px-3 py-2 text-sm" onKeyDown={e => e.key === 'Enter' && addComment()} />
          <button onClick={addComment} className="px-4 bg-stone-800 text-white rounded-lg text-sm">添加</button>
        </div>
        <div className="space-y-1">
          {comments.map(c => (
            <div key={c.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={c.status === 'resolved'} onChange={() => toggleComment(c)} />
              <span className={c.status === 'resolved' ? 'line-through text-stone-400' : ''}>{c.text}</span>
              <span className="text-[10px] text-stone-300 ml-auto">{new Date(c.created_at).toLocaleDateString('zh-CN')}</span>
            </div>
          ))}
          {!comments.length && <p className="text-xs text-stone-400">暂无记录</p>}
        </div>
      </div>

      <h2 className="font-semibold text-sm mb-2">版本快照（{vers.length}）</h2>
      <div className="space-y-1.5">
        {vers.map(v => {
          const i = sel.indexOf(v.id)
          return (
            <div key={v.id} className="bg-white border border-stone-200 rounded-lg px-4 py-2.5 flex items-center gap-3 text-sm">
              {v.title && <span className="text-xs text-stone-400 w-24 truncate">{v.title}</span>}
              <span className="text-xs text-stone-500">{new Date(v.created_at).toLocaleString('zh-CN')}</span>
              <span className="text-xs px-1.5 py-0.5 bg-stone-100 rounded">{REASON_LABEL[v.reason] || v.reason}</span>
              <span className="text-xs text-stone-400">{v.word_count}字</span>
              <label className="ml-auto flex items-center gap-1 text-xs cursor-pointer">
                <input type="checkbox" checked={i >= 0}
                  onChange={() => setSel(i >= 0 ? sel.filter(x => x !== v.id) : [...sel.slice(-1), v.id])} />
                对比
              </label>
              <button onClick={() => rollback(v.id)} className="text-xs px-2 py-1 border rounded hover:border-stone-500">回滚</button>
            </div>
          )
        })}
        {!vers.length && <p className="text-xs text-stone-400">暂无快照。写作时自动创建；也可在写作页手动「快照」。</p>}
      </div>
      {sel.length === 2 && (
        <button onClick={() => doDiff(sel[0], sel[1])} className="mt-3 px-4 py-2 bg-stone-800 text-white rounded-lg text-sm">对比选中版本</button>
      )}

      {diff && (
        <div className="mt-4 bg-white border rounded-xl p-4">
          <div className="text-xs text-stone-500 mb-2">+{diff.stats.add} 行新增 / -{diff.stats.del} 行删除</div>
          <div className="text-xs font-mono space-y-0.5 max-h-96 overflow-auto">
            {diff.ops.map((o, i) => (
              <div key={i} className={o.type === 'add' ? 'bg-green-50 text-green-800' : o.type === 'del' ? 'bg-red-50 text-red-700 line-through' : 'text-stone-500'}>
                {o.type === 'add' ? '+ ' : o.type === 'del' ? '- ' : '  '}{o.text}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
