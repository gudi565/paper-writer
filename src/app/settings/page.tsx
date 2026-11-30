'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'

export default function Settings() {
  const [cfg, setCfg] = useState({ ai_provider: 'none', ai_model: '', ai_baseurl: '', ai_key_set: false, polish_allowed: true })
  const [key, setKey] = useState('')
  const [ext, setExt] = useState({ provider: '', key: '', keySet: false })
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/settings').then(r => r.json()).then(s => {
      setCfg(s)
      setExt({ provider: s.ext_provider || '', key: '', keySet: !!s.ext_key_set })
    })
  }, [])

  const saveExt = async () => {
    const body: Record<string, string> = { ext_provider: ext.provider }
    if (ext.key) body.ext_api_key = ext.key
    await fetch('/api/settings', { method: 'PUT', body: JSON.stringify(body) })
    const s = await fetch('/api/settings').then(r => r.json())
    setExt({ provider: s.ext_provider || '', key: '', keySet: !!s.ext_key_set })
    alert('已保存')
  }

  const save = async () => {
    // key 留空 = 不修改已存密钥（后端约定：不传 ai_key 字段）
    const body: Record<string, string> = { ai_provider: cfg.ai_provider, ai_model: cfg.ai_model, ai_baseurl: cfg.ai_baseurl, polish_allowed: cfg.polish_allowed ? "true" : "false" }
    if (key) body.ai_key = key
    await fetch('/api/settings', { method: 'PUT', body: JSON.stringify(body) })
    setKey('')
    const s = await fetch('/api/settings').then(r => r.json())
    setCfg(s)
    alert('已保存')
  }
  const test = async () => {
    setTesting(true); setTestResult(null)
    try {
      // 先保存再测（空 key 不覆盖已存密钥）
      const body: Record<string, string> = { ai_provider: cfg.ai_provider, ai_model: cfg.ai_model, ai_baseurl: cfg.ai_baseurl, polish_allowed: cfg.polish_allowed ? "true" : "false" }
      if (key) body.ai_key = key
      await fetch('/api/settings', { method: 'PUT', body: JSON.stringify(body) })
      setKey('')
      const r = await fetch('/api/ai', { method: 'POST', body: JSON.stringify({ action: 'ping' }) })
      const j = await r.json()
      setTestResult(j.ok ? `✅ 连接正常（${j.reply}）` : `❌ ${j.error}`)
    } catch (e) { setTestResult('❌ ' + (e instanceof Error ? e.message : String(e))) } finally { setTesting(false) }
  }

  return (
    <div className="max-w-2xl mx-auto p-8">
      <Link href="/" className="text-sm text-stone-400 hover:text-stone-700">← 返回</Link>
      <h1 className="text-2xl font-bold mt-2 mb-6">设置</h1>

      <div className="bg-white border border-stone-200 rounded-xl p-5 mb-4">
        <h2 className="font-semibold text-sm mb-3">AI 配置</h2>
        <div className="grid grid-cols-2 gap-3 mb-3">
          <div>
            <label className="block text-xs text-stone-500 mb-1">服务商</label>
            <select value={cfg.ai_provider} onChange={e => setCfg({ ...cfg, ai_provider: e.target.value })}
              className="w-full border border-stone-300 rounded-lg px-3 py-2 text-sm bg-white">
              <option value="none">不使用 AI（纯本地功能）</option>
              <option value="openai">OpenAI 兼容（含 Ollama/DeepSeek/智谱）</option>
              <option value="anthropic">Anthropic Claude</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-stone-500 mb-1">模型名</label>
            <input value={cfg.ai_model} onChange={e => setCfg({ ...cfg, ai_model: e.target.value })}
              className="w-full border border-stone-300 rounded-lg px-3 py-2 text-sm" placeholder="例：gpt-4o-mini / claude-sonnet-4-5 / qwen2.5:7b" />
          </div>
        </div>
        <div className="mb-3">
          <label className="block text-xs text-stone-500 mb-1">Base URL（可选；本地模型填 http://localhost:11434/v1）</label>
          <input value={cfg.ai_baseurl} onChange={e => setCfg({ ...cfg, ai_baseurl: e.target.value })}
            className="w-full border border-stone-300 rounded-lg px-3 py-2 text-sm" placeholder="默认官方地址" />
        </div>
        <div className="mb-3">
          <label className="block text-xs text-stone-500 mb-1">API Key {cfg.ai_key_set && <span className="text-green-600">（已设置，留空则不修改）</span>}</label>
          <input type="password" value={key} onChange={e => setKey(e.target.value)}
            className="w-full border border-stone-300 rounded-lg px-3 py-2 text-sm" placeholder="sk-…" />
        </div>
        <div className="mb-3 bg-amber-50 border border-amber-200 rounded-lg p-3">
          <label className="flex items-start gap-2 cursor-pointer">
            <input type="checkbox" checked={cfg.polish_allowed !== false} onChange={e => setCfg({ ...cfg, polish_allowed: e.target.checked })} className="mt-0.5" />
            <span className="text-xs text-amber-800">
              <strong>允许 AI 语言润色 / 改写 / 语法修正</strong><br />
              <span className="text-amber-700">部分高校（如复旦）明确禁止 AI 语言润色和翻译。若你所在机构禁止，请关闭此项——关闭后润色/改写/语法按钮将不可用，但文献管理、大纲、分节写作、合规自查等核心功能不受影响。</span>
            </span>
          </label>
        </div>
        <div className="flex gap-2">
          <button onClick={save} className="px-4 py-2 bg-stone-800 text-white rounded-lg text-sm">保存</button>
          <button onClick={test} disabled={testing || cfg.ai_provider === 'none'} className="px-4 py-2 border rounded-lg text-sm hover:border-stone-500 disabled:opacity-40">{testing ? '测试中…' : '测试连接'}</button>
        </div>
        {testResult && <p className={`text-xs mt-2 ${testResult.startsWith('✅') ? 'text-green-600' : 'text-red-500'}`}>{testResult}</p>}
        <p className="text-[11px] text-stone-400 mt-2">密钥只保存在本机数据库，不经过任何第三方服务器（直接从本机请求 AI 服务商）。</p>
      </div>

      <div className="bg-white border border-stone-200 rounded-xl p-5 mb-4">
        <h2 className="font-semibold text-sm mb-1">外部检测（可选，默认关闭）</h2>
        <p className="text-[11px] text-stone-400 mb-3">配置后可在「合规」页手动发起第三方检测。<strong>你的正文只在点击发送并确认授权后才会传给所选服务商</strong>；结果仅作风险提示，需人工复核。</p>
        <div className="grid grid-cols-2 gap-3 mb-3">
          <div>
            <label className="block text-xs text-stone-500 mb-1">服务商</label>
            <select value={ext.provider} onChange={e => setExt({ ...ext, provider: e.target.value })}
              className="w-full border border-stone-300 rounded-lg px-3 py-2 text-sm bg-white">
              <option value="">不启用</option>
              <option value="gptzero">GPTZero（AI 检测）</option>
              <option value="originality">Originality.ai（AI + 查重）</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-stone-500 mb-1">API Key {ext.keySet && <span className="text-green-600">（已设置，留空则不修改）</span>}</label>
            <input type="password" value={ext.key} onChange={e => setExt({ ...ext, key: e.target.value })}
              className="w-full border border-stone-300 rounded-lg px-3 py-2 text-sm" placeholder="服务商后台获取" />
          </div>
        </div>
        <button onClick={saveExt} className="px-4 py-2 border border-stone-300 rounded-lg text-sm hover:border-stone-500">保存外部检测配置</button>
        <p className="text-[11px] text-stone-400 mt-2">说明：本工具未接入 Turnitin/知网（无公开授权 API）。GPTZero/Originality 为商业服务，按其各自隐私政策处理数据，请自行阅读条款。</p>
      </div>

      <div className="bg-white border border-stone-200 rounded-xl p-5 mb-4">
        <h2 className="font-semibold text-sm mb-2">数据与隐私</h2>
        <p className="text-xs text-stone-500 leading-relaxed">所有数据（论文、文献、版本）保存在本机 <code className="bg-stone-100 px-1 rounded">data/paperwriter.db</code>。每日首次运行自动备份到 <code className="bg-stone-100 px-1 rounded">data/backups/</code>。除你主动配置的外部检测外，不上传任何内容。</p>
      </div>

      <div className="bg-amber-50 border border-amber-200 rounded-xl p-5">
        <h2 className="font-semibold text-sm mb-2 text-amber-900">学术诚信声明</h2>
        <ul className="text-xs text-amber-800 leading-relaxed list-disc ml-4 space-y-1">
          <li>本工具辅助思考、组织与表达，<strong>不代写论文</strong>：没有「一键生成全文」功能，写作按章节推进</li>
          <li>AI 修改全部留痕（版本快照含来源标记），可回滚、可审计</li>
          <li>引用只能来自你的文献库或 Crossref 实时查询，AI 无法编造</li>
          <li>请遵守你所在学校/期刊的 AI 使用政策；多数机构要求披露 AI 辅助情况——导出时请在合适位置如实说明</li>
        </ul>
      </div>
    </div>
  )
}
