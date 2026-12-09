#!/usr/bin/env bash
# 取证用静态服务：http://127.0.0.1:8920
# 用法：./tools/shot_start.sh        （后台启动，日志 /tmp/shotserver.log）
#      ./tools/shot_start.sh --detached （起成独立 systemd 单元，活过 GUI/会话重启）
#      ./tools/shot_stop.sh         （停止；两种起法都能停）
#
# ⚠ 为什么默认起法会被"连带回收"（2026-12-06 实况）：
#   会话内 `nohup python3 … &` 只是挡 SIGHUP，**不改变 cgroup**——进程仍落在
#   dsh-subprocess-<dsh-web主PID>-*.scope 里（`cat /proc/self/cgroup` 可自证）。
#   `systemctl --user restart dsh-web` 销毁该 scope 时，取证服务一起被带走；
#   Landmark3D 的 :8900 同理会消失。想让服务跨 GUI 重启存活，用 --detached：
#   它起成 transient unit（dsh-shotserver-<端口>.service），与 dsh-web 生命周期无关。
set -u
cd "$(dirname "$0")/.."
PIDFILE="tools/.shot_server.pid"      # 与 shot_stop.sh 共用；本地产物，已在 .gitignore
# v91：探活必须打 POST /save —— 只测 GET index.html 会被任何静态服务骗过。
# 实况：一个 `python3 -m http.server` 抢占了 :8920，GET 全正常、POST /save 返回 501，
# 于是自检跑完静默不落盘，取证图全是上一轮的旧图——看着像"36/36 通过"，其实是假象。
probe() { curl -s -o /dev/null --max-time 2 -X POST --data probe "http://127.0.0.1:8920/save?name=diag_probe.txt"; }
if probe; then
  echo "already running : http://127.0.0.1:8920/index.html"
  # pidfile 缺失但服务在跑（例如手工起的、或脚本改动前起的）：补一条定位线索，
  # 否则 shot_stop.sh 只能靠 cmdline 猜。
  [ -f "$PIDFILE" ] || echo "提示：$PIDFILE 不存在（服务可能是手工起的）。停止时 ./tools/shot_stop.sh 会按 cmdline 自证后再动手。"
  exit 0
fi
if curl -s -o /dev/null --max-time 2 http://127.0.0.1:8920/index.html; then
  echo ":8920 上有服务但 /save 不可用（多半被静态服务器占了：GET 正常、POST 501）" >&2
  echo "先让它让开端口：pgrep -af 'http.server' && kill <pid>，然后重跑本脚本。" >&2
  exit 1
fi
nohup python3 tools/shot_server.py > /tmp/shotserver.log 2>&1 &
PID=$!
# v119：落 pidfile，让 shot_stop.sh 能**按 PID 精确停**——
# `pkill -f shot_server.py` 会连执行它的 shell 一起杀（T1），也会误杀别的项目的同名服务
# （本机 Landmark3D 就跑着 tools/shot_server.py :8900）。
echo "$PID" > "$PIDFILE"
sleep 2
if probe; then
  echo "started : http://127.0.0.1:8920/index.html  (pid $PID · log: /tmp/shotserver.log)"
else  echo "FAILED to start; see /tmp/shotserver.log" >&2
  kill "$PID" 2>/dev/null
  rm -f "$PIDFILE"
  exit 1
fi
