'use client'
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'

const COLS = [
  ['background', '研究背景', '领域现状、为什么重要'],
  ['question', '研究问题', '具体要回答什么'],
  ['method', '方法', '怎么研究'],
  ['data', '数据', '用什么材料/样本'],
  ['argument', '论证', '证据链怎么搭'],
  ['conclusion', '结论', '预期回答'],
] as const

interface Idea { id: string; column: string; content: string }

export default function Ideas() {
  const { id } = useParams<{ id: string }>()
  const [ideas, setIdeas] = useState<Idea[]>([])
  const [adding, setAdding] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [editText, setEditText] = useState('')

  const load = () => fetch(`/api/ideas?project_id=${id}&kind=ideas`).then(r => r.json()).then(setIdeas)
  useEffect(() => { load() }, [id])

  const add = async (col: string) => {
    if (!text.trim()) { setAdding(null); return }
    await fetch('/api/ideas', { method: 'POST', body: JSON.stringify({ kind: 'ideas', project_id: id, column: col, content: text }) })
    setText(''); setAdding(null); load()
  }
  const saveEdit = async (col: string) => {
    await fetch('/api/ideas', { method: 'PUT', body: JSON.stringify({ kind: 'ideas', id: editing, column: col, content: editText }) })
    setEditing(null); load()
  }
  const del = async (iid: string) => { if (confirm('删除这张卡片？')) { await fetch(`/api/ideas?kind=ideas&id=${iid}`, { method: 'DELETE' }); load() } }

  return (
    <div className="p-6">
      <h1 className="text-xl font-bold mb-1">💡 构思区</h1>
      <p className="text-xs text-stone-400 mb-4">从研究问题出发，把想法拆到六栏。这些卡片会作为大纲生成的输入。</p>
      <div className="grid grid-cols-6 gap-2">
        {COLS.map(([col, name, hint]) => (
          <div key={col} className="bg-stone-100 rounded-xl p-2 min-h-64">
            <div className="text-xs font-semibold text-stone-600 px-1 pb-2">{name}</div>
            <div className="text-[10px] text-stone-400 px-1 pb-2">{hint}</div>
            <div className="space-y-1.5">
              {ideas.filter(i => i.column === col).map(i => (
                <div key={i.id} className="bg-white rounded-lg p-2 text-xs shadow-sm group">
                  {editing === i.id ? (
                    <div>
                      <textarea value={editText} onChange={e => setEditText(e.target.value)} rows={3} className="w-full text-xs border rounded p-1" autoFocus />
                      <div className="flex gap-1 mt-1">
                        <button onClick={() => saveEdit(col)} className="px-2 py-0.5 bg-stone-800 text-white rounded text-[10px]">保存</button>
                        <button onClick={() => setEditing(null)} className="px-2 py-0.5 text-stone-400 text-[10px]">取消</button>
                      </div>
                    </div>
                  ) : (
                    <div onClick={() => { setEditing(i.id); setEditText(i.content) }} className="cursor-pointer whitespace-pre-wrap">
                      {i.content}
                      <div className="flex justify-end opacity-0 group-hover:opacity-100">
                        <button onClick={e => { e.stopPropagation(); del(i.id) }} className="text-red-400 text-[10px] mt-1">删除</button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
            {adding === col ? (
              <div className="bg-white rounded-lg p-2 mt-1.5">
                <textarea value={text} onChange={e => setText(e.target.value)} rows={3} className="w-full text-xs border rounded p-1" autoFocus placeholder="写想法…" />
                <div className="flex gap-1 mt-1">
                  <button onClick={() => add(col)} className="px-2 py-0.5 bg-stone-800 text-white rounded text-[10px]">添加</button>
                  <button onClick={() => setAdding(null)} className="px-2 py-0.5 text-stone-400 text-[10px]">取消</button>
                </div>
              </div>
            ) : (
              <button onClick={() => { setAdding(col); setText('') }} className="w-full mt-1.5 text-[10px] text-stone-400 hover:text-stone-600 border border-dashed border-stone-300 rounded-lg py-1">+ 卡片</button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
