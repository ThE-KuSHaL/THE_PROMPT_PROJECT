import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import type {
  DesignTokens,
  GenerationMode,
  RuntimeKind,
  TargetFramework,
  VaultRunDetail,
  VaultRunSummary
} from '../types';

export interface SaveVaultRunInput {
  id?: string;
  url: string;
  domain: string;
  createdAt?: string;
  folderPath: string;
  framework: TargetFramework;
  mode: GenerationMode;
  modelId: string;
  runtime: RuntimeKind;
  isVisionModel: boolean;
  domChars: number;
  domTokensEst: number;
  durationMs: number;
  promptMarkdown: string;
  screenshotBuffer?: Buffer;
  designTokens?: DesignTokens;
  domSkeleton?: string;
}

export interface RerunArtifacts {
  url: string;
  domain: string;
  screenshotBase64: string;
  designTokens: DesignTokens;
  domSkeleton: string;
  domChars: number;
  domTokensEst: number;
}

export function sanitizeDomainForFolder(domain: string): string {
  const cleaned = domain
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/[^a-z0-9.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || 'site';
}

export function formatVaultTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds())
  ].join('');
}

let sqlJsPromise: Promise<SqlJsStatic> | null = null;

async function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsPromise) {
    const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
    const wasmBinary = fs.readFileSync(wasmPath);
    sqlJsPromise = initSqlJs({ wasmBinary });
  }
  return sqlJsPromise;
}

export class VaultDatabase {
  private readonly vaultRoot: string;
  private readonly dbPath: string;
  private db: Database | null = null;

  constructor(vaultRoot: string) {
    this.vaultRoot = path.resolve(vaultRoot);
    this.dbPath = path.join(this.vaultRoot, 'history.db');
  }

  getVaultRoot(): string {
    return this.vaultRoot;
  }

  getDbPath(): string {
    return this.dbPath;
  }

  async init(): Promise<void> {
    if (this.db) return;
    fs.mkdirSync(this.vaultRoot, { recursive: true });
    const SQL = await getSqlJs();

    if (fs.existsSync(this.dbPath)) {
      const fileBytes = fs.readFileSync(this.dbPath);
      this.db = new SQL.Database(fileBytes);
    } else {
      this.db = new SQL.Database();
    }

    this.db.run(`
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        url TEXT NOT NULL,
        domain TEXT NOT NULL,
        created_at TEXT NOT NULL,
        folder_path TEXT NOT NULL,
        framework TEXT NOT NULL,
        mode TEXT NOT NULL,
        model_id TEXT NOT NULL,
        runtime TEXT NOT NULL,
        is_vision_model INTEGER NOT NULL,
        dom_chars INTEGER NOT NULL,
        dom_tokens_est INTEGER NOT NULL,
        duration_ms INTEGER NOT NULL,
        prompt_preview TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_runs_created_at ON runs(created_at DESC);
    `);

    this.persistAtomically();
  }

  private ensureDb(): Database {
    if (!this.db) {
      throw new Error('VaultDatabase has not been initialized. Call init() first.');
    }
    return this.db;
  }

  private persistAtomically(): void {
    const db = this.ensureDb();
    fs.mkdirSync(this.vaultRoot, { recursive: true });
    const exported = Buffer.from(db.export());
    const tmpPath = `${this.dbPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, exported);
    fs.renameSync(tmpPath, this.dbPath);
  }

  allocateRunFolder(domain: string, date = new Date()): string {
    fs.mkdirSync(this.vaultRoot, { recursive: true });
    const baseName = `${formatVaultTimestamp(date)}_${sanitizeDomainForFolder(domain)}`;
    let candidate = path.join(this.vaultRoot, baseName);
    let suffix = 2;
    while (fs.existsSync(candidate)) {
      candidate = path.join(this.vaultRoot, `${baseName}-${suffix}`);
      suffix += 1;
    }
    fs.mkdirSync(candidate, { recursive: true });
    return candidate;
  }

  saveRun(input: SaveVaultRunInput): VaultRunSummary {
    const db = this.ensureDb();
    const id = input.id || crypto.randomUUID();
    const createdAt = input.createdAt || new Date().toISOString();
    const folderPath = path.resolve(input.folderPath);
    fs.mkdirSync(folderPath, { recursive: true });

    if (input.screenshotBuffer) {
      fs.writeFileSync(path.join(folderPath, 'screenshot.jpg'), input.screenshotBuffer);
    }
    if (input.designTokens) {
      fs.writeFileSync(
        path.join(folderPath, 'design-tokens.json'),
        JSON.stringify(input.designTokens, null, 2),
        'utf-8'
      );
    }
    if (input.domSkeleton !== undefined) {
      fs.writeFileSync(path.join(folderPath, 'dom-skeleton.html'), input.domSkeleton, 'utf-8');
    }
    fs.writeFileSync(path.join(folderPath, 'prompt.md'), input.promptMarkdown, 'utf-8');

    const promptPreview = input.promptMarkdown
      .replace(/^#+\s*/gm, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 180);

    db.run(
      `INSERT OR REPLACE INTO runs (
        id, url, domain, created_at, folder_path, framework, mode,
        model_id, runtime, is_vision_model, dom_chars, dom_tokens_est, duration_ms, prompt_preview
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.url,
        input.domain,
        createdAt,
        folderPath,
        input.framework,
        input.mode,
        input.modelId,
        input.runtime,
        input.isVisionModel ? 1 : 0,
        input.domChars,
        input.domTokensEst,
        Math.round(input.durationMs),
        promptPreview
      ]
    );

    this.persistAtomically();

    return {
      id,
      url: input.url,
      domain: input.domain,
      createdAt,
      folderPath,
      framework: input.framework,
      mode: input.mode,
      modelId: input.modelId,
      runtime: input.runtime,
      isVisionModel: input.isVisionModel,
      domChars: input.domChars,
      domTokensEst: input.domTokensEst,
      durationMs: Math.round(input.durationMs),
      promptPreview
    };
  }

  listRuns(searchQuery = ''): VaultRunSummary[] {
    const db = this.ensureDb();
    const trimmed = searchQuery.trim();
    const stmt = trimmed
      ? db.prepare(`
          SELECT * FROM runs
          WHERE domain LIKE ? OR url LIKE ? OR model_id LIKE ? OR framework LIKE ? OR prompt_preview LIKE ?
          ORDER BY created_at DESC
        `)
      : db.prepare('SELECT * FROM runs ORDER BY created_at DESC');

    if (trimmed) {
      const like = `%${trimmed}%`;
      stmt.bind([like, like, like, like, like]);
    }

    const rows: VaultRunSummary[] = [];
    while (stmt.step()) {
      const row = stmt.getAsObject();
      rows.push({
        id: String(row.id),
        url: String(row.url),
        domain: String(row.domain),
        createdAt: String(row.created_at),
        folderPath: String(row.folder_path),
        framework: String(row.framework) as TargetFramework,
        mode: String(row.mode) as GenerationMode,
        modelId: String(row.model_id),
        runtime: String(row.runtime) as RuntimeKind,
        isVisionModel: Number(row.is_vision_model) === 1,
        domChars: Number(row.dom_chars),
        domTokensEst: Number(row.dom_tokens_est),
        durationMs: Number(row.duration_ms),
        promptPreview: String(row.prompt_preview)
      });
    }
    stmt.free();
    return rows;
  }

  getRunSummary(runId: string): VaultRunSummary | null {
    const db = this.ensureDb();
    const stmt = db.prepare('SELECT * FROM runs WHERE id = ? LIMIT 1');
    stmt.bind([runId]);
    let summary: VaultRunSummary | null = null;
    if (stmt.step()) {
      const row = stmt.getAsObject();
      summary = {
        id: String(row.id),
        url: String(row.url),
        domain: String(row.domain),
        createdAt: String(row.created_at),
        folderPath: String(row.folder_path),
        framework: String(row.framework) as TargetFramework,
        mode: String(row.mode) as GenerationMode,
        modelId: String(row.model_id),
        runtime: String(row.runtime) as RuntimeKind,
        isVisionModel: Number(row.is_vision_model) === 1,
        domChars: Number(row.dom_chars),
        domTokensEst: Number(row.dom_tokens_est),
        durationMs: Number(row.duration_ms),
        promptPreview: String(row.prompt_preview)
      };
    }
    stmt.free();
    return summary;
  }

  getRunDetail(runId: string): VaultRunDetail | null {
    const summary = this.getRunSummary(runId);
    if (!summary) return null;

    const screenshotPath = path.join(summary.folderPath, 'screenshot.jpg');
    const tokensPath = path.join(summary.folderPath, 'design-tokens.json');
    const domPath = path.join(summary.folderPath, 'dom-skeleton.html');
    const promptPath = path.join(summary.folderPath, 'prompt.md');

    const screenshotDataUrl = fs.existsSync(screenshotPath)
      ? `data:image/jpeg;base64,${fs.readFileSync(screenshotPath).toString('base64')}`
      : '';

    const designTokens: DesignTokens = fs.existsSync(tokensPath)
      ? (JSON.parse(fs.readFileSync(tokensPath, 'utf-8')) as DesignTokens)
      : {
          url: summary.url,
          title: summary.domain,
          viewport: { width: 1280, height: 800 },
          colors: [],
          fontFamilies: [],
          typographyScale: [],
          borderRadii: [],
          boxShadows: [],
          layoutPrimitives: []
        };

    const domSkeleton = fs.existsSync(domPath) ? fs.readFileSync(domPath, 'utf-8') : '';
    const promptMarkdown = fs.existsSync(promptPath) ? fs.readFileSync(promptPath, 'utf-8') : '';

    return {
      ...summary,
      screenshotDataUrl,
      screenshotPath,
      designTokens,
      domSkeleton,
      promptMarkdown
    };
  }

  getRunArtifactsForRerun(runId: string): RerunArtifacts | null {
    const summary = this.getRunSummary(runId);
    if (!summary) return null;

    const screenshotPath = path.join(summary.folderPath, 'screenshot.jpg');
    const tokensPath = path.join(summary.folderPath, 'design-tokens.json');
    const domPath = path.join(summary.folderPath, 'dom-skeleton.html');

    if (!fs.existsSync(screenshotPath) || !fs.existsSync(tokensPath) || !fs.existsSync(domPath)) {
      return null;
    }

    const screenshotBase64 = fs.readFileSync(screenshotPath).toString('base64');
    const designTokens = JSON.parse(fs.readFileSync(tokensPath, 'utf-8')) as DesignTokens;
    const domSkeleton = fs.readFileSync(domPath, 'utf-8');

    return {
      url: summary.url,
      domain: summary.domain,
      screenshotBase64,
      designTokens,
      domSkeleton,
      domChars: domSkeleton.length,
      domTokensEst: Math.ceil(domSkeleton.length / 4)
    };
  }

  deleteRun(runId: string): boolean {
    const summary = this.getRunSummary(runId);
    if (!summary) return false;

    const db = this.ensureDb();
    db.run('DELETE FROM runs WHERE id = ?', [runId]);
    this.persistAtomically();

    const resolvedFolder = path.resolve(summary.folderPath);
    const resolvedRoot = path.resolve(this.vaultRoot);
    if (resolvedFolder.startsWith(resolvedRoot + path.sep) && fs.existsSync(resolvedFolder)) {
      fs.rmSync(resolvedFolder, { recursive: true, force: true });
    }
    return true;
  }

  close(): void {
    if (this.db) {
      this.persistAtomically();
      this.db.close();
      this.db = null;
    }
  }
}
