# 论文写作辅助软件 PRD

产品名（暂定）：**笔耕 PaperTill** —— 论文写作辅助工作台
版本：MVP v0.1
日期：2026-11-22

---

## 0. 一句话定位

面向学生与研究者（本科课程论文 → 博士期刊投稿）的**本地优先论文写作辅助软件**：帮你选题澄清、管理文献、搭大纲、分节写作、规范引用、版本迭代、多格式导出——**辅助思考与表达，不代写、不虚构**。

## 1. 目标用户与场景

| 用户 | 场景 | 核心痛点 |
|---|---|---|
| 本科生 | 课程论文、毕业论文 | 不会搭结构；引用格式乱；文献管理靠文件夹 |
| 硕士生 | 学位论文 | 导师意见来回改，版本混乱；文献多找不到 |
| 博士/研究者 | 期刊投稿 | 大纲-文献-正文三张皮；改稿要出修改说明 |

反目标用户：想"一键生成全文直接交"的人。产品在交互上明确不支持整篇代写。

## 2. 产品原则（硬约束，写入代码）

1. **先思考后表达**：AI 只在大纲和分节层面介入，永不出"全文生成"按钮
2. **建议可解释**：每次 AI 改写展示变更说明 + 可一键撤销（版本快照）
3. **不代做学术判断**：论证、结论的关键句由用户确认；AI 建议标注为建议
4. **防幻觉引用**：参考文献只能来自「用户文献库 + Crossref/Semantic Scholar 实时查询」两个白名单源；AI 输出中出现库外引用 → 标红拦截
5. **合规**：AI 改写不规避查重/AI 检测，不内置任何"降重/降AIGC"功能（与学术诚信冲突）；AI 使用情况可导出声明
6. **本地优先**：数据存本地 SQLite；AI 调用需用户显式配置密钥，未配置时所有 AI 功能降级为"模板+规则"模式，产品依然完整可用

## 3. 核心功能（MVP 范围）

### 3.1 论文项目
- 字段：题目、类型（课程/毕业/期刊/报告）、学科、学校/期刊要求（文本+格式参数）、截止日期、导师
- 项目卡片列表 + 归档

### 3.2 文献库（每项目独立）
- 导入：DOI（Crossref 实时元数据）、BibTeX、RIS、手工
- 字段：标题/作者/年份/期刊/DOI/标签/分组/笔记/高亮片段（含页码）
- 引用格式化：APA / GB/T 7714 / MLA / Chicago（Harvard 后续）
- **防幻觉核心表**：`references` 表是全文唯一引用白名单

### 3.3 构思区
- 研究问题卡片 → 拆解为：背景/问题/方法/数据/论证/结论 六栏看板
- 文献缺口笔记（人工 + AI 辅助总结库内文献的共同局限）

### 3.4 大纲编辑器
- 自动生成初版大纲（按论文类型模板 + 研究问题）
- 章节拖拽排序（MVP 用上移/下移按钮实现，拖拽 v0.2）
- 每节绑定：参考文献多选、笔记、写作要求（字数/要点）
- 大纲版本快照

### 3.5 写作工作台
- 左侧章节树（同步大纲），右侧编辑器，逐节写作
- AI 操作（需配置密钥）：扩写/缩写/改写/学术化/语法修正；三档模式（保守润色/结构重写/自由扩写）
- **变更说明**：每次 AI 操作前弹卡片「将做什么修改 + 为什么」，确认后执行，生成版本快照
- 未配置 AI 时：提供结构检查清单、连接词替换表等规则化辅助
- 引用插入：从文献库选取 → 插入 [n] 标记，段落旁显示证据来源

### 3.6 引用与防幻觉
- 段落级"证据标注"：AI 生成/改写的段落自动附加来源引用
- 可疑引用检测：正文 [n] 与文献库比对；AI 文本中的新引用必须先入库
- 「缺少依据」提示：用户或 AI 断言无引用支撑时，行内标黄提醒（不阻止写作，只提醒）

### 3.7 版本与审阅
- 自动快照：编辑停顿 30s / AI 操作后 / 手动
- 版本列表 + diff 对比 + 一键回滚
- 导师意见清单（每条意见可勾选处理状态）→ 导出修改说明

### 3.8 导出
- Markdown（.md）/ Word（.docx，docx 库生成）
- 自动汇编：摘要、关键词、正文（[n] → 编号）、参考文献表（按选定格式）
- 论文格式参数（字号/行距/页边距）写入 docx 样式

## 4. 用户使用流程

```
创建项目 →（A）导入文献/建文献库
        →（B）构思区澄清研究问题（六栏卡片）
        →（C）生成大纲（模板 or AI）→ 调整顺序 → 绑定文献
        →（D）逐节写作 ←→ 插入引用[n] ←→ AI 润色（变更说明→快照）
        →（E）版本对比 / 处理导师意见清单
        →（F）导出 docx/md（自动生成参考文献表）
```
A/B 可并行；D 阶段强制分节（无全文生成入口）。

## 5. 信息架构与页面

```
/                     项目列表（+新建）
/p/[id]               项目总览（进度仪表 + 快捷入口 + 导师意见摘要）
/p/[id]/library       文献库（列表/分组 + 导入DOI/BibTeX/RIS + 引用片段）
/p/[id]/ideas         构思区（六栏研究看板）
/p/[id]/outline       大纲编辑器（树 + 绑定文献/笔记/要求）
/p/[id]/write         写作工作台（左章节树 + 中编辑器 + 右文献/版本抽屉）
/p/[id]/write?sec=xx  定位到节
/p/[id]/versions      版本历史（diff + 回滚）
/p/[id]/export        导出（格式选择 + 模板参数 + 预览）
/settings             AI 配置（provider/密钥/模型）+ 数据位置 + 学术诚信声明
```

## 6. 数据库设计（SQLite，Drizzle ORM）

```sql
projects(id, title, type, discipline, requirements, deadline, advisor, format_style, created_at, updated_at, archived)

references(id, project_id, title, authors, year, venue, doi, url, type,
           tags, group_name, notes, abstract, source,  -- source: manual|crossref|bibtex|ris
           created_at)

snippets(id, ref_id, project_id, text, page, note, created_at)  -- 高亮/引用片段

ideas(id, project_id, column,  -- background|question|method|data|argument|conclusion
      content, order_no, created_at)

outline_nodes(id, project_id, parent_id, title, level, order_no,
              requirements, notes, ref_ids(json), created_at, updated_at)

sections(id, project_id, node_id, content, word_count, updated_at)
  -- node 与 section 1:1；删除大纲保留 section（可恢复）

versions(id, project_id, section_id, content, reason,  -- auto|ai-polish|manual|rollback
         ai_meta(json), created_at)

comments(id, project_id, section_id, text, status,  -- open|resolved
         reply, created_at, resolved_at)  -- 导师意见

settings(key, value)  -- ai_provider, ai_key, ai_model, export_prefs
```

索引：project_id 外键全部建索引；versions 按 (section_id, created_at)。

## 7. MVP 任务清单（实现顺序 = 依赖序）

**P0 地基（必须）**
1. Next.js 脚手架 + SQLite + Drizzle + 基础布局（浅色、长时写作友好）
2. projects CRUD + 项目列表页

**P0 文献库**
3. references + snippets 表；文献列表页（分组/标签/搜索）
4. DOI 导入（Crossref API，服务端路由）
5. BibTeX / RIS 解析导入；引用格式化引擎（APA/GB-T 7714/MLA/Chicago）
6. 引用片段（snippets）管理

**P0 构思与大纲**
7. ideas 六栏看板（增删改排序）
8. outline_nodes 树 + 章节上移下移 + 绑定文献/笔记/要求
9. 大纲自动生成（类型模板；AI 可选增强）

**P0 写作**
10. sections + 写作工作台（左树/中编辑/右抽屉）
11. 引用插入 [n]（从文献库选择，写入 ref_ids）
12. 版本快照（防抖自动 + 手动）+ versions 页 + diff + 回滚

**P1 AI（需密钥，可降级）**
13. settings 页 + AI provider 抽象（OpenAI/Claude/自定义 baseURL 兼容本地）
14. 五种 AI 操作 + 三档模式 + 变更说明卡 + 操作后快照
15. 防幻觉校验：AI 输出引用白名单比对 + 拦截提示

**P1 导出与收尾**
16. Markdown 导出（引用编号 + 参考文献表）
17. docx 导出（docx npm 库；样式参数）
18. 导师意见清单 + 修改说明导出
19. 摘要/关键词编辑与汇编

**暂缓**（按 PRD）：团队协作、投稿系统、查重、LaTeX 高级排版、移动端、PDF 解析导入（v0.2，需 pdf-parse 服务端）。

## 8. 技术架构

```
Next.js 15 (App Router) + TypeScript + Tailwind
数据: better-sqlite3 + drizzle-orm（本地文件 paperwriter.db）
API: Route Handlers (/api/projects /api/references /api/import/doi ...)
AI:  服务端 /api/ai/* 统一代理（密钥不进前端）；
     Provider 接口 { chat(messages, opts) } → openai 兼容 | claude | mock(降级)
文献元数据: Crossref REST（无密钥，服务端调用）
导出: docx + 自研 markdown 汇编器
diff: 自研行级 LCS（轻量，避免引大库）
```

降级原则：无密钥 → AI 按钮置灰并提示；其余功能 100% 可用。

## 9. 风险与学术合规

| 风险 | 对策 |
|---|---|
| AI 幻觉引用 | 白名单双源（库+Crossref）；[n] 实时比对拦截；导出前校验报告 |
| 被当代写工具 | 无全文生成入口；分节上限；AI 改写留痕（ai_meta）；导出 AI 使用声明 |
| 学校 AI 政策差异 | settings 内置政策自查清单；导出可选「AI 使用披露」附录 |
| 数据丢失 | SQLite 单文件 + 每日备份副本到 ./backups；导出即存档 |
| 密钥安全 | 仅存本地 settings 表；前端永不接触密钥 |
| 版权 | 引用片段仅存摘录+页码；不全文存储分发 |

## 10. 待确认问题（不阻塞，默认已给）

1. AI 默认 provider：**默认 OpenAI 兼容接口（可填本地 Ollama baseURL），Claude 二选项**——是否要默认 Claude？
2. 引用格式默认：**中文场景默认 GB/T 7714，英文 APA**——可切换，是否 OK？
3. docx 样式模板：MVP 给 3 套（中文高校常用/通用学术/简洁）——需指定你学校模板吗？
4. 数据目录：默认 `~/paperwriter-data/`——要跟随项目目录吗？
