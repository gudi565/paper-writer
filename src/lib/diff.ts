// 行级 diff（LCS 算法）——版本对比用，避免引入大库
export type DiffOp = { type: 'same' | 'add' | 'del'; text: string }

export function diffLines(a: string, b: string): DiffOp[] {
  const A = a.split('\n')
  const B = b.split('\n')
  const n = A.length, m = B.length
  // LCS 动态规划表（限制规模：超长文本按块截断保护内存）
  if (n * m > 4_000_000) {
    return [...A.map(t => ({ type: 'del' as const, text: t })), ...B.map(t => ({ type: 'add' as const, text: t }))]
  }
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const ops: DiffOp[] = []
  let i = 0, j = 0
  while (i < n && j < m) {
    if (A[i] === B[j]) { ops.push({ type: 'same', text: A[i] }); i++; j++ }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ type: 'del', text: A[i] }); i++ }
    else { ops.push({ type: 'add', text: B[j] }); j++ }
  }
  while (i < n) { ops.push({ type: 'del', text: A[i] }); i++ }
  while (j < m) { ops.push({ type: 'add', text: B[j] }); j++ }
  return ops
}

export function diffStats(ops: DiffOp[]) {
  const add = ops.filter(o => o.type === 'add').length
  const del = ops.filter(o => o.type === 'del').length
  return { add, del, changed: add + del }
}

// 简易字符级高亮（用于行内变化提示）
export function inlineDiff(a: string, b: string): { aMarked: [string, boolean][], bMarked: [string, boolean][] } {
  const A = [...a], B = [...b]
  const n = A.length, m = B.length
  if (n * m > 1_000_000) return { aMarked: A.map(c => [c, false] as [string, boolean]), bMarked: B.map(c => [c, false] as [string, boolean]) }
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const aMarked: [string, boolean][] = [], bMarked: [string, boolean][] = []
  let i = 0, j = 0
  while (i < n && j < m) {
    if (A[i] === B[j]) { aMarked.push([A[i], false]); bMarked.push([B[j], false]); i++; j++ }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { aMarked.push([A[i], true]); i++ }
    else { bMarked.push([B[j], true]); j++ }
  }
  while (i < n) { aMarked.push([A[i], true]); i++ }
  while (j < m) { bMarked.push([B[j], true]); j++ }
  return { aMarked, bMarked }
}
