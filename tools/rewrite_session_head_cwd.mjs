#!/usr/bin/env node
/*
 * 改写会话日志头行的 cwd，**只替换第一个 zstd 帧**，其余原生字节逐字节原样保留。
 *
 * 为什么不能整文件重压（本仓库踩过的坑，见 docs/decisions.md D-42/D-44）：
 *   DSH 的 session.v4.jsonl.zstd 是**追加式多帧**流（每 flush 一帧；实测当前会话
 *   891 行 / 437 帧）。加载器 readFirstZstdLine() 只解第一帧，并交给
 *   assertZstdHeaderFrame()：`plaintext.indexOf(0x0A) === plaintext.length - 1`
 *   ——首帧必须**恰好一行**。把全文压成单帧后，首帧解码=整个文件 → 断言抛
 *   "first frame is not exactly one header line" → listArtifacts 静默跳过（连
 *   filtered session 告警都没有，因为压根没进头索引）。表现：GUI 里会话凭空消失。
 *
 * 用法：node rewrite_session_head_cwd.mjs <in.zst> <out.zst> <newCwd>
 * 成帧参数复刻 DSH：checksumFlag=1、contentSizeFlag=0（原生帧头 0x04）。
 */
import zlib from 'node:zlib';
import fs from 'node:fs';

const [,, inPath, outPath, newCwd] = process.argv;
if (!inPath || !outPath || !newCwd) { console.error('用法: rewrite_session_head_cwd.mjs <in.zst> <out.zst> <newCwd>'); process.exit(2); }

const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
const frameStarts = (b) => { const r = []; for (let i = 0; i + 4 <= b.length; i++) if (b[i] === MAGIC[0] && b[i + 1] === MAGIC[1] && b[i + 2] === MAGIC[2] && b[i + 3] === MAGIC[3]) r.push(i); return r; };
const OPT = { params: { [zlib.constants.ZSTD_c_checksumFlag]: 1, [zlib.constants.ZSTD_c_contentSizeFlag]: 0 } };
const assertZstdHeaderFrame = (buf) => buf.length > 0 && buf.indexOf(0x0A) === buf.length - 1;

const src = fs.readFileSync(inPath);
const si = frameStarts(src);
if (si.length < 2) throw new Error(`输入不是多帧流(${si.length} 帧)，拒绝改写：${inPath}`);

const headBuf = zlib.zstdDecompressSync(src.subarray(si[0], si[1]));
if (!assertZstdHeaderFrame(headBuf)) throw new Error('输入首帧不是恰好一行，拒绝改写');
const head = JSON.parse(headBuf.toString('utf8').trimEnd());
const oldCwd = head.cwd;
head.cwd = newCwd;
const newLine = JSON.stringify(head) + '\n';
if (newLine !== headBuf.toString('utf8').replace(oldCwd, newCwd)) throw new Error('头行除 cwd 外出现额外差异，拒绝改写');

const frame = zlib.zstdCompressSync(Buffer.from(newLine, 'utf8'), OPT);
const out = Buffer.concat([frame, src.subarray(si[1])]);

// 自证：新首帧单行、整体可解（含 checksum）、行数与帧数不变、事件流尾部逐字节一致
const firstBack = zlib.zstdDecompressSync(frame);
if (!assertZstdHeaderFrame(firstBack)) throw new Error('新首帧不是恰好一行');
const all = zlib.zstdDecompressSync(out);
const srcLines = zlib.zstdDecompressSync(src).toString('utf8').split('\n');
const outLines = all.toString('utf8').split('\n');
if (srcLines.length !== outLines.length) throw new Error(`行数不一致 ${srcLines.length}→${outLines.length}`);
if (!out.subarray(frame.length).equals(src.subarray(si[1]))) throw new Error('事件流尾部与输入不一致');
const oh = JSON.parse(outLines[0]);
if (oh.cwd !== newCwd || oh.id !== head.id) throw new Error(`头行校验失败 cwd=${oh.cwd} id=${oh.id}`);
if (frameStarts(out).length !== si.length) throw new Error(`帧数变了 ${si.length}→${frameStarts(out).length}`);

fs.writeFileSync(outPath, out);
console.log(JSON.stringify({ id: head.id.slice(0, 42), frames: si.length, cwd: `${oldCwd} → ${newCwd}`, bytesIn: src.length, bytesOut: out.length }));
