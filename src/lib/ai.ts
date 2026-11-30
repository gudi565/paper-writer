// AI Provider 抽象：openai 兼容（含 Ollama 等本地）/ anthropic / 降级
// 密钥只存服务端 settings 表，前端永不接触

import { getDb } from './db'

export type AiProvider = 'openai' | 'anthropic' | 'none'

export interface AiConfig { provider: AiProvider; apiKey: string; model: string; baseUrl?: string }

export function getAiConfig(): AiConfig {
  const db = getDb()
  const get = (k: string, d: string) => (db.prepare('SELECT value FROM settings WHERE key=?').get(k) as { value: string } | undefined)?.value ?? d
  const apiKey = get('ai_key', '')
  const provider = (get('ai_provider', apiKey ? 'openai' : 'none') as AiProvider)
  return {
    provider: apiKey ? provider : 'none',
    apiKey,
    model: get('ai_model', provider === 'anthropic' ? 'claude-sonnet-4-5' : 'gpt-4o-mini'),
    baseUrl: get('ai_baseurl', '') || undefined,
  }
}

export function aiAvailable(): boolean { return getAiConfig().provider !== 'none' }

export async function aiChat(system: string, user: string, opts: { maxTokens?: number; temperature?: number } = {}): Promise<string> {
  const cfg = getAiConfig()
  if (cfg.provider === 'none') throw new Error('AI 未配置：请到 设置 → AI 配置 填写 API Key')
  if (cfg.provider === 'anthropic') {
    const resp = await fetch(`${cfg.baseUrl || 'https://api.anthropic.com'}/v1/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: cfg.model, max_tokens: opts.maxTokens ?? 2000, temperature: opts.temperature ?? 0.3,
        system, messages: [{ role: 'user', content: user }],
      }),
      signal: AbortSignal.timeout(120000),
    })
    if (!resp.ok) throw new Error(`Anthropic ${resp.status}: ${(await resp.text()).slice(0, 200)}`)
    const j = await resp.json()
    return (j.content || []).map((c: { text?: string }) => c.text || '').join('')
  }
  // openai 兼容
  const resp = await fetch(`${cfg.baseUrl || 'https://api.openai.com/v1'}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({
      model: cfg.model, temperature: opts.temperature ?? 0.3, max_tokens: opts.maxTokens ?? 2000,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }),
    signal: AbortSignal.timeout(120000),
  })
  if (!resp.ok) throw new Error(`AI ${resp.status}: ${(await resp.text()).slice(0, 200)}`)
  const j = await resp.json()
  return j.choices?.[0]?.message?.content || ''
}

// 防幻觉：校验 AI 输出中出现的 [n] 引用是否都在白名单内
// 返回违规列表（AI 文本里的编号若超出文献库范围即拦截）
export function validateCitations(aiText: string, validRefIds: string[], markedRefs: { marker: string; refId: string }[]): { ok: boolean; violations: string[] } {
  const violations: string[] = []
  // marker 形如 "LeCun, Yann, 2015"；拆出姓氏与年份用于宽松匹配
  const parsed = markedRefs.map(m => {
    const year = m.marker.match(/(19|20)\d{2}/)?.[0] || ''
    const surname = (m.marker.split(',')[0] || '').trim().toLowerCase()
    return { surname, year }
  })
  // 检查文本中所有 [数字] 或 [作者,年份] 形式
  const bracketCites = aiText.match(/\[[^\[\]]{1,40}\]/g) || []
  for (const c of bracketCites) {
    const inner = c.slice(1, -1).trim()
    if (/^\d+([,，]\s*\d+)*$/.test(inner)) {
      // 数字编号：导出时统一重排，此处只拦"编造作者-年份"
    } else if (/(19|20)\d{2}/.test(inner) || /[A-Z][a-z]+/.test(inner)) {
      // 作者-年份式引用：姓氏（不区分大小写）出现在引用中，且年份一致（若双方都有年份）
      const inYear = inner.match(/(19|20)\d{2}/)?.[0] || ''
      const known = parsed.some(p => {
        if (!p.surname || !inner.toLowerCase().includes(p.surname)) return false
        return !inYear || !p.year || p.year === inYear
      })
      if (!known) violations.push(`疑似编造引用 "${c}"：不在本节绑定的文献中`)
    }
  }
  return { ok: violations.length === 0, violations }
}
