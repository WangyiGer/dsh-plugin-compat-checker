import { defineTool } from '@deepseek-ai/dsh-tools';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import semver from 'semver';

export const name = 'compat-checker';
export const inject = ['tools'];

const nodeRequire = createRequire(import.meta.url);

/** 动态发现 profile 的 node_modules：pnpm link 会把 import.meta.url 解析到源目录，不能靠它反推。 */
function findProfileNodeModules() {
  const candidates = new Set();
  if (process.env.DSH_PROFILE_DIR) candidates.add(path.join(process.env.DSH_PROFILE_DIR, 'node_modules'));
  try {
    const pj = nodeRequire.resolve('@deepseek-ai/dsh-tools/package.json');
    candidates.add(path.resolve(path.dirname(pj), '..', '..'));
  } catch {}
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 7; i++) { candidates.add(path.join(dir, 'node_modules')); dir = path.dirname(dir); }
  // 默认 profile 路径兜底（跨用户可移植）
  const home = os.homedir();
  candidates.add(path.join(home, '.dsh', 'profiles', 'desktop', 'node_modules'));
  candidates.add(path.join(home, '.dsh', 'profiles', 'web', 'node_modules'));

  let best = null, bestCount = -1;
  for (const c of candidates) {
    const names = allInstalled(c);
    let score = 0;
    for (const k of names.keys()) if (/(^dsh-|@dsh-market\/|@dsh-ops\/|^@local\/dsh-)/.test(k)) score++;
    if (score > bestCount) { bestCount = score; best = c; }
  }
  return best;
}

/** 从任一已装 DSH 包读取版本；dsh-tools 与 DSH CLI 同版本发布。 */
function detectDshVersion() {
  if (process.env.DSH_INSTALL_DIR) {
    try {
      const v = readJson(path.join(process.env.DSH_INSTALL_DIR, 'package.json'))?.version;
      if (v) return v;
    } catch {}
  }
  try {
    const pj = nodeRequire.resolve('@deepseek-ai/dsh-tools/package.json');
    const v = readJson(pj)?.version;
    if (v) return v;
  } catch {}
  return null;
}

/** 合并 profile 与 DSH 宿主 node_modules：宿主提供的 @deepseek-ai/* 不算“未安装”。 */
function mergedInstalled(profileNm) {
  const merged = allInstalled(profileNm);
  let hostNm = null;
  try {
    if (process.env.DSH_INSTALL_DIR) hostNm = path.resolve(process.env.DSH_INSTALL_DIR, '..', '..');
  } catch {}
  if (!hostNm) {
    try {
      hostNm = path.resolve(nodeRequire.resolve('@deepseek-ai/dsh-tools/package.json'), '..', '..', '..');
    } catch {}
  }
  if (hostNm) {
    for (const [k, v] of allInstalled(hostNm)) if (!merged.has(k)) merged.set(k, v);
  }
  return merged;
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

/** 收集 node_modules 下所有可解析的包（含普通依赖，供 peer 检查用）。 */
function allInstalled(nm) {
  const map = new Map();
  const pushScope = (dir, prefix) => {
    let es;
    try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      if (!e.isDirectory()) continue;
      const full = path.join(dir, e.name);
      if (prefix === '' && e.name.startsWith('@')) {
        // 子 scope 在下面单独处理
        continue;
      }
      const pj = readJson(path.join(full, 'package.json'));
      if (pj && pj.name) map.set(pj.name, pj.version || '0.0.0');
    }
  };
  pushScope(nm, '');
  // 处理 @scope/* 目录
  let roots;
  try { roots = fs.readdirSync(nm, { withFileTypes: true }); } catch { return map; }
  for (const r of roots) {
    if (!r.isDirectory() || !r.name.startsWith('@')) continue;
    const full = path.join(nm, r.name);
    let es;
    try { es = fs.readdirSync(full, { withFileTypes: true }); } catch { continue; }
    for (const e of es) {
      if (!e.isDirectory()) continue;
      const pj = readJson(path.join(full, e.name, 'package.json'));
      if (pj && pj.name) map.set(pj.name, pj.version || '0.0.0');
    }
  }
  return map;
}

/** 只把 DSH 相关包当作插件。 */
function dshPlugins(installedDirs) {
  const found = new Map();
  for (const nm of installedDirs) {
    for (const [pkgName, version] of allInstalled(nm)) {
      const isDsh = /(^|\/)(dsh-|@dsh-market\/|@dsh-ops\/|@local\/dsh-)/.test(pkgName);
      if (!isDsh || found.has(pkgName)) continue;
      const scopeIdx = pkgName.indexOf('/');
      const rel = scopeIdx > 0 ? pkgName.split('/') : [pkgName];
      const dir = path.join(nm, ...rel);
      const pj = readJson(path.join(dir, 'package.json')) || {};
      found.set(pkgName, {
        name: pkgName,
        version,
        dir,
        peer: pj.peerDependencies || {},
        deps: pj.dependencies || {},
        dshRange: pj.engines?.dsh || pj.dshVersionRange || null
      });
    }
  }
  return [...found.values()];
}

function satisfies(version, range) {
  if (!range) return true;
  if (!semver.validRange(range) || !semver.valid(version)) return false;
  return semver.satisfies(version, range, { includePrerelease: true });
}

function analyze(plugins, installed, targetDsh) {
  const results = [];
  for (const p of plugins) {
    const issues = [];
    if (p.dshRange && !satisfies(targetDsh, p.dshRange)) {
      issues.push({ severity: 'error', type: 'engine', message: `${p.name}@${p.version} 要求 DSH ${p.dshRange}，目标为 ${targetDsh}` });
    }
    for (const [peer, range] of Object.entries(p.peer)) {
      const actual = installed.get(peer);
      if (!actual) {
        issues.push({ severity: 'warning', type: 'peer-missing', message: `${p.name} 声明 peer 依赖 ${peer}@${range}，但未安装` });
      } else if (!satisfies(actual, range)) {
        issues.push({ severity: 'error', type: 'peer-version', message: `${p.name} 要求 ${peer}@${range}，实际 ${actual}` });
      }
    }
    const status = issues.some(i => i.severity === 'error') ? 'blocked'
      : issues.length ? 'warning' : 'ok';
    results.push({ name: p.name, version: p.version, status, issues });
  }
  return results.sort((a, b) => {
    const rank = { blocked: 0, warning: 1, ok: 2 };
    return rank[a.status] - rank[b.status];
  });
}

function render(results, targetDsh, pluginCount) {
  const blocked = results.filter(r => r.status === 'blocked').length;
  const warned = results.filter(r => r.status === 'warning').length;
  const L = [];
  L.push(`# DSH 插件兼容性预检报告`);
  L.push('');
  L.push(`- 目标 DSH: ${targetDsh}`);
  L.push(`- 已扫描插件: ${pluginCount}`);
  L.push(`- 阻塞: ${blocked} · 警告: ${warned}`);
  L.push('');
  if (results.length === 0) {
    L.push('未发现 DSH 插件。可用 pluginDir 参数指定插件目录。');
    return L.join('\n');
  }
  for (const r of results) {
    const icon = r.status === 'blocked' ? '✗' : r.status === 'warning' ? '⚠' : '✓';
    L.push(`${icon} ${r.name}@${r.version} — ${r.status}`);
    for (const i of r.issues) L.push(`   [${i.severity}/${i.type}] ${i.message}`);
  }
  L.push('');
  L.push('说明：仅检查可静态推断的依赖与版本约束。运行时 API 破坏需结合 DSH 实际更新日志判断。');
  return L.join('\n');
}

const reportSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    report: { type: 'string', required: true, description: 'Markdown 格式的完整报告。' },
    summary: { type: 'string', required: true, description: '一句话汇总。' },
    issueCount: { type: 'integer', required: true, description: '问题总数。' }
  }
};

export async function apply(ctx, config = {}) {
  const extraDirs = Array.isArray(config.pluginDirs) ? config.pluginDirs : [];

  const run = (args) => {
    const profileNm = findProfileNodeModules() || path.join(os.homedir(), '.dsh', 'profiles', 'desktop', 'node_modules');
    const dirs = [profileNm, ...extraDirs, ...(args.pluginDir ? [args.pluginDir] : [])];
    const installed = mergedInstalled(profileNm);
    const plugins = dshPlugins(dirs);
    const targetDsh = args.targetDshVersion || detectDshVersion() || 'unknown';
    const results = analyze(plugins, installed, targetDsh);
    const report = render(results, targetDsh, plugins.length);
    const issueCount = results.reduce((n, r) => n + r.issues.length, 0);
    const blocked = results.filter(r => r.status === 'blocked').length;
    return { report, summary: `扫描 ${plugins.length} 个插件，发现 ${issueCount} 个问题（${blocked} 个阻塞）`, issueCount };
  };

  ctx.tools.register(defineTool({
    name: 'compat_check',
    description: '检查当前已装 DSH 插件的兼容性：peer 依赖缺失或版本不符、插件声明的 DSH 版本约束。更新 DSH 或插件之前运行，可提前发现冲突。',
    parameters: {
      pluginDir: { type: 'string', description: '可选的额外插件目录（绝对路径）。' },
      targetDshVersion: { type: 'string', description: '可选的 DSH 目标版本，缺省用当前安装版本。' }
    },
    output: {
      schema: reportSchema,
      render: (_args, value) => [{ type: 'text', text: value.report }]
    },
    execute: (args) => run(args)
  }));

  ctx.tools.register(defineTool({
    name: 'compat_simulate',
    description: '模拟把 DSH 升级到指定版本后的插件兼容性，不改动任何文件。用于更新前判断哪些插件会出问题。',
    parameters: {
      targetDshVersion: { type: 'string', required: true, description: '要模拟的 DSH 目标版本，例如 0.3.0。' },
      pluginDir: { type: 'string', description: '可选的额外插件目录（绝对路径）。' }
    },
    output: {
      schema: reportSchema,
      render: (_args, value) => [{ type: 'text', text: value.report }]
    },
    execute: (args) => run({ ...args, targetDshVersion: args.targetDshVersion })
  }));

  ctx.logger?.info?.('[compat-checker] 已注册 compat_check / compat_simulate');
}
