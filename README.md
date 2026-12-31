# bloodwire

Fast, typed Chromium automation over the Chrome DevTools Protocol (CDP) for [Blood](https://github.com/anomalyco/blood) — a native Blood implementation of the Puppeteer API.

- **Native performance:** compiles to a standalone native binary over a custom `TCP_NODELAY` WebSocket transport with zero-syscall batch draining and zero-DOM JSON streaming for large traces and heap snapshots.
- **Broad Puppeteer parity:** verified against 80 integration tests ported from upstream `puppeteer/puppeteer` specs.
- **Zero extra runtime wiring:** only requires `provide { std.sys.Host }` in your `main`.
- **Clean & capability-scoped:** explicit `caps`, zero FFI, `0 lint findings`.

## Requirements

- Blood toolchain `0.0.28`
- Chrome, Chromium, or `chromium-headless-shell` installed locally (auto-discovered, or override via `LaunchOptions.executable_path` / `BROWSER`)

## Installation

Add `bloodwire` and its transitive grants to your `package.blood` (or `workspace.blood`), then run `blood pkg lock`:

```blood
Package {
    name: "my_app"
    version: "0.1.0"
    entry: "my_app.main"
    deps: [
        Dep {
            name: "bloodwire"
            source: .Git { url: "https://github.com/yorchv/bloodwire", tag: "v0.2.0" }
            caps: [.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler]
        }
    ]
    grants: [
        Grant { via: ["bloodwire", "http"], source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Grant { via: ["bloodwire", "http", "schedule"], source: .Blood, caps: [.Clock] }
        Grant { via: ["bloodwire", "http", "tls"], source: .Blood, caps: [.Fs] }
        Grant { via: ["bloodwire", "http", "tls.io"], source: .Blood, caps: [.Fs, .Net] }
    ]
}
```

Or preview the required capabilities and grants with the CLI:

```sh
blood pkg add github:yorchv/bloodwire@v0.2.0 --dry-run
```

## Quick Start

```blood
namespace my_app

pub fn main() -> u8 {
    provide { std.sys.Host } {
        let browser: bloodwire.Browser = bloodwire.launch(bloodwire.LaunchOptions {}) catch {
            e => {
                std.sys.Stdio.eprintln(e.message())
                return 1u8
            },
        }
        defer { browser.close() }

        let page: bloodwire.Page = browser.new_page() catch {
            e => {
                std.sys.Stdio.eprintln(e.message())
                return 1u8
            },
        }
        let _ = page.goto(mut browser, "https://example.com") catch {
            e => {
                std.sys.Stdio.eprintln(e.message())
                return 1u8
            },
        }
        let title: str = page.title(mut browser) catch {
            e => {
                std.sys.Stdio.eprintln(e.message())
                return 1u8
            },
        }
        let _ = try {
            std.sys.Stdio.write_out(std.bytes.of_str("$title\n").view_of())?
            true
        } catch {
            std.sys.IoError { .. } => false
        }
        0u8
    }
}
```

## Features

- **Browser & Contexts:** `launch` (with headless `fake_media`, `fake_audio_capture_path`, `fake_video_capture_path`, `autoplay_no_gesture`, `insecure_origins_as_secure`), `Browser.connect`, isolated `BrowserContext`s, cookies, per-context permissions (`override_permissions`, `set_permission`, `clear_permission_overrides`, `Page.set_media_access`), download behavior (`set_download_behavior`), multi-page management.
- **Navigation & Waiting:** `goto`, `reload`, `go_back`, `go_forward`, `set_content`, `wait_for_selector`, `wait_for_function`, `wait_for_navigation`, `wait_for_request`, `wait_for_response`, `wait_for_frame`.
- **Selectors & Locators:** CSS, `text/` / `::-p-text(...)`, `xpath/` / `::-p-xpath(...)`, `aria/` / `::-p-aria(...)`, shadow-piercing `>>>`, `Page.locator` with auto-waiting `click`, `fill`, `hover`, `scroll`, `wait`, `map`.
- **Handles & Evaluation:** `evaluate`, `evaluate_handle`, `JSHandle`, `ElementHandle` (`click`, `focus`, `type_text`, `hover`, `tap`, `bounding_box`, `upload_file`, `screenshot`), `query_objects`, `evaluate_on_new_document` / `remove_script_to_evaluate_on_new_document`, BFCache-safe `expose_function` / `remove_exposed_function`.
- **Input:** Keyboard (`press`, `down`, `up`, `send_character`, `type`), Mouse (`move`, `click`, `down`, `up`, `wheel`, `drag_and_drop`), Touchscreen (`tap`, `touch_start`, `touch_move`, `touch_end`).
- **Frames & Workers:** Main and child `Frame`s, out-of-process iframes (OOPIFs), Web Workers.
- **Network & Interception:** Request interception (`Fetch`), route handlers, extra HTTP headers, HTTP auth, offline / network throttling (`emulate_network_conditions`), console & pageerror capture, dialog handling.
- **Emulation & Media:** Viewport & device emulation, media type/features, timezone, geolocation, vision deficiency, CPU throttling, idle state, focused page, screenshots (PNG/JPEG/WebP), PDF generation.
- **Diagnostics & Profiling:** Accessibility tree snapshots, JS & CSS coverage, Chrome tracing (`tracing_start`/`tracing_stop`), V8 heap snapshots (`capture_heap_snapshot`), performance metrics (`metrics`), raw `CdpSession`.

## Benchmarks

Across a 27-workload neutral benchmark comparing `bloodwire` against Node `puppeteer-core` on the same Chromium instance and fixture set (`bench/`), `bloodwire` runs **~1.6× faster overall** (1,377 ms vs 2,276 ms total across all 27 workloads).

Run the benchmark locally (requires `node`, `npm`, `python3`, and Chrome/Chromium):

```sh
./bench/run.sh
```

## Development

```sh
blood check --all-errors
blood lint
blood test --timeout 20
```

## License

[MIT](LICENSE)
