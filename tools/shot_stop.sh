#!/usr/bin/env bash
# 停止取证服务 :8920（tools/shot_start.sh 的对称件）。
#
# 为什么不能 pkill -f shot_server.py：
#   T1 —— 模式串会命中执行它的 shell，把自己杀了、命令半途而废；
#   实况 —— 本机另一项目 Landmark3D 正跑着同名 `tools/shot_server.py`（:8900），
#           按名字杀会把它一起带走。
# 为什么不能按端口找 PID（lsof -ti / fuser / ss -p /proc/net/tcp）：
#   本机非 root + 沙箱下这些**全部拿不到 PID**（实测输出为空），不可依赖。
# 识别方式 = pidfile → argv 结构自证；任何拿不准的情况都**拒绝杀**，只打印候选。
set -u
cd "$(dirname "$0")/.."
PORT=8920
PIDFILE="tools/.shot_server.pid"
ROOT=$(pwd -P)

alive() { kill -0 "$1" 2>/dev/null; }

# argv 结构自证：argv[0] 是 python*，且某个参数以 shot_server.py 结尾。
# ——不用整串 grep：那样连"命令行里提到过 shot_server.py 的 shell"都会命中（就是 T1）。
pid_is_service() {
  local p="$1" i=0 a0="" ok=""
  [ -r "/proc/$p/cmdline" ] || return 1
  while IFS= read -r -d '' a; do
    if [ "$i" -eq 0 ]; then
      case "${a##*/}" in python|python3|python3.[0-9]*) a0=1;; esac
    else
      case "$a" in *shot_server.py) ok=1;; esac
    fi
    i=$((i + 1))
  done < "/proc/$p/cmdline"
  [ -n "$a0" ] && [ -n "$ok" ]
}

# cwd 确证：能读到且等于本仓库 → 确认是本项目进程。
# 本机实测：本会话起的进程 cwd 可读；**其它会话/其它项目的进程 cwd 读不到**（沙箱按会话隔离），
# 所以"读不到"不能当成"是我们"——扫描路径据此拒绝，正是它挡住了 Landmark3D 的同名服务。
cwd_confirmed() { local c; c=$(readlink "/proc/$1/cwd" 2>/dev/null) || return 1; [ -n "$c" ] && [ "$(cd "$c" 2>/dev/null && pwd -P)" = "$ROOT" ]; }

# 端口内容签名：不依赖 PID 也能确认"这个端口上跑的是本项目的页面"
# （别的项目的同名服务在别的端口，且标题不同）。用作 cwd 读不到时的补充证据。
serves_our_page() { curl -s --max-time 2 "http://127.0.0.1:${PORT}/index.html" | grep -q "长征十号乙"; }

kill_pid() {
  local pid="$1" i
  kill -TERM "$pid" 2>/dev/null
  for i in $(seq 1 10); do alive "$pid" || { echo "stopped : pid $pid"; return 0; }; sleep 0.5; done
  kill -KILL "$pid" 2>/dev/null; sleep 0.3
  alive "$pid" && { echo "FAILED : pid $pid 杀不掉" >&2; return 1; }
  echo "stopped : pid $pid (SIGKILL)"
}

R=0
if [ -f "$PIDFILE" ]; then
  PID=$(tr -dc '0-9' < "$PIDFILE")
  # pidfile 是我们自己写的，可信度较高；仍要挡 PID 复用：argv 必须是 shot_server.py，
  # 且（cwd 确证为本仓库 **或** :8920 正在发本项目页面）。
  if [ -n "$PID" ] && alive "$PID" && pid_is_service "$PID" && { cwd_confirmed "$PID" || serves_our_page; }; then
    kill_pid "$PID" || R=1
  else
    echo "pidfile 里的 ${PID:-空} 已不是本项目的 shot_server（进程退出 / PID 复用 / cwd 与端口都不符），不动手"
    serves_our_page && echo "  注：:${PORT} 仍在应答，但来源无法确证——手工复核：pgrep -af shot_server" >&2
  fi
  rm -f "$PIDFILE"
else
  CANDS=""
  for d in /proc/[0-9]*; do
    p=${d#/proc/}
    [ "$p" = "$$" ] && continue
    pid_is_service "$p" || continue
    if cwd_confirmed "$p"; then
      CANDS="$CANDS $p"
    else
      # cwd 读不到 = 不是本会话起的进程（多半是别的项目的同名服务），拒绝碰
      echo "跳过 pid $p（cwd 不可读 → 非本会话所起，可能是其它项目的同名服务；如需停它请手工确认）"
    fi
  done
  n=$(echo "$CANDS" | wc -w)
  if [ "$n" -eq 0 ]; then
    echo "no pidfile, no candidate : ${PORT} 没有本项目在跑的服务"
  elif [ "$n" -eq 1 ]; then
    kill_pid "${CANDS# }" || R=1
  else
    echo "发现多个候选，拒绝自动杀（宁可不动手）：" >&2
    for p in $CANDS; do echo "  pid $p · $(tr '\0' ' ' < "/proc/$p/cmdline" 2>/dev/null)" >&2; done
    echo "确认后手工执行：kill${CANDS}" >&2
    exit 2
  fi
fi

# 复核：服务停了之后该端口应当无人应答（curl 拒连）
if curl -s -o /dev/null --max-time 2 "http://127.0.0.1:${PORT}/index.html"; then
  echo "警告 : ${PORT} 仍有应答——可能有别的进程占着该端口；用 pgrep -af shot_server 复核" >&2
  R=1
else
  echo "verified : http://127.0.0.1:${PORT} 已停止应答"
fi
exit "$R"
