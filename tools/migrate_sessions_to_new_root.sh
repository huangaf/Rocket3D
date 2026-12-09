#!/usr/bin/env bash
# 把 CZ-10B 旧工作区（LongMarch10BRocket3D）的会话历史迁到新根 Rocket3D。
#
# 为什么必须手工做：DSH（本机 0.2.x）没有会话迁移 API——session.create 只接受
# workspaceId|cwd，且对已存在 sessionId 的 cwd 不一致抛 ApiSessionCwdConflict；
# workspaceController 只有 create/rename/delete/insertBefore/archive/pin，没有 moveSession。
# 所以必须同批改三件套：
#   ① 移目录    ~/.dsh/sessions/--<旧cwd键>--/session-<uuid> → --<新cwd键>--/
#   ② 改头行    session.v4.jsonl.zstd **首行**的 "cwd"（id/createdAt 不可动）
#   ③ 改注册表  ~/.dsh/storages/workspace.json：sessionId 从旧记录移入新记录
#
# 为什么必须先停 dsh-web：注册表只在 Service.init 读盘（replaceHeaderIndex + bootstrap），
# 运行期一律以内存态整体覆盖写。不停服务改完，页面仍按旧归属渲染，且任何一次
# create/pin/archive 都会把手改的 workspace.json 冲回旧内容 —— 等于没改。
#
# 不变式（validateStoredState 硬校验，破坏它会让服务**启动失败**）：
#   · global.workspaceIds 与 tables.workspaces 键集一一对应、无重复
#   · 同一 path 不能被两条记录声明；同一 sessionId 只能归属一条记录
#
# 只搬注册表里挂在旧 path 下的**主会话**。bare-uuid 目录是 subagent 子会话（父级按
# parentSession 全根扫描可达），mnemon-* 是插件内部会话——都留在旧键，属预期。
# ~/.dsh/storages/session_projcache 里残留旧 cwd 是**正常**的：身份不匹配会自动失效并
# 全量重放（首次打开稍慢），随后自愈重建，不要手删。
#
# 用法（**必须在真实终端执行**：停服务会带走当前 GUI 会话，所以模型无法代跑）：
#   systemctl --user stop dsh-web
#   bash ~/projects/Rocket3D/tools/migrate_sessions_to_new_root.sh
#   systemctl --user start dsh-web
#   journalctl --user -u dsh-web -n 300 | grep -i "filtered session" || echo "OK: 无 filtered 告警"
#   → 浏览器整页刷新，历史会话应出现在 Rocket3D 分组下且可完整打开
# 幂等 + 可续跑：单个会话日志在新键下即视为已搬；中途打断后重跑会接着做剩下的。
# 演练：MIG_HOME=/tmp/fake bash 本脚本（在 ~/.dsh 的副本上走完整流程）。
set -euo pipefail

OLD_PATH="${MIG_OLD_PATH:-/home/huangaf/projects/LongMarch10BRocket3D}"
NEW_PATH="${MIG_NEW_PATH:-/home/huangaf/projects/Rocket3D}"
HOME_DIR="${MIG_HOME:-$HOME}"

# cwd 键规则（实测自 ~/.dsh/sessions 下既有目录名）：去掉开头的 '/'，其余 '/'→'-'，两端各加 '--'
#   /home/huangaf/projects/Rocket3D → --home-huangaf-projects-Rocket3D--
# 别写成 '--%s--' "${1//\//-}"：开头斜杠也会变成一个 '-'，得到三个连字符而找不到目录。
key_of() { local p="${1#/}"; printf -- '--%s--' "${p//\//-}"; }
OLD_KEY=$(key_of "$OLD_PATH"); NEW_KEY=$(key_of "$NEW_PATH")
SESS_ROOT="$HOME_DIR/.dsh/sessions"
WS_JSON="$HOME_DIR/.dsh/storages/workspace.json"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
BACKUP="$HOME_DIR/.dsh/backup/root-migrate-$STAMP"

# ── 闸门 1：服务在跑时给出选择（真 HOME 才检查，演练用的假 HOME 跳过）─────────
# 不必停服务的理由（读 dsh-workspace/src/index.ts 得来）：工作区成员是 WorkspaceEntity
# 按「头行 cwd 的 canonical path」实时过滤出来的，不在启动时固化；旧会话的头索引若在
# 内存里缺失，readSessionHeader() 会回落到 listStoredHeaders() 从磁盘重建 → 改完即生效
# （Landmark3D 那次迁移实测不重启、整页刷新后分组即正确）。
# 但**残留风险**：注册表任何一次变更（create/delete/pin/archive/insertSessionBefore）
# 都会用服务端内存态整体覆盖 workspace.json，把手改的归属冲回去。所以跑完必须复核磁盘
# + 看日志；若 GUI 分组仍是旧的，再择机 systemctl --user restart dsh-web（会中断当前会话）。
if [ "$HOME_DIR" = "$HOME" ] && command -v systemctl >/dev/null 2>&1 \
   && [ "$(systemctl --user is-active dsh-web 2>/dev/null || true)" = "active" ]; then
  echo "注意 : dsh-web 正在运行。按上述分析可不重启直接改，但若期间发生注册表变更会被覆盖。" >&2
  echo "       更稳妥：systemctl --user stop dsh-web → 重跑本脚本 → start（会中断当前 GUI 会话）" >&2
fi

# ── 闸门 2：注册表必须没有未完成的变更标记（那是服务自己该恢复的状态）─────────
python3 - "$WS_JSON" <<'PY' || exit 1
import json,sys
g=json.load(open(sys.argv[1]))['global']
pm=g.get('pendingMutation')
if pm: print(f"!! 注册表存在 pendingMutation={pm}：请先启动 dsh-web 让它自行恢复，再停服务重跑", file=sys.stderr); raise SystemExit(1)
PY

IDS=$(python3 - "$WS_JSON" "$OLD_PATH" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
for r in d['tables']['workspaces'].values():
    if r.get('path')==sys.argv[2]:
        print('\n'.join(r.get('sessionIds',[])))
PY
)
if [ -z "$IDS" ]; then
  echo "== 注册表里已无挂在 $OLD_PATH 的会话：看起来已迁移过，无事可做 =="
  exit 0
fi
echo "== 待迁主会话 =="; echo "$IDS" | sed 's/^/   /'

# ── 闸门 3：预检每个会话日志的可定位位置，任一找不到就整体不动 ────────────────
NEED=""
for id in $IDS; do
  if [ -f "$SESS_ROOT/$NEW_KEY/$id/session.v4.jsonl.zstd" ]; then
    echo "   已在新键下，跳过搬移: $id"
  elif [ -f "$SESS_ROOT/$OLD_KEY/$id/session.v4.jsonl.zstd" ]; then
    NEED="$NEED $id"
  else
    echo "!! 预检失败：$id 的日志在旧键/新键下都找不到，不动任何东西（先人工核对 $SESS_ROOT）" >&2
    exit 1
  fi
done
NEED="${NEED# }"; [ -n "$NEED" ] || { echo "== 目录都已在新键下，只需确认注册表 =="; }

mkdir -p "$BACKUP" "$SESS_ROOT/$NEW_KEY"
cp -a "$WS_JSON" "$BACKUP/workspace.json"
echo "== 备份 → $BACKUP（含 workspace.json 与每个会话的原始 .zstd）=="

for id in $NEED; do
  src="$SESS_ROOT/$OLD_KEY/$id"; dst="$SESS_ROOT/$NEW_KEY/$id"
  oldlog="$src/session.v4.jsonl.zstd"; log="$dst/session.v4.jsonl.zstd"
  cp -a "$src" "$BACKUP/$id"
  zstd -dcq "$oldlog" -o "$BACKUP/head-$id.jsonl"
  before=$(wc -l < "$BACKUP/head-$id.jsonl")

  mv "$src" "$dst"
  NEW_HEAD=$(head -1 "$BACKUP/head-$id.jsonl" | python3 -c '
import sys,json
h=json.loads(sys.stdin.buffer.read().decode("utf-8"))
assert h.get("cwd")==sys.argv[1], "头行 cwd 不是旧路径: %r" % h.get("cwd")
assert h.get("id")==sys.argv[4], "头行 id 与目录名不符"
h["cwd"]=sys.argv[2]
sys.stdout.write(json.dumps(h,ensure_ascii=False,separators=(",",":")))' "$OLD_PATH" "$NEW_PATH" cwd "$id")
  { printf '%s\n' "$NEW_HEAD"; tail -n +2 "$BACKUP/head-$id.jsonl"; } > "$BACKUP/body-$id.jsonl"
  zstd -q -f -3 "$BACKUP/body-$id.jsonl" -o "$log"      # -3 = DSH 默认级别（实测与原文件同体积）

  # 自校验。注意：**不要** `zstd -dc f | head -1`——head 提前关管道会让 zstd 以
  # error 70(broken pipe) 退出，在 set -o pipefail 下直接打断脚本。先解压到文件再取首行。
  zstd -t "$log" >/dev/null
  zstd -dcq "$log" -o "$BACKUP/verify-$id.jsonl"
  after=$(wc -l < "$BACKUP/verify-$id.jsonl")
  set -- $(head -1 "$BACKUP/verify-$id.jsonl" | python3 -c 'import sys,json;h=json.load(sys.stdin);print(h["id"],h["cwd"],h["createdAt"])')
  [ "$after" = "$before" ] || { echo "!! 行数变了 $before→$after : $id（原件在 $BACKUP/$id，可整目录还原）"; exit 1; }
  [ "$1" = "$id" ] || { echo "!! 头行 id 不符: $1 ≠ $id"; exit 1; }
  [ "$2" = "$NEW_PATH" ] || { echo "!! 头行 cwd 未改成新根: $2"; exit 1; }
  chmod 700 "$dst"
  rm -f "$BACKUP/head-$id.jsonl" "$BACKUP/body-$id.jsonl" "$BACKUP/verify-$id.jsonl"
  echo "moved: $id (lines=$after size=$(stat -c%s "$log") cwd→$NEW_PATH)"
done

# ── 注册表：整体读入 → 搬归属 → 自检不变式 → 同目录临时文件 + rename 原子发布 ──
python3 - "$WS_JSON" "$OLD_PATH" "$NEW_PATH" <<'PY'
import json,os,sys,tempfile,datetime
p,old,new=sys.argv[1:4]
d=json.load(open(p))
tbl=d['tables']['workspaces']; g=d['global']
def find(path):
    for k,v in tbl.items():
        if v.get('path')==path: return k,v
    raise SystemExit(f'注册表里没有 path={path} 的记录')
oid,orec=find(old); nid,nrec=find(new)
existing=list(nrec.get('sessionIds',[]))
moved=[s for s in orec.get('sessionIds',[]) if s not in existing]
nrec['sessionIds']=existing+moved                    # 并入既有成员之后，保持排列口径
orec['sessionIds']=[s for s in orec.get('sessionIds',[]) if s not in moved]
now=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
nrec['updatedAt']=now; orec['updatedAt']=now

order=g.get('workspaceIds',[])
assert len(order)==len(set(order)), 'registry order 有重复 id'
missing=[i for i in order if i not in tbl]; assert not missing, f'order 引用了不存在的 workspace: {missing}'
extra=[k for k in tbl if k not in order]; assert not extra, f'table 里有 order 之外的 workspace: {extra}'
paths={}; acc={}
for k,v in tbl.items():
    assert v['path'] not in paths, f"path 被两条记录声明: {v['path']}"
    paths[v['path']]=k
    for s in v.get('sessionIds',[]):
        assert s not in acc, f"会话被两条记录归属: {s}（{acc.get(s)} / {k}）"
        acc[s]=k
assert set(moved) <= set(nrec['sessionIds']) and orec['sessionIds']==[], '归属搬移不完整'

dd,tf=tempfile.mkstemp(dir=os.path.dirname(p),suffix='.workspace.tmp')
with os.fdopen(dd,'w',encoding='utf-8') as f: json.dump(d,f,ensure_ascii=False)
os.chmod(tf,0o600); os.replace(tf,p)
print(f"registry: {new} sessionIds={nrec['sessionIds']}")
print(f"registry: {old} 已清空（记录保留；确认无误后可在 GUI 删除该分组）")
PY

echo "== 复核 =="
ls -1 "$SESS_ROOT/$NEW_KEY" | sed 's/^/   new: /'
left=$( { ls -1 "$SESS_ROOT/$OLD_KEY" 2>/dev/null || true; } | grep -c '^session-' || true)
echo "   旧键下剩余主会话目录数=${left:-0}（应为 0；bare-uuid / mnemon-* 留旧键属预期）"
echo "NEXT: systemctl --user start dsh-web && journalctl --user -u dsh-web -n 300 | grep -i 'filtered session' || echo 'OK: 无 filtered 告警'"
