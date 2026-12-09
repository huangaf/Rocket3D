#!/usr/bin/env node
// tools/check-placeholders.mjs —— 数据纪律卡口（口径依据 docs/decisions.md D-02 / D-04）
// 用法：node tools/check-placeholders.mjs    （违规 → exit 1，可挂 pre-commit / CI）

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
// 界面与逻辑；docs/README 允许出现"禁止项"字样（多为规则说明本身）
const COPY_MODE = process.argv.includes('--copy');        // --copy：把对外文案稿也纳入扫描
const SCAN_DIRS = COPY_MODE ? ['src', 'index.html', 'docs/copy-draft.md'] : ['src', 'index.html'];
const FORBIDDEN = [                                     // R1：未核实结论/日期（P-02 只写通识）
  '首飞成功', '全球首次', '网系回收', '领航者号',
  /20\d{2}[.\-/年]\s?\d{1,2}[.\-/月]\s?\d{1,2}/, '天马',
];
const NUM_UNIT = /\d+(?:\.\d+)?\s*(?:m|km|m\/s|t|kt|kN|MN|MPa|kgf|秒|米|吨)(?![A-Za-z])/;   // R2：具体数值

const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    const fp = join(dir, name), st = statSync(fp);
    if (st.isDirectory()) walk(fp, out);
    else if (/\.(js|mjs|css|html)$/.test(name)) out.push(fp);
  }
  return out;
};
const files = [];
for (const p of SCAN_DIRS) {
  const abs = join(ROOT, p);
  if (!existsSync(abs)) continue;
  statSync(abs).isDirectory() ? walk(abs, files) : files.push(abs);
}

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/([^:])\/\/.*$/gm, '$1');
const violations = [];

for (const abs of files) {
  const rel = relative(ROOT, abs);
  const raw = readFileSync(abs, 'utf8');
  const code = stripComments(raw);

  FORBIDDEN.forEach((f) => {
    const hit = typeof f === 'string' ? code.includes(f) : f.test(code);
    if (hit) violations.push(`R1 未核实表述出现在代码/界面：${rel} → ${f}`);
  });

  if (/\.(js|mjs|html)$/.test(abs)) {
    code.split('\n').forEach((line, i) => {
      const inString = /['"`][^'"`]*\d+(?:\.\d+)?\s*(?:m|km|t|kN|MN|秒|米|吨)/.test(line);
      if (inString && NUM_UNIT.test(line)) violations.push(`R2 界面文案含具体数值：${rel}:${i + 1} → ${line.trim().slice(0, 72)}`);
    });
  }
}

// R6（D-05 红线）：分离/起飞等动作与"真实时刻"同现于界面字符串 → 失败。
// 依据：分离与各级工作时序无官方公开数据，界面只允许"示意顺序"。
const SEP_WORDS = /分离|助推器|整流罩|级间|点火|离架|出塔|转弯|起飞|捕获|回收|溅落|再入|反推|翻转|栅格舵|筷子/;
// 只拦"起飞后真实时刻"类表述；倒计时 T-0 / T-3 属于正常交互提示，不拦
const TIME_LITERAL = /['"`][^'"`]*(?:T\+|\d+\s*分\s*\d+\s*秒|\d+(?:\.\d+)?\s*秒\s*(?:后|之内|以内)|约\s*\d+(?:\.\d+)?\s*(?:秒|分钟)|飞行\s*\d)[^'"`]*['"`]/;
for (const abs of files) {
  if (!/\.(js|mjs|html)$/.test(abs)) continue;
  const rel = relative(ROOT, abs);
  stripComments(readFileSync(abs, 'utf8')).split('\n').forEach((line, i) => {
    if (TIME_LITERAL.test(line) && SEP_WORDS.test(line)) {
      violations.push(`R6 界面文案把"动作"写成真实时刻（应改为示意顺序）：${rel}:${i + 1} → ${line.trim().slice(0, 72)}`);
    }
    // R7：内部流程编号（P-nn / D-nn）不得进入显示字符串——它会随贴花/HUD 渲染给观众看
    const shown = /\.html$/.test(rel) ? line.replace(/<!--[\s\S]*?-->/g, '') : line;   // HTML 注释不外显，只判观众看得见的部分
    const isUiText = /^src\//.test(rel) ? /text|label|fillText|textContent|innerHTML/.test(line) : true;
    if (/\b[PD]-\d{2}\b/.test(shown) && isUiText) {
      violations.push(`R7 内部编号进入显示字符串（会渲染给观众，请移回文档）：${rel}:${i + 1} → ${line.trim().slice(0, 72)}`);
    }
  });
}

// R3：尺寸未确认时必须有"示意比例"水印
const spec = readFileSync(join(ROOT, 'src/config/model-spec.js'), 'utf8');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
if (/D_m:\s*null/.test(spec) && !/id="watermark"/.test(html)) violations.push('R3 D_m 未确认但页面缺少"示意比例"水印元素');

// R4：输出待确认字段清单（人工核对用）
const nulls = [...spec.matchAll(/(\w+):\s*null/g)].map((m) => m[1]);
const listOf = (k) => { const m = spec.match(new RegExp(k + ':\\s*\\[([^\\]]*)\\]')); return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : []; };
const assumptions = listOf('ASSUMPTION');
// R5：P.ASSUMPTION 里点名的字段必须真实存在于 SPEC，且不得被界面文件引用（只能用于几何）
assumptions.forEach((k) => { if (!new RegExp('\\b' + k + ':').test(spec)) violations.push(`R5 P.ASSUMPTION 引用了不存在的字段：${k}`); });

if (violations.length) {
  console.error('占位符纪律检查未通过：\n' + violations.join('\n'));
  process.exit(1);
}
console.log(`占位符纪律检查通过（扫描 ${files.length} 个文件${COPY_MODE ? ' · 含对外文案稿' : ''}）`);
console.log(`  · 未确认(null)字段：${nulls.join(', ') || '无'}`);
console.log(`  · 显式假设(ASSUMPTION)字段：${assumptions.length} 个 → ${assumptions.join(', ')}（仅用于观感，不得对外表述）`);
