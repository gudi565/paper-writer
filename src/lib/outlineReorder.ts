// 章节拖拽重排共享逻辑：大纲页与写作页章节树共用
// 规则：只在同级内重排（MVP 不做跨父拖拽）；order_no 持久化由 /api/outline reorder 完成

export interface ReorderNode { id: string; parent_id: string | null; order_no: number }

// 计算重排结果：拖 draggedId 到 targetId 的 before/after 位置
// 返回 null 表示非法（不同父、自身、找不到节点）
export function computeReorder<T extends ReorderNode>(
  nodes: T[], draggedId: string, targetId: string, position: 'before' | 'after',
): { parentId: string | null; orderedIds: string[] } | null {
  const dragged = nodes.find(n => n.id === draggedId)
  const target = nodes.find(n => n.id === targetId)
  if (!dragged || !target || dragged.id === target.id) return null
  if (dragged.parent_id !== target.parent_id) return null  // 同级内排序
  const siblings = nodes
    .filter(n => n.parent_id === target.parent_id && n.id !== draggedId)
    .sort((a, b) => a.order_no - b.order_no)
    .map(n => n.id)
  const idx = siblings.indexOf(targetId)
  if (idx < 0) return null
  siblings.splice(position === 'before' ? idx : idx + 1, 0, draggedId)
  return { parentId: target.parent_id, orderedIds: siblings }
}

export async function persistReorder(projectId: string, parentId: string | null, orderedIds: string[]): Promise<boolean> {
  const r = await fetch('/api/outline', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'reorder', project_id: projectId, parent_id: parentId, ordered_ids: orderedIds }),
  })
  return r.ok
}
