#!/usr/bin/env bash
# 把旧工作区 cwd 键（LongMarch10BRocket3D）下的**全部会话目录**迁入当前工作区键（Rocket3D），
# 并把注册表归属一并改好。是上一版 migrate_sessions_to_new_root.sh（只搬 3 个主会话）的全量超集。
#
# 为什么必须手工 + 必须停服：DSH 无会话迁移 API；且注册表在运行期会**用内存态整体覆盖
# workspace.json**（实测：上轮改完 LongMarch=0/Rocket3D=4，服务在 18:10 一次变更后冲回
# LongMarch=3/Rocket3D=1）。所以"改完不重启"迟早被覆盖 —— 唯一能锁定的做法是：
#   systemctl --user stop dsh-web && bash tools/migrate_all_sessions.sh && systemctl --user start dsh-web
# 会话正文都在磁盘 .zstd 里，重启不丢历史；stop 会关闭当前 GUI 会话，故必须在真实终端执行。
#
# 目录键规则：cwd 去掉开头 '/' 后 '/'→'-'、两端加 '--'。
#   /home/huangaf/projects/LongMarch10BRocket3D → --home-huangaf-projects-LongMarch10BRocket3D--
#
# 迁移对象 = 旧键目录下**每一个**含 session.v4.jsonl.zstd 的子目录（主会话/子代理 bare-uuid/
# mnemon-* 插件内部会话一视同仁）。逐个：整目录备份 → mv 到新键 → **只替换首个 zstd 帧**改写
# cwd（其余原生字节逐字节保留）→ 多帧结构 + 行数自证。注册表只登记顶层会话，故把旧记录里
# sessionId 移入新记录（委托 set_workspace_registry.mjs，含不变式自检）。
#
# ⚠ 不要"解压-改-整文件重压"（本仓库踩过，见 docs/decisions.md D-44）：DSH 的日志是追加式
#   多帧流，加载器要求**首帧恰好一行**；压成单帧会让会话在枚举阶段被静默丢弃，GUI 里
#   "会话凭空消失"且日志无任何告警。故一律走 rewrite_session_head_cwd.mjs。
#   另：运行中的服务会按内存头索引 prune 注册表成员，收尾务必"停服 → 跑本脚本 → 起服"。
#
# 幂等 + 可续跑：某目录已在新键下即跳过；中途打断重跑接着做剩下的。
# 演练：MIG_HOME=/tmp/fake bash tools/migrate_all_sessions.sh（在 ~/.dsh 副本上走完整流程）。
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
OLD_PATH="${MIG_OLD_PATH:-/home/huangaf/projects/LongMarch10BRocket3D}"
NEW_PATH="${MIG_NEW_PATH:-/home/huangaf/projects/Rocket3D}"
HOME_DIR="${MIG_HOME:-$HOME}"
key_of() { local p="${1#/}"; printf -- '--%s--' "${p//\//-}"; }
OLD_KEY=$(key_of "$OLD_PATH"); NEW_KEY=$(key_of "$NEW_PATH")
SESS_ROOT="$HOME_DIR/.dsh/sessions"
WS_JSON="$HOME_DIR/.dsh/storages/workspace.json"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
BACKUP="$HOME_DIR/.dsh/backup/root-migrate-all-$STAMP"

# 闸门：pendingMutation 未清 = 服务有半截变更该它自己恢复，别抢改（假 HOME 也检查）。
if [ -f "$WS_JSON" ]; then
python3 - "$WS_JSON" <<'PY' || exit 1
import json,sys
g=json.load(open(sys.argv[1]))['global']
pm=g.get('pendingMutation')
if pm: print(f"!! 注册表存在 pendingMutation={pm}：先 start dsh-web 让它自恢复，再 stop 重跑", file=sys.stderr); raise SystemExit(1)
PY
fi

# 服务在跑：目录/头行改动是安全的（关闭会话的 .zstd 不会被内存态重写），但注册表会被覆盖，
# 故提示；真 HOME 才判 systemctl。
if [ "$HOME_DIR" = "$HOME" ] && command -v systemctl >/dev/null 2>&1 \
   && [ "$(systemctl --user is-active dsh-web 2>/dev/null || true)" = "active" ]; then
  echo "注意: dsh-web 在跑。本脚本会把目录/头行改好（安全），但注册表归属可能被内存态冲回；" >&2
  echo "      要一次锁定请在终端执行: systemctl --user stop dsh-web && bash $0 && systemctl --user start dsh-web" >&2
fi

[ -d "$SESS_ROOT/$OLD_KEY" ] || { echo "== 旧键目录不存在，已全部迁过 =="; exit 0; }

mkdir -p "$BACKUP" "$SESS_ROOT/$NEW_KEY"
cp -a "$WS_JSON" "$BACKUP/workspace.json" 2>/dev/null || true
echo "== 备份 → $BACKUP =="

moved=0; skipped=0; problems=0
for src in "$SESS_ROOT/$OLD_KEY"/*/; do
  [ -d "$src" ] || continue
  id=$(basename "${src%/}")
  oldlog="$src/session.v4.jsonl.zstd"; dst="$SESS_ROOT/$NEW_KEY/$id"; log="$dst/session.v4.jsonl.zstd"
  if [ -f "$log" ]; then skipped=$((skipped+1)); continue; fi         # 已在新键
  [ -f "$oldlog" ] || { echo "!! $id 无 session.v4.jsonl.zstd，跳过（目录名核对）" >&2; continue; }

  cp -a "$src" "$BACKUP/$id"
  native="$BACKUP/$id/session.v4.jsonl.zstd"          # 迁移前的原生多帧文件，作为唯一改写输入
  before=$(zstd -dcq "$native" | wc -l)
  # 先只换首帧生成并自证（首帧单行/行数/尾部逐字节/头行 id+cwd/帧数），**成功后才搬目录**，
  # 避免留下"已搬到新键但日志是坏的"半迁移状态。非多帧输入会被拒绝 → 记问题、留在旧键。
  staged="$BACKUP/$id/fixed-session.v4.jsonl.zstd"
  if ! node "$HERE/rewrite_session_head_cwd.mjs" "$native" "$staged" "$NEW_PATH" >/dev/null; then
    echo "!! $id 无法安全改写（多半是单帧/损坏），已留在旧键，原件在 $BACKUP/$id" >&2
    problems=$((problems+1)); continue
  fi
  mv "$src" "$dst"; mv "$staged" "$log"
  # 产物已由 rewrite_session_head_cwd.mjs 做过 zstdDecompressSync（含 checksum）+ 行数/尾部/
  # 帧数自证；这里只做一次落地后复核（整体解到临时文件，避免 pipefail 下 zstd|head 断管噪声）。
  verify="$BACKUP/$id/verify.jsonl"; zstd -dcq "$log" -o "$verify"
  after=$(wc -l < "$verify")
  set -- $(head -1 "$verify" | python3 -c 'import sys,json;h=json.load(sys.stdin);print(h["id"],h["cwd"])')
  rm -f "$verify"
  [ "$after" = "$before" ] && [ "$1" = "$id" ] && [ "$2" = "$NEW_PATH" ] \
    || { echo "!! 自证失败 $id (lines $before→$after, cwd=$2)；原件在 $BACKUP/$id"; exit 1; }
  chmod 700 "$dst"
  moved=$((moved+1))
done
echo "目录搬移: moved=$moved already=$skipped 跳过(问题)=$problems"

# 注册表：委托 set_workspace_registry.mjs（从磁盘扫顶层会话登记，含唯一性/顺序不变式自检与
# 原子替换）。不依赖旧 path 记录是否还在——服务可能已把它 prune 掉。
MIG_NEW_CWD="$NEW_PATH" MIG_HOME="$HOME_DIR" node "$HERE/set_workspace_registry.mjs" --apply

echo "== 复核 =="
left=$( { ls -1 "$SESS_ROOT/$OLD_KEY" 2>/dev/null || true; } | wc -l )
echo "   旧键剩余目录数=${left}（应为 0）"
ls -1 "$SESS_ROOT/$NEW_KEY" | sed 's/^/   new: /'
echo "NEXT（锁定，避免被内存态冲回）: systemctl --user stop dsh-web && bash $0 && systemctl --user start dsh-web"
