#!/usr/bin/env node
/*
 * 修复被"整文件重压成单帧"破坏的会话日志，让 DSH 重新认得它们。
 *
 * 根因（读 dsh-session-persistence-jsonl 源码 + 实测坐实）：
 *   DSH 的 .jsonl.zstd 是**追加式多帧**流——原生文件每写若干行就 flush 一帧
 *   （实测当前会话 891 行 / 437 帧）。加载时 readFirstZstdLine() 只解第一帧，并交给
 *   assertZstdHeaderFrame()：要求 `plaintext.indexOf(0x0A) === plaintext.length - 1`，
 *   即**首帧必须只含头行**。把整个文件压成单帧后，首帧解码=全文 → 断言抛
 *   "first frame is not exactly one header line" → listArtifacts 静默跳过该会话
 *   （连 filtered session 告警都没有，因为压根没进头索引）。表现就是 GUI 里会话凭空消失。
 *
 * 修复方式（最小改动）：**只换首帧**。取迁移前的原生备份，把它的第一个 zstd 帧替换为
 * "改写 cwd 后的头行"重新成的单行帧，其后所有原生帧**逐字节原样拼回**。事件流零改动。
 * 压缩参数复刻 DSH：checksumFlag=1、contentSizeFlag=0（原生帧头 0x04）。
 *
 * 用法：node tools/fix_session_log_frames.mjs [--apply]
 *   默认 dry-run（只报告，不写盘）。加 --apply 才真改；每个文件原子替换 + 逐项自证。
 */
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const APPLY = process.argv.includes('--apply');
const NEW_CWD = process.env.MIG_NEW_CWD || '/home/huangaf/projects/Rocket3D';
const SESS_ROOT = path.join(os.homedir(), '.dsh', 'sessions');
const NEW_KEY = '--home-huangaf-projects-Rocket3D--';
const BACKUP_ROOTS = fs.readdirSync(path.join(os.homedir(), '.dsh', 'backup'))
  .filter(d => d.startsWith('root-migrate'))
  .map(d => path.join(os.homedir(), '.dsh', 'backup', d))
  .sort();

const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
const frameStarts = (b) => { const r = []; for (let i = 0; i + 4 <= b.length; i++) if (b[i] === MAGIC[0] && b[i + 1] === MAGIC[1] && b[i + 2] === MAGIC[2] && i + 3 < b.length && b[i + 3] === MAGIC[3]) r.push(i); return r; };
// DSH 的成帧参数：CHECKSUM_OPTIONS = { params: { [ZSTD_c_checksumFlag]: 1 } }
const OPT = { params: { [zlib.constants.ZSTD_c_checksumFlag]: 1, [zlib.constants.ZSTD_c_contentSizeFlag]: 0 } };
// DSH 的判据：首帧解出来必须"恰好一行"（末尾单个 \n，中间无 \n）
const assertZstdHeaderFrame = (buf) => buf.length > 0 && buf.indexOf(0x0A) === buf.length - 1;

function findNativeBackup(id) {
  for (const root of BACKUP_ROOTS) {
    const p = path.join(root, id, 'session.v4.jsonl.zstd');
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

const projectDir = path.join(SESS_ROOT, NEW_KEY);
let fixed = 0, alreadyOk = 0, problems = [];

for (const id of fs.readdirSync(projectDir).sort()) {
  const livePath = path.join(projectDir, id, 'session.v4.jsonl.zstd');
  if (!fs.existsSync(livePath)) continue;
  const live = fs.readFileSync(livePath);
  const liveFrames = frameStarts(live).length;

  // 多帧 = 结构本来就对（原生/追加式），不动。
  if (liveFrames > 1) { alreadyOk++; continue; }

  const backupPath = findNativeBackup(id);
  if (!backupPath) { problems.push(`${id} 单帧且无原生备份 → 需人工`); continue; }
  const nat = fs.readFileSync(backupPath);
  const ni = frameStarts(nat);
  if (ni.length < 2) { problems.push(`${id} 备份也不是多帧(${ni.length})，放弃`); continue; }

  // 原生头行 → 只改 cwd
  const natHead = zlib.zstdDecompressSync(nat.subarray(ni[0], ni[1])).toString('utf8');
  if (!assertZstdHeaderFrame(Buffer.from(natHead, 'utf8'))) { problems.push(`${id} 备份首帧不是单行，放弃`); continue; }
  const h = JSON.parse(natHead.trimEnd());
  if (h.id !== id) { problems.push(`${id} 备份头行 id 与目录名不符，放弃`); continue; }
  const oldCwd = h.cwd;
  h.cwd = NEW_CWD;
  const newHeadLine = JSON.stringify(h) + '\n';   // JS stringify 天然紧凑，键序不变
  // 强等价：除 cwd 外应与原生头行逐字节相同
  if (newHeadLine !== natHead.replace(oldCwd, NEW_CWD)) { problems.push(`${id} 头行除 cwd 外出现额外差异，放弃`); continue; }

  const frame = zlib.zstdCompressSync(Buffer.from(newHeadLine, 'utf8'), OPT);
  // 首帧自证（复刻 DSH 判据）：单独解码必须恰好一行
  const firstBack = zlib.zstdDecompressSync(frame);
  if (!assertZstdHeaderFrame(firstBack)) { problems.push(`${id} 新首帧不是单行，放弃`); continue; }
  const fixedBuf = Buffer.concat([frame, nat.subarray(ni[1])]);

  // 整体自证：帧数、行数、尾部逐字节、头行内容
  const verify = zlib.zstdDecompressSync(fixedBuf);
  const natLines = zlib.zstdDecompressSync(nat).toString('utf8').split('\n');
  const fixLines = verify.toString('utf8').split('\n');
  if (fixLines.length !== natLines.length) { problems.push(`${id} 行数不一致 ${natLines.length}→${fixLines.length}`); continue; }
  if (!fixedBuf.subarray(frame.length).equals(nat.subarray(ni[1]))) { problems.push(`${id} 事件流尾部与原生不一致，放弃`); continue; }
  const vh = JSON.parse(fixLines[0]);
  if (vh.cwd !== NEW_CWD || vh.id !== id) { problems.push(`${id} 头行校验失败 cwd=${vh.cwd}`,); continue; }
  if (frameStarts(fixedBuf).length !== ni.length) { problems.push(`${id} 帧数变了 ${ni.length}→${frameStarts(fixedBuf).length}`); continue; }

  console.log(`${APPLY ? 'fixed' : '[dry]'} ${id.slice(0, 42)} frames=${ni.length} lines=${fixLines.length} cwd ${oldCwd}→${NEW_CWD}`);
  if (APPLY) {
    const tmp = livePath + '.fixing';
    fs.writeFileSync(tmp, fixedBuf);
    fs.chmodSync(livePath, fs.statSync(livePath).mode & 0o777);
    fs.renameSync(tmp, livePath);          // 原子替换，不留半截文件
  }
  fixed++;
}

console.log(`\n${APPLY ? '已修复' : '待修复(dry-run)'}=${fixed} 结构本来就正常=${alreadyOk} 问题=${problems.length}`);
for (const p of problems) console.log('  !! ' + p);
if (!APPLY && fixed > 0) console.log('确认无误后执行：node tools/fix_session_log_frames.mjs --apply');
process.exit(problems.length > 0 ? 1 : 0);
