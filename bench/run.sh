#!/bin/sh
# Builds bloodwire_bench (Blood --release) and runs an apples-to-apples
# Node puppeteer-core vs Blood bloodwire benchmark across 27 workloads
# backed by a local static fixture server over testdata/.
set -eu

BENCH_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$BENCH_DIR/.." && pwd)"
OUT="${BLOODWIRE_BENCH_BIN:-/tmp/bloodwire-bench}"

if [ ! -d "$BENCH_DIR/node_modules/puppeteer-core" ]; then
  echo "Installing puppeteer-core in $BENCH_DIR..." >&2
  (cd "$BENCH_DIR" && npm install --no-audit --no-fund)
fi

(cd "$ROOT" && blood build bloodwire_bench.main --release -o "$OUT")

python3 - "$OUT" "$BENCH_DIR/node_bench.mjs" "$ROOT/testdata" <<'PY'
import http.server, json, subprocess, sys, threading

blood_bin, node_script, testdata_dir = sys.argv[1], sys.argv[2], sys.argv[3]
PORT = 18944
BASE = f"http://127.0.0.1:{PORT}"

class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=testdata_dir, **kwargs)
    def log_message(self, fmt, *args):
        pass

srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), QuietHandler)
threading.Thread(target=srv.serve_forever, daemon=True).start()

def run(cmd):
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
    if p.returncode != 0:
        print(f"CMD FAILED: {cmd}\nSTDOUT:\n{p.stdout}\nSTDERR:\n{p.stderr}", file=sys.stderr)
        sys.exit(p.returncode)
    return json.loads(p.stdout.strip().splitlines()[-1])

blood = run([blood_bin, BASE])
node = run(["node", node_script, BASE])

keys = [
    "cold_launch",
    "navigation",
    "selectors_1001",
    "cookies_ctx",
    "frames_nested",
    "emulation",
    "input_kbd_mouse",
    "screenshots",
    "dialogs",
    "interception",
    "pdf_print",
    "select_inject",
    "jshandle_ops",
    "expose_fn_20",
    "worker_oopif",
    "locator_actions",
    "a11y_snapshot",
    "js_css_coverage",
    "tracing_grid",
    "touch_drag",
    "cdpsession_ops",
    "metrics_newdoc",
    "emulation_ext",
    "wait_net_frame",
    "aria_selectors",
    "bfcache_expose",
    "heap_snapshot",
]
print(f"{'Workload':<18} {'Node (ms)':>10} {'Blood (ms)':>11} {'Speedup':>9}")
print("-" * 52)
tot_n = 0.0
tot_b = 0.0
for k in keys:
    n = float(node[k])
    b = float(blood[k])
    tot_n += n
    tot_b += b
    print(f"{k:<18} {n:10.1f} {b:11.1f} {n/b:8.2f}x")
print("-" * 52)
print(f"{'TOTAL':<18} {tot_n:10.1f} {tot_b:11.1f} {tot_n/tot_b:8.2f}x")
PY
