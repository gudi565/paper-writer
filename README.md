# 笔耕 PaperTill · 论文写作辅助工作台

**辅助思考与表达，不代写**——本地优先的论文写作工具：文献管理、大纲搭建、分节写作、AI 润色（可按校规关闭）、版本留痕、合规自查、自证材料包导出。

- **数据 100% 在本机**：论文、文献、版本历史存在本机 SQLite，不上传、不收录进任何比对库
- **API Key 只存本机**：AI 服务（DeepSeek/OpenAI/Claude/本地 Ollama）的密钥保存在你电脑的数据库里，调用从你的电脑直接发给服务商，无中间服务器
- **写作过程留痕**：版本快照 + AI 使用台账，被 AI 检测误判时可导出自证材料包申诉

## 快速开始（约 5 分钟）

### 前置要求

- [Node.js](https://nodejs.org/) 20 或更高版本（下载 LTS 版安装即可）
- Git（Mac 自带；Windows 装 [Git for Windows](https://git-scm.com/download/win)）

### 三步跑起来

```bash
# 1. 下载代码
git clone https://github.com/gudi565/paper-writer.git
cd paper-writer

# 2. 安装依赖
npm install

# 3. 启动
npm run dev
```

打开浏览器访问 **http://localhost:3000**，输入论文题目点「开始创作」即可。

### 配置 AI（可选）

不配置 AI 也能完整使用文献管理、大纲、分节写作、合规自查等全部本地功能。要用 AI 辅助（润色/起草/框架生成）：

1. 打开 http://localhost:3000/settings
2. 服务商选「OpenAI 兼容」，Base URL 填服务商地址（如 DeepSeek：`https://api.deepseek.com/v1`），模型名填 `deepseek-chat`，API Key 填你在服务商后台获取的密钥
3. 点「测试连接」确认，然后保存

也支持 Anthropic Claude（服务商选 Anthropic），或完全本地的 Ollama（Base URL 填 `http://localhost:11434/v1`，模型名如 `qwen2.5:7b`）。

> 你的 API Key 只保存在本机数据库（`data/paperwriter.db`），不会出现在代码、日志或任何网络请求的第三方里。

## 功能一览

| 模块 | 说明 |
|---|---|
| 首页 | 输入题目即建项目，自动套用类型模板（毕业论文/期刊/课程论文/开题报告），每节带写作引导 |
| 文献库 | DOI（Crossref 实时）/ PDF 上传（自动识别 DOI）/ BibTeX / RIS / 手工导入；5 种引用格式；片段摘录 |
| 大纲 | 模板或 AI 生成、拖拽排序、逐节绑定文献 |
| 写作 | 分节写作 + AI 五种操作三种模式（确认卡→快照→台账）；引用白名单防幻觉 |
| 版本 | 自动快照、双选对比 diff、回滚；导师意见清单 |
| 合规 | 本地查重自查、引用审计、AI 使用台账与披露声明、风格风险提示（非检测结论）、复写辅导、自证材料包导出、可选外部检测 |
| 导出 | Markdown / Word(.docx，三套排版模板) / 修改说明 / 合规报告 / 自证材料包 |

## 学术诚信边界（设计底线）

- 没有「一键生成全文」功能——写作按章节推进，AI 只做教练不做枪手
- 不提供降重/降 AI 率功能——那是对抗检测，不解决写作问题
- 引用只认你的文献库与 Crossref 实时查询，AI 无法编造文献
- AI 修改全部留痕（快照+台账），可按学校要求生成披露声明
- 润色功能可按校规开关（部分高校禁止 AI 语言润色，如复旦）

## 数据与备份

- 数据库：`data/paperwriter.db`（已在 .gitignore 中，永不进代码仓库）
- 自动备份：每日首次运行备份到 `data/backups/`
- 迁移电脑：把整个 `data/` 文件夹拷到新机器同位置即可

## 技术栈

Next.js 15 (App Router) + TypeScript + Tailwind CSS + better-sqlite3；AI 走服务端代理（密钥不出本机）；文献元数据来自 Crossref API；docx 由 docx 库生成。

## License

MIT
