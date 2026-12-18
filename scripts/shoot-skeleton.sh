#!/usr/bin/env bash
#
# 骨架截图采集脚本（id 3 · 视觉骨架）。
#
# 目的：把「七态齐备的主屏灰度骨架」的**真实渲染画面**落成可复核的证据，
#      而不是画一张设计稿 —— 设计稿不能证明骨架真的跑得起来。
#
# 流程：构建渲染层 → 起 vite preview → 用本机 Chrome 无头模式逐张截图 → 关服务。
# 注：vite preview 只监听 localhost（IPv6 ::1），故统一用 localhost 而非 127.0.0.1。
# 产物：docs/screenshots/skeleton-*.png
#
# 用法：bash scripts/shoot-skeleton.sh
#
# 说明：
#   * 依赖本机 /Applications/Google Chrome.app（Electron 主进程接入前，
#     渲染层就是普通网页，用同一个 Chromium 内核截图，所见即 Electron 所见）；
#   * 截图走 http://localhost:<port> 而不是 file://，因为构建产物是 ES module，
#     file:// 下会被浏览器的模块 CORS 策略拦掉。

set -euo pipefail

cd "$(dirname "$0")/.."

OUT_DIR="docs/screenshots"
PORT="${SHOT_PORT:-4183}"
BASE="http://localhost:${PORT}"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

if [[ ! -x "$CHROME" ]]; then
  echo "找不到本机 Chrome：${CHROME}" >&2
  echo "骨架截图需要 Chromium 内核；装上 Chrome 后重跑本脚本即可。" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"

echo "==> 构建渲染层"
npm run build:renderer

echo "==> 起 preview 服务（localhost:${PORT}）"
npm run preview:renderer -- --port "${PORT}" --strictPort >/tmp/msp-preview.log 2>&1 &
PREVIEW_PID=$!
cleanup() {
  kill "$PREVIEW_PID" 2>/dev/null || true
  wait "$PREVIEW_PID" 2>/dev/null || true
}
trap cleanup EXIT

for _ in $(seq 1 40); do
  if curl -sf "${BASE}/" >/dev/null 2>&1; then break; fi
  sleep 0.25
done
if ! curl -sf "${BASE}/" >/dev/null 2>&1; then
  echo "preview 服务未就绪，见 /tmp/msp-preview.log" >&2
  exit 1
fi

# shoot <输出文件> <窗口宽> <窗口高> <路径+查询串> [色板: light|dark]
#
# 每张截图用**独立的 user-data-dir**：否则 Chrome 会把新命令转发给已在运行的实例，
# 上一张的 --blink-settings（深色模式）会污染后面的截图。
#
# 无头 Chrome 的 prefers-color-scheme 默认是 dark，必须显式指定：
#   preferredColorScheme=1 → 浅色（light）
#   preferredColorScheme=0 → 深色（dark）
#
# --virtual-time-budget=3000 让 Chrome 先把入场动效（抽屉 240ms 滑入）跑完再截图，
# 否则截到的是动效第一帧（抽屉半透明），拿不出可当证据的图。
shoot() {
  local out="$1" width="$2" height="$3" url="$4" scheme="${5:-light}"
  local scheme_flag=1
  if [[ "$scheme" == "dark" ]]; then scheme_flag=0; fi
  echo "==> 截图 ${out}（${width}x${height}·${scheme}）"
  local profile
  profile="$(mktemp -d)"
  "$CHROME" \
    --headless \
    --disable-gpu \
    --hide-scrollbars \
    --no-first-run \
    --no-default-browser-check \
    --user-data-dir="${profile}" \
    --blink-settings="preferredColorScheme=${scheme_flag}" \
    --virtual-time-budget=3000 \
    --force-device-scale-factor=1 \
    --window-size="${width},${height}" \
    --screenshot="${OUT_DIR}/${out}" \
    "${BASE}${url}" >/dev/null 2>&1
  rm -rf "${profile}"
}

# 主屏满数据：1440 / 768 两档宽度
shoot "skeleton-workbench-1440.png" 1440 900 "/"
shoot "skeleton-workbench-768.png" 768 1024 "/"

# 依据行抽屉展开态（产品最关键的一下：点角标能当场翻到原文）
shoot "skeleton-workbench-drawer-1440.png" 1440 900 "/?drawer=main"

# 深色模式（令牌层的 prefers-color-scheme 独立令牌）
shoot "skeleton-workbench-dark-1440.png" 1440 900 "/" dark

# 三态：加载 / 空 / 错
shoot "skeleton-loading.png" 1440 900 "/?state=loading"
shoot "skeleton-empty.png" 1440 900 "/?state=empty"
shoot "skeleton-error.png" 1440 900 "/?state=error"

# 七态样例页（默认 / 悬停 / 按下 / 焦点 / 禁用 / 加载 一屏可见）
shoot "skeleton-states-gallery.png" 1440 1600 "/?view=gallery"

echo "==> 完成，产物在 ${OUT_DIR}/"
ls -1 "$OUT_DIR"/skeleton-*.png
