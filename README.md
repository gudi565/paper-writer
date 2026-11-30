# 笔耕 PaperTill · 论文写作辅助工作台

**辅助思考与表达，不代写**——本地优先的论文写作工具：文献管理、大纲搭建、分节写作、AI 润色（可按校规关闭）、版本留痕、合规自查、自证材料包导出。

> ## 🔑 用你自己的 API Key，数据不出你的电脑
>
> 本工具**不内置、不代管任何 AI 服务**——AI 功能需要你在「设置」页填入**自己的 API Key**（DeepSeek / OpenAI / Claude / 本地 Ollama 均可）。
> - Key 只保存在**你本机**的数据库里，代码仓库里没有任何密钥
> - AI 调用从**你的电脑直接发给服务商**，本工具没有服务器、不经手任何数据
> - 没有 Key 也完全能用：文献管理、大纲、分节写作、合规自查等本地功能不受影响
>
> 👉 启动后打开 **`设置 → AI 配置`**，一分钟配好。详见下方[配置 AI（可选）](#配置-ai可选)。

- **数据 100% 在本机**：论文、文献、版本历史存在本机 SQLite，不上传、不收录进任何比对库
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

### 配置 AI（可选，推荐）

AI 辅助功能（润色 / 初稿起草 / 要点框架生成）需要**你自己的 API Key**。没有 Key 也完全能用：文献管理、大纲、分节写作、合规自查等本地功能不受影响。

**配置步骤（1 分钟）**：

1. 打开 **http://localhost:3000/settings → AI 配置**
2. 按下表填写，点「测试连接」看到 ✅ 后保存

| 服务商 | 获取 Key | 填写方式 |
|---|---|---|
| **DeepSeek**（推荐，便宜好用） | [platform.deepseek.com](https://platform.deepseek.com/) 注册 → API Keys | 服务商选「OpenAI 兼容」；Base URL `https://api.deepseek.com/v1`；模型 `deepseek-chat` |
| **OpenAI** | [platform.openai.com](https://platform.openai.com/) | 服务商选「OpenAI 兼容」；Base URL 留空；模型如 `gpt-4o-mini` |
| **Anthropic Claude** | [console.anthropic.com](https://console.anthropic.com/) | 服务商选「Anthropic」；模型如 `claude-sonnet-4-5` |
| **本地 Ollama**（免费、完全离线） | [ollama.com](https://ollama.com/) 下载安装后 `ollama pull qwen2.5:7b` | 服务商选「OpenAI 兼容」；Base URL `http://localhost:11434/v1`；模型 `qwen2.5:7b`；Key 随便填一个非空值 |

> 🔒 **你的 Key 只保存在本机数据库（`data/paperwriter.db`）**——不在代码里、不上传、不经过任何中间服务器。AI 调用是你的电脑直接请求服务商。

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
