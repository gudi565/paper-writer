// 论文类型模板与大纲生成（本地规则，无需 AI）
// 从 outline 路由提取，供 projects POST（自动套模板）与 outline POST 共用
import type Database from 'better-sqlite3'

export interface TplNode { title: string; req?: string; children?: { title: string; req?: string }[] }

export const TEMPLATES: Record<string, TplNode[]> = {
  course: [
    { title: '引言', req: '1. 研究背景：这个问题为什么值得研究？\n2. 研究问题：本文具体要回答什么？\n3. 研究意义：对读者/领域有什么价值？' },
    { title: '相关工作', req: '1. 已有研究做了什么（按主题分组，不逐篇罗列）？\n2. 还存在什么缺口（本文要补的位置）？' },
    { title: '方法', req: '1. 用了什么方法/材料/数据？\n2. 为什么选这个方法（而非其他）？\n3. 方法的关键步骤是什么？' },
    { title: '实验与分析', req: '1. 得到了什么结果（数据/现象）？\n2. 结果说明什么（与预期一致/不一致）？\n3. 有什么限制条件？' },
    { title: '结论', req: '1. 本文回答了引言提出的问题吗？\n2. 主要贡献是什么？\n3. 后续可以怎么改进？' },
  ],
  thesis: [
    { title: '摘要', req: '背景1-2句 + 问题1句 + 方法1-2句 + 结果2-3句 + 结论1句；最后给3-5个关键词' },
    { title: '第一章 绪论', children: [
      { title: '研究背景与意义', req: '1. 宏观背景（领域现状）\n2. 具体问题（本文聚焦什么）\n3. 理论/实践意义' },
      { title: '国内外研究现状', req: '1. 国外研究脉络\n2. 国内研究脉络\n3. 文献缺口（本文切入点）' },
      { title: '研究内容与结构安排', req: '1. 研究目标与内容\n2. 技术路线\n3. 各章安排' },
    ]},
    { title: '第二章 相关理论与技术基础', req: '1. 本文依赖的核心理论/概念\n2. 关键技术/方法原理\n3. 与本文的关系' },
    { title: '第三章 研究方法/系统设计', children: [
      { title: '总体设计', req: '1. 设计目标与原则\n2. 总体框架/架构\n3. 各模块关系' },
      { title: '关键模块', req: '1. 核心模块的设计\n2. 关键技术难点的解决\n3. 与现有方案的对比' },
    ]},
    { title: '第四章 实验与结果分析', children: [
      { title: '实验设置', req: '1. 实验环境/数据/参数\n2. 对照方案\n3. 评价指标' },
      { title: '结果分析', req: '1. 主要结果（图表+数据）\n2. 结果解读\n3. 与预期/已有工作的对比' },
      { title: '讨论', req: '1. 结果的深层原因\n2. 适用范围与限制\n3. 意外发现' },
    ]},
    { title: '第五章 结论与展望', req: '1. 主要结论（逐条回应研究目标）\n2. 创新点\n3. 不足与后续方向' },
    { title: '参考文献', req: '（在导出时自动生成，按选定引用格式排版）' },
  ],
  journal: [
    { title: 'Introduction', req: '1. 领域背景与重要性\n2. 研究缺口（gap）\n3. 本文贡献（明确列出 2-4 条）\n4. 结构安排' },
    { title: 'Related Work', req: '按主题分组梳理（不逐篇罗列）；每组指出与本文的区别；最后明确本文定位' },
    { title: 'Method', req: '1. 方法概述（一张图）\n2. 关键设计/公式\n3. 与已有方法的区别\n4. 可复现的细节' },
    { title: 'Experiments', req: '1. 数据集与设置\n2. 对照基线\n3. 主要结果（表格+图）\n4. 消融/分析\n5. 讨论' },
    { title: 'Conclusion', req: '1. 总结贡献（回应 Introduction）\n2. 局限性\n3. 未来方向' },
  ],
  report: [
    { title: '背景与目标', req: '1. 项目/研究背景\n2. 要解决的问题\n3. 预期目标' },
    { title: '方法与过程', req: '1. 采用的方法/流程\n2. 关键步骤\n3. 遇到的问题与解决' },
    { title: '结果与分析', req: '1. 得到的结果\n2. 数据分析\n3. 与目标的对比' },
    { title: '结论与建议', req: '1. 主要结论\n2. 可执行的建议\n3. 局限与后续' },
  ],
}

// 在给定项目上按模板生成大纲节点 + 空 section（在调用方的事务内使用）
export function applyTemplate(db: Database.Database, uid: () => string, pid: string, paperType: string, t: string) {
  const tpl = TEMPLATES[paperType] || TEMPLATES.course
  const ins = db.prepare(`INSERT INTO outline_nodes (id,project_id,parent_id,title,level,order_no,requirements,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)`)
  const insSec = db.prepare(`INSERT OR IGNORE INTO sections (id,project_id,node_id,content,word_count,updated_at) VALUES (?,?,?,?,?,?)`)
  let top = 0
  for (const ch of tpl) {
    const cid = uid()
    ins.run(cid, pid, null, ch.title, 1, top++, ch.req || '', t, t)
    insSec.run(uid(), pid, cid, '', 0, t)
    let sub = 0
    for (const sc of ch.children || []) {
      const sid = uid()
      ins.run(sid, pid, cid, sc.title, 2, sub++, sc.req || '', t, t)
      insSec.run(uid(), pid, sid, '', 0, t)
    }
  }
  return tpl.length
}
