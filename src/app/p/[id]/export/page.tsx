'use client'
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'

export default function ExportPage() {
  const { id } = useParams<{ id: string }>()
  type ProjInfo = { id: string; title: string; format_style: string; docx_template?: string; abstract?: string; keywords?: string }
  const [proj, setProj] = useState<ProjInfo | null>(null)
  const [style, setStyle] = useState('gbt7714')
  const [docxTpl, setDocxTpl] = useState('standard')
  const [result, setResult] = useState<{
    content: string
    refCount?: number
    warnings?: number
    commentCount?: number
    openCommentCount?: number
    versionCount?: number
    aiCount?: number
    ext: string
    mime: string
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const [abstract, setAbstract] = useState('')
  const [keywords, setKeywords] = useState('')

  useEffect(() => {
    fetch('/api/projects').then(r => r.json()).then((ps: ProjInfo[]) => {
      const p = ps.find(x => x.id === id)
      setProj(p || null); setAbstract(p?.abstract || ''); setKeywords(p?.keywords || '')
      if (p?.format_style) setStyle(p.format_style)
      if (p?.docx_template) setDocxTpl(p.docx_template)
    })
  }, [id])

  const doExport = async (format: 'markdown' | 'docx' | 'revision-notes') => {
    setBusy(true)
    try {
      await fetch('/api/projects', { method: 'PUT', body: JSON.stringify({ id, abstract, keywords, format_style: style, docx_template: docxTpl }) })
      const r = await fetch('/api/export', { method: 'POST', body: JSON.stringify({ project_id: id, format, docx_template: docxTpl }) })
      const j = await r.json()
      if (!r.ok) { alert(j.error); return }
      if (format !== 'docx') {
        setResult(j)
      } else {
        // base64 → 下载
        const bin = atob(j.content)
        const arr = new Uint8Array(bin.length)
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
        const blob = new Blob([arr], { type: j.mime })
        downloadBlob(blob, `${proj?.title || '论文'}.docx`)
      }
    } finally { setBusy(false) }
  }
  const downloadMd = () => {
    if (!result) return
    downloadBlob(new Blob([result.content], { type: 'text/markdown' }), `${proj?.title || '论文'}.md`)
  }
  const downloadBlob = (blob: Blob, name: string) => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = name; a.click()
    URL.revokeObjectURL(a.href)
  }

  if (!proj) return <div className="p-8 text-stone-400">加载中…</div>

  return (
    <div className="p-8 max-w-3xl">
      <h1 className="text-xl font-bold mb-4">📤 导出</h1>

      <div className="bg-white border border-stone-200 rounded-xl p-5 mb-4">
        <h2 className="font-semibold text-sm mb-3">参考文献格式 <span className="text-xs font-normal text-stone-400">（创建项目时已按语言预选，可在此覆盖并保存到项目）</span></h2>
        <select value={style} onChange={e => setStyle(e.target.value)} className="border border-stone-300 rounded-lg px-3 py-2 text-sm bg-white">
          <option value="gbt7714">GB/T 7714（中文论文常用）</option>
          <option value="apa">APA 7（英文论文常用）</option>
          <option value="mla">MLA 9</option>
          <option value="chicago">Chicago</option>
          <option value="harvard">Harvard（英联邦高校常用）</option>
        </select>
      </div>

      <div className="bg-white border border-stone-200 rounded-xl p-5 mb-4">
        <h2 className="font-semibold text-sm mb-3">摘要与关键词（写入导出文件）</h2>
        <textarea value={abstract} onChange={e => setAbstract(e.target.value)} rows={4}
          className="w-full border border-stone-300 rounded-lg px-3 py-2 text-sm mb-2" placeholder="论文摘要…" />
        <input value={keywords} onChange={e => setKeywords(e.target.value)}
          className="w-full border border-stone-300 rounded-lg px-3 py-2 text-sm" placeholder="关键词，逗号分隔" />
      </div>

      <div className="bg-white border border-stone-200 rounded-xl p-5 mb-4">
        <h2 className="font-semibold text-sm mb-3">Word 排版模板 <span className="text-xs font-normal text-stone-400">（仅影响 .docx；学校有具体模板文件时可按此微调）</span></h2>
        <div className="flex gap-2">
          {([['standard', '通用学术', 'Times 12pt · 1.5 倍行距'], ['cn-thesis', '中文高校', '宋体小四 · 首行缩进 2 字符'], ['compact', '紧凑投稿', '10.5pt · 单倍偏紧']] as const).map(([k, name, desc]) => (
            <button key={k} onClick={() => setDocxTpl(k)}
              className={`flex-1 border rounded-lg px-3 py-2.5 text-left transition ${docxTpl === k ? 'border-stone-800 bg-stone-50' : 'border-stone-200 hover:border-stone-400'}`}>
              <div className="text-sm font-medium">{name}</div>
              <div className="text-[11px] text-stone-400 mt-0.5">{desc}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="flex gap-2 mb-4">
        <button onClick={() => doExport('markdown')} disabled={busy} className="px-5 py-2.5 bg-stone-800 text-white rounded-lg text-sm">{busy ? '生成中…' : '生成 Markdown'}</button>
        <button onClick={() => doExport('docx')} disabled={busy} className="px-5 py-2.5 bg-stone-800 text-white rounded-lg text-sm">导出 Word (.docx)</button>
        <button onClick={() => doExport('revision-notes')} disabled={busy} className="px-5 py-2.5 border border-stone-300 rounded-lg text-sm hover:border-stone-500">导出修改说明 (.md)</button>
      </div>

      {result && (
        <div className="bg-white border border-stone-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-semibold">预览</span>
            <div className="flex items-center gap-3 text-xs">
              {result.refCount !== undefined && <span className="text-stone-400">引用 {result.refCount} 篇</span>}
              {result.commentCount !== undefined && (
                <span className="text-stone-400">
                  意见 {result.commentCount} 条 · 待处理 {result.openCommentCount} 条 · 快照 {result.versionCount} 条 · AI {result.aiCount} 次
                </span>
              )}
              {result.warnings ? <span className="text-amber-600">⚠️ {result.warnings} 处未匹配引用（标 ⚠ 处）</span> : null}
              <button onClick={downloadMd} className="px-3 py-1 border rounded hover:border-stone-500">下载 .md</button>
            </div>
          </div>
          <pre className="text-xs bg-stone-50 rounded-lg p-4 max-h-96 overflow-auto whitespace-pre-wrap">{result.content}</pre>
        </div>
      )}

      <div className="mt-4 bg-stone-100 rounded-xl p-4 text-xs text-stone-500 leading-relaxed">
        导出说明：正文中的 [作者, 年份] 引用会自动转为 [编号] 并按「{style === 'gbt7714' ? 'GB/T 7714' : style.toUpperCase()}」格式生成参考文献表。⚠️ 标记表示该引用未匹配到文献库条目——请回写作页修正，或把它当作为待补文献。本工具不代写、不规避检测；如学校要求披露 AI 使用情况，请在致谢或方法部分如实说明。
      </div>
    </div>
  )
}
