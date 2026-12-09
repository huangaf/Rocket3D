#!/usr/bin/env bash
# 启动本地静态服务（必须走 http://：项目用原生 ES Module + importmap，file:// 会被 CORS 拦截）
# 用法：./tools/serve.sh [端口]   （默认 8920）
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${1:-8920}"
echo "长征十号乙 CZ-10B 3D 科普模型 → http://localhost:${PORT}/index.html"
echo "调试参数：?marks=1 标识预览 ｜ ?selftest=1 自检 ｜ ?auto=1 自动演示 ｜ ?quality=low 强制低档"
echo "         ｜ ?shot=overview%2Biginition 批量出图到 shots/ ｜ ?idle=15 缩短无人值守空闲阈值(秒)"
if command -v python3 >/dev/null 2>&1; then
  exec python3 -m http.server "$PORT"
elif command -v npx >/dev/null 2>&1; then
  exec npx --yes serve --listen "$PORT" .
else
  echo "需要 python3 或 npx，任选其一后重试。" >&2; exit 1
fi
