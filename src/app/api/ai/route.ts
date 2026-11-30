import { NextRequest, NextResponse } from 'next/server'
import { getDb, uid, now } from '@/lib/db'
import { aiChat, getAiConfig, validateCitations } from '@/lib/ai'

// /api/ai —— AI 辅助操作（密钥在服务端）
// action: outline | polish | expand | shorten | rewrite | grammar
export async function POST(req: NextRequest) {
  const cfg = getAiConfig()
  const db = getDb()
  const b = await req.json()

  // 配置测试
  if (b.action === 'ping') {
    try {
      const r = await aiChat('你是配置测试。只回复两个字：正常。', 'ping')
      return NextResponse.json({ ok: true, reply: r.slice(0, 20) })
    } catch (e: any) { return NextResponse.json({ ok: false, error: e.message }, { status: 500 }) }
  }

  if (cfg.provider === 'none') {
    return NextResponse.json({ error: 'AI 未配置。设置 → AI 配置填写 API Key；未配置时其余功能不受影响。' }, { status: 400 })
  }

  // ---- 大纲生成 ----
  if (b.action === 'outline') {
    const refs = db.prepare('SELECT title, authors, year FROM "references" WHERE project_id=? LIMIT 30').all(b.project_id) as any[]
    const refList = refs.map(r => `- ${r.authors.split(';')[0] || '佚名'} (${r.year || 'n.d.'}) ${r.title}`).join('\n')
    const system = `你是学术写作教练，帮用户搭建论文大纲。规则：
1. 只依据用户给的研究问题和文献信息，不虚构任何文献
2. 输出为章节树：一级用 "## 标题"，二级用 "### 标题"
3. 每章后面用一行「要点：」列出 2-4 个该章要回答的问题
4. 大纲要服务于用户的研究问题，结构服务于论证
5. 输出 JSON：{"sections":[{"title":"...","points":["..."],"children":[{"title":"...","points":["..."]}]}]}`
    const user = `论文题目：${b.title}\n论文类型：${b.type || 'thesis'}\n学科：${b.discipline || '未指定'}\n研究问题：${b.question || '未提供'}\n文献库（${refs.length} 篇）：\n${refList || '（空）'}`
    try {
      const raw = await aiChat(system, user, { temperature: 0.4 })
      const jm = raw.match(/\{[\s\S]*\}/)
      const parsed = jm ? JSON.parse(jm[0]) : null
      if (!parsed?.sections) throw new Error('AI 返回格式异常')
      return NextResponse.json(parsed)
    } catch (e: any) { return NextResponse.json({ error: '大纲生成失败：' + e.message }, { status: 500 }) }
  }

  // ---- 分节要点框架：为单个章节生成写作框架（写什么/证据放哪/绑哪篇文献/缺口）----
  if (b.action === 'outline_draft') {
    const node = db.prepare('SELECT * FROM outline_nodes WHERE id=?').get(b.node_id) as any
    if (!node) return NextResponse.json({ error: '章节不存在' }, { status: 404 })
    const proj = db.prepare('SELECT * FROM projects WHERE id=?').get(node.project_id) as any
    const refs = db.prepare('SELECT id, title, authors, year FROM "references" WHERE project_id=? LIMIT 40').all(node.project_id) as any[]
    const ideas = db.prepare('SELECT column, content FROM ideas WHERE project_id=? ORDER BY column, order_no LIMIT 30').all(node.project_id) as any[]
    const refList = refs.map(r => `[${r.id}] ${r.authors.split(';')[0] || '佚名'} (${r.year || 'n.d.'}) ${r.title}`).join('\n')
    const ideaList = ideas.map(i => `(${i.column}) ${i.content}`).join('\n')
    const system = `你是学术写作教练。为一节论文生成写作框架，帮助作者自己动手写，而不是替他写。规则：
1. 只依据论文题目、研究构思和给定文献，不虚构任何文献
2. 输出 JSON：{"points":["本节要回答的问题1","问题2","问题3"],"evidencePlan":"证据与数据应如何组织（1-2句）","suggestedRefs":["文献id1","文献id2"],"gap":"文献库中缺少什么支撑（没有则写'暂无'）"}
3. suggestedRefs 只能来自给定文献的 id；没有合适的就给空数组
4. points 是引导性问题（作者要自己回答），不是结论`
    const user = `论文题目：${proj?.title}\n本节标题：${node.title}\n已有写作要求：${node.requirements || '无'}\n研究构思卡片：\n${ideaList || '（空）'}\n文献库：\n${refList || '（空）'}`
    try {
      const raw = await aiChat(system, user, { temperature: 0.4, maxTokens: 900 })
      const jm = raw.match(/\{[\s\S]*\}/)
      const parsed = jm ? JSON.parse(jm[0]) : null
      if (!parsed?.points) throw new Error('AI 返回格式异常')
      // 校验 suggestedRefs 白名单
      const validIds = new Set(refs.map(r => r.id))
      parsed.suggestedRefs = (parsed.suggestedRefs || []).filter((x: string) => validIds.has(x))
      return NextResponse.json(parsed)
    } catch (e) { return NextResponse.json({ error: '框架生成失败：' + (e instanceof Error ? e.message : String(e)) }, { status: 500 }) }
  }

  // ---- 分节起草：按已确认的要点框架起草初稿（强制绑定文献白名单）----
  if (b.action === 'section_draft') {
    const node = db.prepare('SELECT * FROM outline_nodes WHERE id=?').get(b.node_id) as any
    if (!node) return NextResponse.json({ error: '章节不存在' }, { status: 404 })
    if (!node.requirements?.trim()) return NextResponse.json({ error: '本节还没有要点框架——先点「生成要点框架」并确认' }, { status: 400 })
    const sec = db.prepare('SELECT * FROM sections WHERE node_id=?').get(b.node_id) as any
    if (sec?.content?.trim()) return NextResponse.json({ error: '本节已有内容。起草只用于空白章节；已有内容请用润色/扩写' }, { status: 400 })
    const proj = db.prepare('SELECT * FROM projects WHERE id=?').get(node.project_id) as any
    const boundRefIds: string[] = JSON.parse(node.ref_ids || '[]')
    let boundRefs: any[] = []
    if (boundRefIds.length) {
      const ph = boundRefIds.map(() => '?').join(',')
      boundRefs = db.prepare(`SELECT id, title, authors, year FROM "references" WHERE id IN (${ph})`).all(...boundRefIds)
    }
    const refCtx = boundRefs.length
      ? `本节绑定的参考文献（引用只能来自这里，用 [第一作者, 年份] 标注）：\n${boundRefs.map(r => `[${(r.authors.split(';')[0] || '佚名').trim()}, ${r.year || 'n.d.'}] ${r.title}`).join('\n')}`
      : '本节未绑定文献。不得添加任何引用；需要支撑处写【此处缺少依据，建议补充文献】。'
    const sys = `你是学术写作助手，为空白章节起草初稿框架性内容。规则：
1. 严格按用户确认的要点框架展开，每个要点一段
2. ${refCtx}
3. 禁止编造数据、结论、案例；需要但缺失的支撑写【此处缺少依据】
4. 这是供用户改写的初稿：句子写完整，但论证深度留给作者补充
5. 只输出正文，不要标题、不要解释、不要代码块`
    const user = `论文题目：${proj?.title}\n章节：${node.title}\n要点框架（用户已确认）：\n${node.requirements}`
    try {
      const out = await aiChat(sys, user, { temperature: 0.4, maxTokens: 2500 })
      const markedRefs = boundRefs.map(r => ({ marker: `${(r.authors.split(';')[0] || '佚名').trim()}, ${r.year || 'n.d.'}`, refId: r.id }))
      const check = validateCitations(out, boundRefIds, markedRefs)
      return NextResponse.json({ output: out, label: '初稿起草', mode: 'draft', citationCheck: check })
    } catch (e) { return NextResponse.json({ error: '起草失败：' + (e instanceof Error ? e.message : String(e)) }, { status: 500 }) }
  }

  // ---- 正文操作（五合一）----
  const actions: Record<string, { sys: string; label: string }> = {
    polish: { label: '学术化润色', sys: '你是学术语言编辑。保持原意、保持原有引用标记[n]原样、不增加新事实与新引用，仅优化学术表达：精确用词、句式凝练、去除口语化。' },
    expand: { label: '扩写', sys: '你是学术写作助手。在保持原意基础上扩写：补充解释、衔接、论证细节。禁止：编造数据、添加未提供的引用、虚构结论。如某处需要文献支撑但原文没有，写【此处缺少依据，建议补充文献】。' },
    shorten: { label: '缩写', sys: '你是学术编辑。压缩篇幅：删冗余、并同类，保留全部论点、数据与引用标记[n]。目标是压缩到原篇幅的60%左右。' },
    rewrite: { label: '改写', sys: '你是学术改写助手。换一种表达方式重写本段：调整句式结构、语序和用词，保持论点、数据、引用标记[n]完全一致。不得增删论点。' },
    grammar: { label: '语法修正', sys: '你是语法检查器。只修正语法、错别字、标点错误。不改写风格、不调整句式、不增删内容。输出修正后的全文。' },
  }
  const act = actions[b.action]
  if (!act) return NextResponse.json({ error: '未知 action' }, { status: 400 })
  // 校规开关：复旦等校禁止 AI 语言润色/改写/翻译——在「设置」中关闭后这些操作被禁用
  if (['polish', 'rewrite', 'grammar'].includes(b.action)) {
    const allowed = (db.prepare('SELECT value FROM settings WHERE key=?').get('polish_allowed') as { value: string } | undefined)?.value !== 'false'
    if (!allowed) return NextResponse.json({ error: '润色/改写/语法功能已按你的学校规定关闭（设置 → AI 配置可调整）。你所在机构可能禁止 AI 语言润色——请遵守校规，用自己的话修改。' }, { status: 403 })
  }
  const mode = b.mode || 'conservative'  // conservative | restructure | freeform
  const modeNote = mode === 'restructure'
    ? '模式：结构重写（可重组段落内部顺序，论点不变）'
    : mode === 'freeform'
      ? '模式：自由扩写（可引入常识性背景知识，但仍禁止编造数据和引用）'
      : '模式：保守润色（最小改动）'

  // 绑定文献（防幻觉白名单）
  const node = b.node_id ? db.prepare('SELECT * FROM outline_nodes WHERE id=?').get(b.node_id) as any : null
  const boundRefIds: string[] = node ? JSON.parse(node.ref_ids || '[]') : []
  let boundRefs: any[] = []
  if (boundRefIds.length) {
    const ph = boundRefIds.map(() => '?').join(',')
    boundRefs = db.prepare(`SELECT id, title, authors, year FROM "references" WHERE id IN (${ph})`).all(...boundRefIds)
  }
  const refCtx = boundRefs.length
    ? `本节绑定的参考文献（引用只能来自这里，用 [作者, 年份] 标注）：\n${boundRefs.map((r, i) => `[${r.authors.split(';')[0] || '佚名'}, ${r.year || 'n.d.'}] ${r.title}`).join('\n')}`
    : '本节未绑定文献。不得添加任何引用；需要支撑时写【此处缺少依据，建议补充文献】。'

  try {
    const out = await aiChat(`${act.sys}\n${modeNote}\n${refCtx}\n只输出处理后的正文，不要任何解释或代码块标记。`,
      `章节标题：${b.section_title || ''}\n写作要求：${node?.requirements || '无'}\n\n当前内容：\n${b.content || '（空白，请按写作要求起草初稿框架）'}`,
      { temperature: mode === 'freeform' ? 0.6 : 0.3 })
    // 防幻觉校验
    const markedRefs = boundRefs.map(r => ({ marker: `${(r.authors.split(';')[0] || '佚名')}, ${r.year || 'n.d.'}`, refId: r.id }))
    const check = validateCitations(out, boundRefIds, markedRefs)
    return NextResponse.json({ output: out, label: act.label, mode, citationCheck: check })
  } catch (e: any) { return NextResponse.json({ error: e.message }, { status: 500 }) }
}
