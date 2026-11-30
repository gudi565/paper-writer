import type Database from 'better-sqlite3'
import { diffLines, diffStats } from './diff'

type ProjectRow = {
  id: string
  title: string
  type: string
  discipline: string
  updated_at: string
}

type CommentRow = {
  id: string
  text: string
  status: string
  reply: string
  created_at: string
  resolved_at: string | null
}

type VersionRow = {
  id: string
  section_id: string
  content: string
  word_count: number
  reason: string
  ai_meta: string | null
  created_at: string
}

type SectionRow = {
  id: string
  node_id: string
  content: string
  word_count: number
  updated_at: string
}

type NodeRow = {
  id: string
  parent_id: string | null
  title: string
  level: number
  order_no: number
}

const REASON_LABELS: Record<string, string> = {
  auto: '自动快照',
  manual: '手动快照',
  ai: 'AI 修改前快照',
  'pre-rollback': '回滚前快照',
}

const MODE_LABELS: Record<string, string> = {
  conservative: '保守润色',
  restructure: '结构重写',
  freeform: '自由扩写',
}

const formatTime = (value: string) => new Date(value).toLocaleString('zh-CN', { hour12: false })

function parseAiMeta(raw: string | null) {
  if (!raw) return null
  try {
    return JSON.parse(raw) as Record<string, unknown>
  } catch {
    return null
  }
}

function changedDiffLines(before: string, after: string, limit = 30) {
  const ops = diffLines(before, after).filter(op => op.type !== 'same')
  const lines = ops.map(op => `${op.type === 'add' ? '+' : '-'} ${op.text}`)
  return {
    lines: lines.slice(0, limit),
    truncated: Math.max(0, lines.length - limit),
    stats: diffStats(ops),
  }
}

function orderedNodes(db: Database.Database, projectId: string) {
  const nodes = db.prepare('SELECT * FROM outline_nodes WHERE project_id=?').all(projectId) as NodeRow[]
  const sections = db.prepare('SELECT * FROM sections WHERE project_id=?').all(projectId) as SectionRow[]
  const sectionByNode = new Map(sections.map(section => [section.node_id, section]))
  const topLevel = nodes.filter(node => !node.parent_id).sort((a, b) => a.order_no - b.order_no)
  const ordered: NodeRow[] = []
  const walk = (node: NodeRow) => {
    ordered.push(node)
    nodes.filter(child => child.parent_id === node.id)
      .sort((a, b) => a.order_no - b.order_no)
      .forEach(walk)
  }
  topLevel.forEach(walk)
  return ordered.map(node => ({ node, section: sectionByNode.get(node.id) })).filter(item => item.section)
}

function commentSection(db: Database.Database, projectId: string) {
  const comments = db.prepare('SELECT * FROM comments WHERE project_id=? ORDER BY created_at ASC').all(projectId) as CommentRow[]
  if (!comments.length) return '暂无导师意见记录。\n'
  return comments.map((comment, index) => {
    const status = comment.status === 'resolved' ? '已处理' : '未处理'
    const reply = comment.reply?.trim() || '（未填写处理说明）'
    return [
      `### ${index + 1}. ${status} · ${comment.text}`,
      `- 记录时间：${formatTime(comment.created_at)}`,
      comment.resolved_at ? `- 完成时间：${formatTime(comment.resolved_at)}` : '- 完成时间：未记录',
      `- 处理说明：${reply}`,
    ].join('\n')
  }).join('\n\n') + '\n'
}

function versionSection(db: Database.Database, projectId: string) {
  const items = orderedNodes(db, projectId)
  if (!items.length) return '暂无章节与版本记录。\n'

  const chunks = items.map(({ node, section }) => {
    const versions = db.prepare(
      'SELECT * FROM versions WHERE section_id=? ORDER BY created_at ASC, id ASC'
    ).all(section!.id) as VersionRow[]
    if (!versions.length) {
      return `### ${node.title}\n\n暂无版本快照。当前字数：${section!.word_count}。`
    }

    const timeline = versions.map((version, index) => {
      const next = versions[index + 1]
      const target = next?.content ?? section!.content
      const diff = changedDiffLines(version.content, target)
      const aiMeta = parseAiMeta(version.ai_meta)
      const metaLines: string[] = []
      if (aiMeta) {
        if (typeof aiMeta.label === 'string') metaLines.push(`- AI 操作：${aiMeta.label}`)
        if (typeof aiMeta.action === 'string') metaLines.push(`- 操作类型：${aiMeta.action}`)
        if (typeof aiMeta.mode === 'string') metaLines.push(`- 修改模式：${MODE_LABELS[aiMeta.mode] ?? aiMeta.mode}`)
        const citationCheck = aiMeta.citationCheck as { ok?: boolean; violations?: string[] } | undefined
        if (citationCheck) {
          metaLines.push(citationCheck.ok
            ? '- 引用校验：通过'
            : `- 引用校验：存在风险（${(citationCheck.violations || []).join('；')}）`)
        }
      }
      return [
        `#### ${formatTime(version.created_at)} · ${REASON_LABELS[version.reason] ?? version.reason}`,
        `- 快照字数：${version.word_count}`,
        ...metaLines,
        `- 后续变化：+${diff.stats.add} 行 / -${diff.stats.del} 行`,
        '',
        '```diff',
        ...(diff.lines.length ? diff.lines : ['（无行级差异）']),
        '```',
        diff.truncated ? `- 差异较长，已截断 ${diff.truncated} 行；完整内容请在「版本」页对比。` : '',
      ].filter(Boolean).join('\n')
    })
    return [`### ${node.title}`, ...timeline].join('\n\n')
  })
  return chunks.join('\n\n') + '\n'
}

export function buildRevisionNotes(db: Database.Database, projectId: string) {
  const project = db.prepare('SELECT * FROM projects WHERE id=?').get(projectId) as ProjectRow | undefined
  if (!project) return null

  const comments = db.prepare('SELECT * FROM comments WHERE project_id=?').all(projectId) as CommentRow[]
  const versions = db.prepare('SELECT * FROM versions WHERE project_id=?').all(projectId) as VersionRow[]
  const aiCount = versions.filter(version => version.reason === 'ai').length
  const openComments = comments.filter(comment => comment.status !== 'resolved').length

  const content = [
    `# ${project.title} · 修改说明附录`,
    '',
    `- 生成时间：${new Date().toLocaleString('zh-CN', { hour12: false })}`,
    `- 论文类型：${project.type}`,
    `- 学科：${project.discipline || '未填写'}`,
    `- 最近更新：${formatTime(project.updated_at)}`,
    `- 导师意见：${comments.length} 条，其中未处理 ${openComments} 条`,
    `- 版本快照：${versions.length} 条`,
    `- AI 辅助修改：${aiCount} 次`,
    '',
    '> 说明：本附录用于向导师或自己说明修改过程，不要求直接提交。版本 diff 基于快照计算；如果两次快照之间包含多次手动修改，附录只能呈现累计差异，不能精确拆分每一次编辑。',
    '',
    '## 一、导师意见处理记录',
    '',
    commentSection(db, projectId),
    '## 二、章节修改时间线',
    '',
    versionSection(db, projectId),
    '## 三、AI 使用披露参考',
    '',
    aiCount
      ? `本项目记录了 ${aiCount} 次 AI 辅助修改。若学校或期刊要求披露 AI 使用情况，请结合上方记录，在致谢、方法或声明部分如实说明使用范围与人工确认过程。`
      : '本项目未记录 AI 辅助修改。若你曾在其他工具中使用 AI，请自行按学校或期刊要求披露。',
  ].join('\n')

  return {
    content,
    commentCount: comments.length,
    openCommentCount: openComments,
    versionCount: versions.length,
    aiCount,
  }
}
