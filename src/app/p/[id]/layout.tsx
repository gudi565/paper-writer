'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { use } from 'react'

const NAV = [
  { seg: '', label: '总览', icon: '📊' },
  { seg: 'library', label: '文献库', icon: '📚' },
  { seg: 'ideas', label: '构思区', icon: '💡' },
  { seg: 'outline', label: '大纲', icon: '🗺️' },
  { seg: 'write', label: '写作', icon: '✍️' },
  { seg: 'versions', label: '版本', icon: '🕘' },
  { seg: 'integrity', label: '合规', icon: '🛡️' },
  { seg: 'export', label: '导出', icon: '📤' },
]

export default function ProjectLayout({ children, params }: { children: React.ReactNode, params: Promise<{ id: string }> }) {
  const path = usePathname()
  const { id } = use(params)
  return (
    <div className="flex min-h-screen">
      <aside className="w-48 border-r border-stone-200 bg-white flex flex-col sticky top-0 h-screen">
        <Link href="/" className="px-4 py-4 text-lg font-bold border-b border-stone-100 hover:text-stone-600">笔耕</Link>
        <nav className="flex-1 p-2 space-y-0.5">
          {NAV.map(n => {
            const full = n.seg ? `/p/${id}/${n.seg}` : `/p/${id}`
            const active = n.seg ? path.startsWith(full) : path === full
            return (
              <Link key={n.seg} href={full}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm ${active ? 'bg-stone-800 text-white' : 'text-stone-600 hover:bg-stone-100'}`}>
                <span>{n.icon}</span>{n.label}
              </Link>
            )
          })}
        </nav>
        <div className="p-3 text-[10px] text-stone-300 border-t border-stone-100 leading-relaxed">
          辅助写作，不代写<br />数据仅存本机
        </div>
      </aside>
      <main className="flex-1 min-w-0">{children}</main>
    </div>
  )
}
