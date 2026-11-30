'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'

interface Proj { id: string; title: string; type: string; discipline: string; deadline: string; advisor: string; requirements: string }

export default function Overview() {
  const { id } = useParams<{ id: string }>()
  const [proj, setProj] = useState<Proj | null>(null)
  const [stats, setStats] = useState({ refs: 0, nodes: 0, words: 0, ideas: 0, commentsOpen: 0, versions: 0 })

  const [notFound, setNotFound] = useState(false)
  useEffect(() => {
    fetch(`/api/projects`).then(r => r.json()).then((ps: Proj[]) => { if (!Array.isArray(ps)) { setNotFound(true); return } setProj(ps.find(p => p.id === id) || null); if (!ps.some(p => p.id === id)) setNotFound(true) })
    fetch(`/api/overview?project_id=${id}`).then(r => r.json()).then(setStats)
  }, [id])

  if (notFound) return <div className="p-8 text-stone-400">项目不存在或已删除。<Link href="/" className="underline">返回首页</Link></div>
  if (!proj) return <div className="p-8 text-stone-400">加载中…</div>
  const days = proj.deadline ? Math.ceil((new Date(proj.deadline).getTime() - Date.now()) / 86400000) : null

  const cards = [
    { label: '文献', num: stats.refs, href: `/p/${id}/library`, sub: '篇' },
    { label: '大纲章节', num: stats.nodes, href: `/p/${id}/outline`, sub: '节' },
    { label: '累计字数', num: stats.words, href: `/p/${id}/write`, sub: '字' },
    { label: '构思卡片', num: stats.ideas, href: `/p/${id}/ideas`, sub: '张' },
    { label: '待处理意见', num: stats.commentsOpen, href: `/p/${id}/versions`, sub: '条' },
    { label: '版本快照', num: stats.versions, href: `/p/${id}/versions`, sub: '个' },
  ]

  return (
    <div className="p-8 max-w-3xl">
      <h1 className="text-2xl font-bold">{proj.title}</h1>
      <p className="text-sm text-stone-500 mt-1">
        {[proj.discipline, proj.deadline && `截止 ${proj.deadline}${days !== null && days >= 0 ? `（剩 ${days} 天）` : ''}`, proj.advisor && `导师：${proj.advisor}`].filter(Boolean).join(' · ')}
      </p>
      {proj.requirements && (
        <div className="mt-4 bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-900">
          <strong>要求备忘：</strong>{proj.requirements}
        </div>
      )}
      <div className="grid grid-cols-3 gap-3 mt-6">
        {cards.map(c => (
          <Link key={c.label} href={c.href} className="bg-white border border-stone-200 rounded-xl p-4 hover:border-stone-400">
            <div className="text-2xl font-bold">{c.num}<span className="text-xs font-normal text-stone-400 ml-1">{c.sub}</span></div>
            <div className="text-xs text-stone-500 mt-1">{c.label}</div>
          </Link>
        ))}
      </div>
      <div className="mt-8 bg-white border border-stone-200 rounded-xl p-5">
        <h2 className="font-semibold text-sm mb-3">建议流程</h2>
        <div className="flex items-center gap-2 text-xs text-stone-500 flex-wrap">
          <Link href={`/p/${id}/library`} className="px-2.5 py-1.5 bg-stone-100 rounded-lg hover:bg-stone-200">1 建文献库</Link>→
          <Link href={`/p/${id}/ideas`} className="px-2.5 py-1.5 bg-stone-100 rounded-lg hover:bg-stone-200">2 澄清研究问题</Link>→
          <Link href={`/p/${id}/outline`} className="px-2.5 py-1.5 bg-stone-100 rounded-lg hover:bg-stone-200">3 搭大纲</Link>→
          <Link href={`/p/${id}/write`} className="px-2.5 py-1.5 bg-stone-100 rounded-lg hover:bg-stone-200">4 分节写作</Link>→
          <Link href={`/p/${id}/export`} className="px-2.5 py-1.5 bg-stone-100 rounded-lg hover:bg-stone-200">5 导出</Link>
        </div>
      </div>
    </div>
  )
}
