#!/usr/bin/env node
/*
 * 把 CZ-10B 顶层会话写回 Rocket3D 工作区注册表（幂等 + 不变式自检）。
 *
 * 为什么需要它：workspace.json 的 `initialized:true` 让服务**跳过 bootstrap**（bootstrap
 * 只在首次建库时按 cwd 分组），所以迁移进来的会话不会被自动登记；而运行中的服务每次变更
 * 都会按内存头索引 prune 掉它"不认识"的成员（19:13 重启时日志文件还是坏的 → 头索引缺失
 * → 成员被剪成只剩当前会话并落盘）。因此必须显式写回，且**在服务停止时写**才不会被冲掉。
 *
 * 只登记顶层会话（无 parentSession）：subagent(bare-uuid) 与 mnemon-* 是子/内部会话，
 * 注册表本来就不收录它们（旧工作区也只登记了 3 个）。
 *
 * 用法：node tools/set_workspace_registry.mjs [--apply]   （默认 dry-run）
 * 完整收尾（终端执行，服务停止时才写才不会白做）：
 *   systemctl --user stop dsh-web \
 *     && node ~/projects/Rocket3D/tools/set_workspace_registry.mjs --apply \
 *     && systemctl --user start dsh-web
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const APPLY = process.argv.includes('--apply');
// 演练支持：MIG_HOME / MIG_NEW_CWD（与 migrate_all_sessions.sh 一致）
const HOME = process.env.MIG_HOME || os.homedir();
const NEW_PATH = process.env.MIG_NEW_CWD || '/home/huangaf/projects/Rocket3D';
const OLD_PATH = process.env.MIG_OLD_CWD || '/home/huangaf/projects/LongMarch10BRocket3D';
const WS_JSON = path.join(HOME, '.dsh', 'storages', 'workspace.json');
const NEW_KEY = '--' + NEW_PATH.replace(/^\//, '').replaceAll('/', '-') + '--';

// 顶层会话 = 新键目录下 session-* 且头行无 parentSession；从磁盘头行判定，不硬编码。
const zlib = await import('node:zlib');
const sessDir = path.join(HOME, '.dsh', 'sessions', NEW_KEY);
const M = [0x28, 0xb5, 0x2f, 0xfd];
const topLevel = [];
for (const id of fs.readdirSync(sessDir).sort()) {
  if (!id.startsWith('session-')) continue;
  const p = path.join(sessDir, id, 'session.v4.jsonl.zstd');
  if (!fs.existsSync(p)) continue;
  const b = fs.readFileSync(p);
  const idx = []; for (let i = 0; i + 4 <= b.length; i++) if (b[i] === M[0] && b[i + 1] === M[1] && b[i + 2] === M[2] && b[i + 3] === M[3]) idx.push(i);
  if (idx.length < 2) { console.log(`跳过（仍非多帧，先跑 fix_session_log_frames.mjs）: ${id.slice(0, 34)}`); continue; }
  const h = JSON.parse(zlib.zstdDecompressSync(b.subarray(idx[0], idx[1])).toString('utf8'));
  if (h.parentSession) continue;                       // 子会话不登记
  topLevel.push(id);
}

const d = JSON.parse(fs.readFileSync(WS_JSON, 'utf8'));
const tbl = d.tables.workspaces; const g = d.global;
let nid, rec;
for (const [k, v] of Object.entries(tbl)) if (v.path === NEW_PATH) { nid = k; rec = v; }
if (!rec) { console.error(`注册表里没有 ${NEW_PATH} 记录`); process.exit(1); }

const before = [...(rec.sessionIds || [])];
const add = topLevel.filter(id => !before.includes(id));
rec.sessionIds = [...before, ...add];
// 顺带清理：任何记录里都不该再留旧 path 或已迁走的会话
for (const [k, v] of Object.entries(tbl)) {
  if (k === nid) continue;
  const stripped = (v.sessionIds || []).filter(id => !topLevel.includes(id));
  if (stripped.length !== (v.sessionIds || []).length) {
    v.sessionIds = stripped; v.updatedAt = new Date().toISOString();
    if (v.path === OLD_PATH && stripped.length === 0) { delete tbl[k]; g.workspaceIds = g.workspaceIds.filter(i => i !== k); }
  }
}
g.workspaceIds = [nid, ...g.workspaceIds.filter(i => i !== nid)];   // 当前工作区置顶
rec.updatedAt = new Date().toISOString();

// ── 发布前不变式自检（对齐 validateStoredState：破坏它会让服务启动失败）──────────
const order = g.workspaceIds;
if (new Set(order).size !== order.length) throw new Error('order 有重复 id');
const missing = order.filter(i => !tbl[i]); if (missing.length) throw new Error('order 引用缺失记录: ' + missing);
const extra = Object.keys(tbl).filter(k => !order.includes(k)); if (extra.length) throw new Error('table 有 order 外记录: ' + extra);
const paths = new Map(); const acc = new Map();
for (const [k, v] of Object.entries(tbl)) {
  if (paths.has(v.path)) throw new Error(`path 被两条记录声明: ${v.path}`);
  paths.set(v.path, k);
  for (const s of v.sessionIds || []) { if (acc.has(s)) throw new Error(`会话重复归属: ${s}`); acc.set(s, k); }
}

console.log(`${APPLY ? '写入' : '[dry-run]'} ${NEW_PATH}: ${before.length} → ${rec.sessionIds.length}`);
console.log('  新增:', add.join(', ') || '(无，已齐)');
console.log('  全部记录:', Object.values(tbl).map(v => `${v.path.split('/').pop()}=${(v.sessionIds || []).length}`).join(' '));

if (APPLY) {
  const tmp = WS_JSON + '.reg.tmp';
  fs.writeFileSync(tmp, JSON.stringify(d));
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, WS_JSON);                        // 同目录原子替换
  console.log('已落盘:', WS_JSON);
} else {
  console.log('确认无误后加 --apply（务必在 dsh-web 停止时执行）');
}
