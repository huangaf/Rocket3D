#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""开发用静态服务（no-store）+ 页面截图/自检结果回传 + oMLX TTS 反代。

    python3 tools/shot_server.py            # http://127.0.0.1:8920/index.html
    页面 POST /save?name=selftest.txt      → shots/selftest.txt
    页面 POST /save?name=x.jpg（dataURL）  → shots/x.jpg（自动解码 base64）
    页面 GET  /tts?n=10                   → audio/wav（oMLX Qwen3-TTS，见下）

ES Module 不能用 file:// 打开，必须走 http://（见技术方案 §8）。

为什么要 TTS 反代：oMLX 的 API Key **只留在服务端**——优先读环境变量 OMLX_API_KEY，
回退 ~/.opencodex/config.json 的 providers/omlx/apiKey；前端只请求同源的 /tts，
密钥不出现在源码、仓库或浏览器网络面板里。合成结果按 (voice,文本) 缓存到
tools/.tts_cache/（已 gitignore），第二次起零延迟。上游不可用时返回 5xx，
前端据此自动降级到系统 TTS / 提示音，演示不会因此哑掉。
"""
import base64
import json
import os
import re
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, "shots")
PORT = int(os.environ.get("SHOT_PORT", "8920"))   # 取证服务端口（默认 8920）
SAFE = re.compile(r"^[\w.\-\u4e00-\u9fff]+$")

TTS_MODEL = os.environ.get("OMLX_TTS_MODEL", "Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit")
TTS_VOICE = os.environ.get("OMLX_TTS_VOICE", "serena")
TTS_CACHE = os.path.join(ROOT, "tools", ".tts_cache")
CN_NUM = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十",
          "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
          "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十"]


def omlx_endpoint():
    """(baseUrl, apiKey)。env 优先，回退 opencodex 网关配置；任一缺失返回 (None, "")。"""
    base = os.environ.get("OMLX_TTS_BASE") or os.environ.get("OMLX_BASE_URL")
    key = os.environ.get("OMLX_API_KEY") or ""
    if not base or not key:
        try:
            p = json.load(open(os.path.expanduser("~/.opencodex/config.json")))
            p = (p.get("providers") or {}).get("omlx") or {}
            base = base or p.get("baseUrl")
            key = key or p.get("apiKey") or ""
        except Exception:
            pass
    return (base.rstrip("/") if base else None), key


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        # v97：允许跨端口取音频。页面可能从 GUI(:3080) 等没有反代的端口打开，
        # 那里 /tts 是 404，前端会回退到本服务(:8920)——同源策略需要这条头。
        self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()

    def _json(self, code, obj):
        b = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def _wav(self, data, src):
        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("X-TTS-Source", src)          # cache / live，便于取证
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):  # noqa: N802
        if urlsplit(self.path).path != "/tts":
            return super().do_GET()
        q = parse_qs(urlsplit(self.path).query)
        text = (q.get("text") or [""])[0].strip()[:32]
        try:
            n = int((q.get("n") or ["0"])[0])
        except ValueError:
            n = 0
        if not text and 1 <= n <= len(CN_NUM) - 1:
            text = CN_NUM[n]
        if not text:
            return self._json(400, {"error": "need n=1..30 or text="})
        voice = re.sub(r"[^a-z_]", "", (q.get("voice") or [TTS_VOICE])[0].lower())[:24] or TTS_VOICE
        cached = os.path.join(TTS_CACHE, "%s_%s.wav" % (voice, re.sub(r"\W+", "_", text)))
        if os.path.exists(cached):
            try:
                with open(cached, "rb") as f:
                    return self._wav(f.read(), "cache")
            except Exception:
                pass
        base, key = omlx_endpoint()
        if not base or not key:
            return self._json(503, {"error": "omlx unavailable：请设 OMLX_API_KEY 或配置 ~/.opencodex/config.json"})
        body = json.dumps({"model": TTS_MODEL, "input": text, "voice": voice,
                          "response_format": "wav"}).encode()
        req = urllib.request.Request(base + "/audio/speech", data=body,
                                    headers={"Authorization": "Bearer " + key,
                                           "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                data = r.read()
        except Exception as e:                       # 上游挂了也要给前端明确信号，让它降级
            return self._json(502, {"error": "upstream failed: %s" % type(e).__name__})
        if data[:4] != b"RIFF":
            return self._json(502, {"error": "upstream not wav: %s" % data[:140].decode("utf-8", "replace")})
        try:
            os.makedirs(TTS_CACHE, exist_ok=True)
            with open(cached, "wb") as f:
                f.write(data)
        except Exception:
            pass
        return self._wav(data, "live")

    def do_POST(self):  # noqa: N802
        print('[SAVE-LOG] %s' % self.path, flush=True)
        name = self.path.split("name=")[-1].split("&")[0]
        if not SAFE.match(name):
            self.send_response(400); self.end_headers(); return
        data = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        os.makedirs(SHOTS, exist_ok=True)
        if data.startswith(b"data:"):                      # dataURL → 二进制
            b64 = data.split(b",", 1)[-1]
            try:
                data = base64.b64decode(b64)
            except Exception:
                self.send_response(400); self.end_headers(); return
        with open(os.path.join(SHOTS, name), "wb") as f:
            f.write(data)
        print(f"[save] {name}  {len(data)} bytes")
        self.send_response(200); self.send_header("Content-Type", "text/plain"); self.end_headers()
        self.wfile.write(b"ok")

    def log_message(self, fmt, *args):
        # args[0] 可能是 HTTPStatus 枚举（如 send_response(HTTPStatus.NOT_FOUND)），必须先转字符串
        try:
            msg = str(fmt % args) if args else str(fmt)
        except Exception:
            msg = str(fmt)
        if "/save" in msg or "/tts" in msg or "favicon" in msg:
            return
        print(msg)


if __name__ == "__main__":
    os.makedirs(SHOTS, exist_ok=True)
    b, k = omlx_endpoint()
    print(f"LM10B 开发服务： http://127.0.0.1:{PORT}/index.html   （Ctrl+C 停止）")
    print(f"  TTS：{'oMLX 就绪（' + TTS_MODEL.split('-')[0] + '…/' + TTS_VOICE + '）' if (b and k) else '未配置 oMLX，前端将降级为系统 TTS/提示音'}")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
