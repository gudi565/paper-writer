'use client'
import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'

interface Ref { id: string; title: string; authors: string; year: string; venue: string; doi: string; url: string; type: string; tags: string; group_name: string; notes: string; formatted: string }
interface Snip { id: string; ref_id: string; text: string; page: string; note: string }

const STYLES = [['gbt7714', 'GB/T 7714'], ['apa', 'APA 7'], ['mla', 'MLA 9'], ['chicago', 'Chicago'], ['harvard', 'Harvard']]

export default function Library() {
  const { id } = useParams<{ id: string }>()
  const [refs, setRefs] = useState<Ref[]>([])
  const [style, setStyle] = useState('')   // '' = 未加载项目设置；初始显示跟随项目
  const [q, setQ] = useState('')
  const [tab, setTab] = useState<'doi' | 'bibtex' | 'ris' | 'pdf' | 'manual'>('doi')
  const [doi, setDoi] = useState('')
  const [raw, setRaw] = useState('')
  const [manual, setManual] = useState({ title: '', authors: '', year: '', venue: '', doi: '', url: '', type: 'article' })
  const [pdfBusy, setPdfBusy] = useState(false)
  const [pdfPreview, setPdfPreview] = useState<{ name: string; status: string; pageText?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [snips, setSnips] = useState<Snip[]>([])
  const [snipFor, setSnipFor] = useState<string | null>(null)
  const [snipText, setSnipText] = useState('')
  const [snipPage, setSnipPage] = useState('')

  const load = () => {
    if (style) fetch(`/api/references?project_id=${id}&style=${style}`).then(r => r.json()).then(setRefs)
    fetch(`/api/ideas?project_id=${id}&kind=snippets`).then(r => r.json()).then(setSnips)
  }
  // 格式初始值跟随项目设置（创建时已按语言预选）；之后用户切换即刷新列表
  useEffect(() => {
    fetch('/api/projects').then(r => r.json()).then((ps: { id: string; format_style?: string }[]) => {
      setStyle(ps.find(x => x.id === id)?.format_style || 'gbt7714')
    })
  }, [id])
  useEffect(() => { load() }, [id, style])

  const importDoi = async () => {
    setBusy(true)
    try {
      const r = await fetch('/api/references', { method: 'POST', body: JSON.stringify({ project_id: id, mode: 'doi', doi }) })
      const j = await r.json()
      if (!r.ok) alert(j.error)
      else { setDoi(''); load() }
    } catch (e) { alert('导入失败：' + (e instanceof Error ? e.message : String(e))) } finally { setBusy(false) }
  }
  const importRaw = async () => {
    setBusy(true)
    try {
      const r = await fetch('/api/references', { method: 'POST', body: JSON.stringify({ project_id: id, mode: tab, raw }) })
      const j = await r.json()
      if (!r.ok) alert(j.error)
      else { setRaw(''); load(); const dup = j.parsed - j.count; alert(`新导入 ${j.count} 篇` + (dup > 0 ? `，${dup} 篇重复跳过` : '')) }
    } catch (e) { alert('导入失败：' + (e instanceof Error ? e.message : String(e))) } finally { setBusy(false) }
  }
  const importManual = async () => {
    setBusy(true)
    try {
      const r = await fetch('/api/references', { method: 'POST', body: JSON.stringify({ project_id: id, mode: 'manual', ...manual }) })
      if (!r.ok) alert((await r.json()).error)
      else { setManual({ title: '', authors: '', year: '', venue: '', doi: '', url: '', type: 'article' }); load() }
    } finally { setBusy(false) }
  }
  const importPdf = async (file: File) => {
    setPdfBusy(true); setPdfPreview(null)
    try {
      const buf = await file.arrayBuffer()
      let bin = ''
      const bytes = new Uint8Array(buf)
      const chunk = 0x8000
      for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
      const base64 = btoa(bin)
      const r = await fetch('/api/references', { method: 'POST', body: JSON.stringify({ project_id: id, mode: 'pdf', pdf_base64: base64 }) })
      const j = await r.json()
      if (!r.ok) { alert(j.error); return }
      if (j.needConfirm) {
        // 无 DOI / Crossref 未命中：预填猜测，用户在手工表单里确认
        const h = j.hints
        setManual({ title: h.titleGuess || '', authors: h.authorsGuess || '', year: h.yearGuess || '', venue: '', doi: h.doi || (h.arxiv ? `arXiv:${h.arxiv}` : ''), url: '', type: 'article' })
        setTab('manual')
        setPdfPreview({ name: file.name, status: h.doi ? `识别到 DOI ${h.doi}，但 Crossref 未命中——已预填信息，请核对后保存` : '未识别到 DOI——已按首页内容猜测标题/作者/年份，请核对后保存（防幻觉：猜测不会直接入库）', pageText: h.firstPageText?.slice(0, 400) })
      } else {
        load()
        alert(`已自动入库：${file.name}（通过 DOI 匹配 Crossref 元数据）`)
      }
    } catch (e) { alert('PDF 解析失败：' + (e instanceof Error ? e.message : String(e))) } finally { setPdfBusy(false) }
  }

  const del = async (rid: string) => { if (!confirm('删除这篇文献及其片段？')) return; await fetch(`/api/references?id=${rid}`, { method: 'DELETE' }); load() }
  const addSnip = async () => {
    if (!snipFor || !snipText.trim()) return
    await fetch('/api/ideas', { method: 'POST', body: JSON.stringify({ kind: 'snippets', project_id: id, ref_id: snipFor, text: snipText, page: snipPage }) })
    setSnipText(''); setSnipPage(''); load()
  }
  const copy = (s: string) => { navigator.clipboard.writeText(s) }

  const filtered = refs.filter(r => !q || (r.title + r.authors + r.tags + r.group_name).toLowerCase().includes(q.toLowerCase()))

  return (
    <div className="p-8 max-w-4xl">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-bold">📚 文献库 <span className="text-sm font-normal text-stone-400">{refs.length} 篇</span></h1>
        <select value={style} onChange={e => setStyle(e.target.value)} className="border border-stone-300 rounded-lg px-2 py-1.5 text-sm bg-white">
          {STYLES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>

      {/* 导入区 */}
      <div className="bg-white border border-stone-200 rounded-xl p-4 mb-5">
        <div className="flex gap-1 mb-3">
          {([['doi', 'DOI 导入'], ['pdf', 'PDF 导入'], ['bibtex', 'BibTeX'], ['ris', 'RIS'], ['manual', '手工']] as const).map(([k, v]) => (
            <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-lg text-xs ${tab === k ? 'bg-stone-800 text-white' : 'text-stone-500 hover:bg-stone-100'}`}>{v}</button>
          ))}
        </div>
        {tab === 'doi' && (
          <div className="flex gap-2">
            <input value={doi} onChange={e => setDoi(e.target.value)} placeholder="粘贴 DOI，如 10.1038/nature12373"
              className="flex-1 border border-stone-300 rounded-lg px-3 py-2 text-sm" />
            <button onClick={importDoi} disabled={busy} className="px-4 bg-stone-800 text-white rounded-lg text-sm disabled:opacity-40">{busy ? '查询中…' : '从 Crossref 导入'}</button>
          </div>
        )}
        {tab === 'pdf' && (
          <div>
            <label className="block border-2 border-dashed border-stone-300 rounded-xl p-8 text-center cursor-pointer hover:border-stone-500 transition">
              <input type="file" accept="application/pdf" className="hidden" disabled={pdfBusy}
                onChange={e => { const f = e.target.files?.[0]; if (f) importPdf(f); e.currentTarget.value = '' }} />
              <div className="text-sm text-stone-600">{pdfBusy ? '解析中…（提取前 3 页识别元数据）' : '点击选择 PDF 文件，或将文件拖到这里'}</div>
              <div className="text-xs text-stone-400 mt-1">识别到 DOI → 自动从 Crossref 拉取准确元数据入库；无 DOI → 预填猜测，由你确认后保存</div>
            </label>
          </div>
        )}
        {(tab === 'bibtex' || tab === 'ris') && (
          <div>
            <textarea value={raw} onChange={e => setRaw(e.target.value)} rows={5} placeholder={tab === 'bibtex' ? '粘贴 BibTeX 内容（可多篇）' : '粘贴 RIS 内容（可多篇）'}
              className="w-full border border-stone-300 rounded-lg px-3 py-2 text-xs font-mono" />
            <button onClick={importRaw} disabled={busy} className="mt-2 px-4 py-2 bg-stone-800 text-white rounded-lg text-sm disabled:opacity-40">解析导入</button>
          </div>
        )}
        {tab === 'manual' && (
          <div>
          {pdfPreview && (
            <div className="mb-3 bg-amber-50 border border-amber-200 rounded-lg p-3">
              <div className="text-xs font-semibold text-amber-800">📄 {pdfPreview.name}</div>
              <div className="text-xs text-amber-700 mt-0.5">{pdfPreview.status}</div>
              {pdfPreview.pageText && <details className="mt-1"><summary className="text-[11px] text-amber-600 cursor-pointer">查看 PDF 首页文本（核对用）</summary><pre className="text-[10px] text-stone-500 whitespace-pre-wrap mt-1 max-h-40 overflow-auto">{pdfPreview.pageText}</pre></details>}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <input value={manual.title} onChange={e => setManual({ ...manual, title: e.target.value })} placeholder="标题 *" className="col-span-2 border border-stone-300 rounded-lg px-3 py-2 text-sm" />
            <input value={manual.authors} onChange={e => setManual({ ...manual, authors: e.target.value })} placeholder="作者（分号分隔）" className="border border-stone-300 rounded-lg px-3 py-2 text-sm" />
            <input value={manual.year} onChange={e => setManual({ ...manual, year: e.target.value })} placeholder="年份" className="border border-stone-300 rounded-lg px-3 py-2 text-sm" />
            <input value={manual.venue} onChange={e => setManual({ ...manual, venue: e.target.value })} placeholder="期刊/出版社" className="border border-stone-300 rounded-lg px-3 py-2 text-sm" />
            <input value={manual.doi} onChange={e => setManual({ ...manual, doi: e.target.value })} placeholder="DOI（选填）" className="border border-stone-300 rounded-lg px-3 py-2 text-sm" />
            <button onClick={importManual} disabled={busy} className="px-4 py-2 bg-stone-800 text-white rounded-lg text-sm col-span-2 disabled:opacity-40">保存</button>
          </div>
          </div>
        )}
      </div>

      <input value={q} onChange={e => setQ(e.target.value)} placeholder="搜索标题/作者/标签…" className="w-full border border-stone-200 rounded-lg px-3 py-2 text-sm mb-3 bg-white" />

      {/* 列表 */}
      <div className="space-y-2">
        {filtered.map(r => (
          <div key={r.id} className="bg-white border border-stone-200 rounded-xl p-4">
            <div className="flex justify-between items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-medium text-sm">{r.title}</div>
                <div className="text-xs text-stone-400 mt-0.5">{[r.authors.replace(/;/g, '，'), r.year, r.venue].filter(Boolean).join(' · ')}</div>
                <div className="text-xs text-stone-500 mt-2 bg-stone-50 rounded p-2 font-serif">{r.formatted}</div>
                {snips.filter(s => s.ref_id === r.id).map(s => (
                  <div key={s.id} className="mt-2 text-xs border-l-2 border-amber-300 pl-2 text-stone-600">
                    <span className="text-amber-600">{s.page && `p${s.page}：`}</span>{s.text}
                  </div>
                ))}
              </div>
              <div className="flex flex-col gap-1 flex-shrink-0">
                <button onClick={() => copy(r.formatted)} className="text-xs px-2 py-1 border border-stone-200 rounded hover:border-stone-400">复制引用</button>
                <button onClick={() => setSnipFor(snipFor === r.id ? null : r.id)} className="text-xs px-2 py-1 border border-stone-200 rounded hover:border-stone-400">加片段</button>
                <button onClick={() => del(r.id)} className="text-xs px-2 py-1 text-red-500 border border-red-200 rounded hover:bg-red-50">删除</button>
              </div>
            </div>
            {snipFor === r.id && (
              <div className="mt-3 border-t border-stone-100 pt-3 flex gap-2">
                <input value={snipPage} onChange={e => setSnipPage(e.target.value)} placeholder="页码" className="w-20 border border-stone-300 rounded px-2 py-1 text-xs" />
                <input value={snipText} onChange={e => setSnipText(e.target.value)} placeholder="摘录原文片段…" className="flex-1 border border-stone-300 rounded px-2 py-1 text-xs" />
                <button onClick={addSnip} className="px-3 py-1 bg-stone-800 text-white rounded text-xs">保存</button>
              </div>
            )}
          </div>
        ))}
        {!filtered.length && <p className="text-sm text-stone-400 text-center py-10">暂无文献。用上方 DOI / BibTeX / RIS 导入。</p>}
      </div>
    </div>
  )
}
