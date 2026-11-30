import Database from 'better-sqlite3'
import path from 'path'
import fs from 'fs'

// 数据目录：项目下 data/（本地优先，单文件库）
const DATA_DIR = path.join(process.cwd(), 'data')
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
// 每日备份
const BACKUP_DIR = path.join(DATA_DIR, 'backups')
if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true })

const DB_PATH = path.join(DATA_DIR, 'paperwriter.db')
const globalForDb = globalThis as unknown as { __pw_db?: Database.Database }

export function getDb(): Database.Database {
  if (globalForDb.__pw_db) return globalForDb.__pw_db
  const db = new Database(DB_PATH)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  migrate(db)
  globalForDb.__pw_db = db
  return db
}

function migrate(db: Database.Database) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'course',
    discipline TEXT DEFAULT '',
    requirements TEXT DEFAULT '',
    deadline TEXT DEFAULT '',
    advisor TEXT DEFAULT '',
    format_style TEXT NOT NULL DEFAULT 'gbt7714',
    keywords TEXT DEFAULT '',
    abstract TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    archived INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS "references" (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    title TEXT NOT NULL,
    authors TEXT NOT NULL DEFAULT '',
    year TEXT DEFAULT '',
    venue TEXT DEFAULT '',
    doi TEXT DEFAULT '',
    url TEXT DEFAULT '',
    type TEXT NOT NULL DEFAULT 'article',
    tags TEXT DEFAULT '',
    group_name TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    abstract TEXT DEFAULT '',
    source TEXT NOT NULL DEFAULT 'manual',
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_refs_project ON "references"(project_id);
  CREATE TABLE IF NOT EXISTS snippets (
    id TEXT PRIMARY KEY,
    ref_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    text TEXT NOT NULL,
    page TEXT DEFAULT '',
    note TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (ref_id) REFERENCES "references"(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_snips_project ON snippets(project_id);
  CREATE TABLE IF NOT EXISTS ideas (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    column TEXT NOT NULL,
    content TEXT NOT NULL,
    order_no INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS outline_nodes (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    parent_id TEXT,
    title TEXT NOT NULL,
    level INTEGER NOT NULL DEFAULT 1,
    order_no INTEGER NOT NULL DEFAULT 0,
    requirements TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    ref_ids TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_nodes_project ON outline_nodes(project_id);
  CREATE TABLE IF NOT EXISTS sections (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    node_id TEXT NOT NULL UNIQUE,
    content TEXT NOT NULL DEFAULT '',
    word_count INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS versions (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    section_id TEXT NOT NULL,
    content TEXT NOT NULL,
    word_count INTEGER NOT NULL DEFAULT 0,
    reason TEXT NOT NULL DEFAULT 'auto',
    ai_meta TEXT DEFAULT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (section_id) REFERENCES sections(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_vers_section ON versions(section_id, created_at);
  CREATE TABLE IF NOT EXISTS comments (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    section_id TEXT DEFAULT NULL,
    text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    reply TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    resolved_at TEXT DEFAULT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

  -- ============ v0.3 原创性与 AI 合规 ============
  CREATE TABLE IF NOT EXISTS integrity_scans (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    scan_type TEXT NOT NULL DEFAULT 'local',   -- local | external
    provider TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'completed',  -- running | completed | failed
    created_at TEXT NOT NULL,
    completed_at TEXT DEFAULT NULL,
    summary_json TEXT DEFAULT '{}',
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_scans_project ON integrity_scans(project_id, created_at);

  CREATE TABLE IF NOT EXISTS integrity_matches (
    id TEXT PRIMARY KEY,
    scan_id TEXT NOT NULL,
    section_id TEXT DEFAULT NULL,
    node_id TEXT DEFAULT NULL,
    start_offset INTEGER NOT NULL DEFAULT 0,
    end_offset INTEGER NOT NULL DEFAULT 0,
    matched_text TEXT NOT NULL DEFAULT '',
    source_type TEXT NOT NULL DEFAULT '',      -- snippet | abstract | version | section | manual
    source_id TEXT DEFAULT '',
    source_title TEXT DEFAULT '',
    similarity REAL NOT NULL DEFAULT 0,
    citation_status TEXT NOT NULL DEFAULT 'needs_review',  -- cited | uncited | direct_quote | self_overlap | needs_review
    explanation TEXT DEFAULT '',
    FOREIGN KEY (scan_id) REFERENCES integrity_scans(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_matches_scan ON integrity_matches(scan_id);

  CREATE TABLE IF NOT EXISTS ai_risk_segments (
    id TEXT PRIMARY KEY,
    scan_id TEXT NOT NULL,
    section_id TEXT DEFAULT NULL,
    node_id TEXT DEFAULT NULL,
    start_offset INTEGER NOT NULL DEFAULT 0,
    end_offset INTEGER NOT NULL DEFAULT 0,
    text TEXT NOT NULL DEFAULT '',
    risk_level TEXT NOT NULL DEFAULT 'low',    -- low | medium | high
    reasons_json TEXT NOT NULL DEFAULT '[]',
    suggestions_json TEXT NOT NULL DEFAULT '[]',
    FOREIGN KEY (scan_id) REFERENCES integrity_scans(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_risk_scan ON ai_risk_segments(scan_id);

  CREATE TABLE IF NOT EXISTS ai_use_events (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    section_id TEXT DEFAULT NULL,
    version_id TEXT DEFAULT NULL,
    action TEXT NOT NULL DEFAULT '',           -- polish | expand | shorten | rewrite | grammar | outline
    mode TEXT DEFAULT '',
    citation_check_json TEXT DEFAULT NULL,
    user_confirmed INTEGER NOT NULL DEFAULT 0,
    occurred_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_aievents_project ON ai_use_events(project_id, occurred_at);
  `)
  // v0.4 增量列：projects.docx_template（docx 导出样式模板）
  const cols = db.prepare(`PRAGMA table_info(projects)`).all() as { name: string }[]
  if (!cols.some(c => c.name === 'docx_template')) {
    db.exec(`ALTER TABLE projects ADD COLUMN docx_template TEXT NOT NULL DEFAULT 'standard'`)
  }
}

export function dailyBackup(db: Database.Database) {
  try {
    const today = new Date().toISOString().slice(0, 10)
    const dest = path.join(BACKUP_DIR, `paperwriter-${today}.db`)
    if (!fs.existsSync(dest)) {
      db.backup(dest)
    }
  } catch { /* 备份失败不阻断 */ }
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
export const now = () => new Date().toISOString()
