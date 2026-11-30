import { NextRequest, NextResponse } from 'next/server'
import { getDb } from '@/lib/db'

// /api/settings —— GET（脱敏）/ PUT
export async function GET() {
  const db = getDb()
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
  const map = Object.fromEntries(rows.map(r => [r.key, r.value] as [string, string]))
  return NextResponse.json({
    ai_provider: map.ai_provider || 'none',
    ai_model: map.ai_model || '',
    ai_baseurl: map.ai_baseurl || '',
    ai_key_set: !!map.ai_key,   // 不回传密钥
    ext_provider: map.ext_provider || '',
    ext_key_set: !!map.ext_api_key,
    polish_allowed: map.polish_allowed !== 'false',  // 默认允许；复旦等校禁润色时关闭
  })
}

export async function PUT(req: NextRequest) {
  const db = getDb()
  const b = await req.json()
  const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
  const tx = db.transaction(() => {
    if (b.ai_provider !== undefined) upsert.run('ai_provider', b.ai_provider)
    if (b.ai_model !== undefined) upsert.run('ai_model', b.ai_model)
    if (b.ai_baseurl !== undefined) upsert.run('ai_baseurl', b.ai_baseurl)
    if (b.ai_key !== undefined) { if (b.ai_key) upsert.run('ai_key', b.ai_key); else db.prepare("DELETE FROM settings WHERE key='ai_key'").run() }
    if (b.ext_provider !== undefined) upsert.run('ext_provider', b.ext_provider)
    if (b.ext_api_key !== undefined) { if (b.ext_api_key) upsert.run('ext_api_key', b.ext_api_key); else db.prepare("DELETE FROM settings WHERE key='ext_api_key'").run() }
    if (b.polish_allowed !== undefined) upsert.run('polish_allowed', b.polish_allowed === false || b.polish_allowed === 'false' ? 'false' : 'true')
  })
  tx()
  return NextResponse.json({ ok: true })
}
