# UI Prompt Forge

**UI Prompt Forge** is a lightweight, local-first Electron + React + TypeScript desktop application that converts any public website URL into a structured, copy-pasteable frontend engineering prompt using your own **local vision LLM**—either via a **standalone built-in `llama.cpp` model gallery (no Ollama required)** or external runtimes (Ollama, LM Studio, Jan, GPT4All, `llama-server`).

Built around a strict **Airlock Architecture**, it ensures Chromium scraping and local LLM weights never compete for memory on **16 GB DDR5 / 6 GB VRAM** laptops—delivering crisp visual layout reverse-engineering with zero cloud fees, zero API keys, and zero SSD weight-paging.

---

## 1. What Got Us Here

UI Prompt Forge started with a simple question: *why do most "URL-to-code" prompts miss layout hierarchy, spacing rhythm, animations, and surface palettes?*

1. **Hosted Web App + Firecrawl Markdown (`v0` Prototype):**
   Feeding text-only scraped Markdown into an LLM strips away visual geometry—columns, grid proportions, font weights, color contrast, card radii, and hover transitions disappear. Worse, hosted scraping APIs add external latency, rate limits, cloud billing, and third-party data exposure.
2. **Airlock + Standalone GGUF Manager (`v1.0.0`):**
   Embedding Electron's built-in Chromium runtime directly on your desktop captures actual pixels and live `getComputedStyle` tokens, destroys the browser, and hands compact artifacts straight to a local vision LLM running on `127.0.0.1` with Handy-style multi-path `.gguf` discovery.
3. **Minimalist Single-Interface + Multi-Scroll Motion Engine (`v1.1.0`):**
   - **Calm, Decluttered Workspace:** Collapsed history drawer by default, single Handy-style AI model status pill in the top bar (automatically prioritizing pure-VRAM 3B–4B vision models like `Qwen3-VL 4B Instruct`), and a centered accessible URL bar.
   - **Multi-Scroll Visual Capture & Motion Telemetry:** Stage 2 smoothly scrolls through top hero, mid-page grids, and lower sections (`3 viewport stops` stitched vertically), capturing CSS transitions, `@keyframes`, `:hover` rules, gradients, and scroll-reveal deltas.
   - **Centered Design Report & Live Customization:** Extracted palette swatches (clickable inline hex picker), detected animations/typography, and an interactive `"What changes do you want for the agent building this site?"` bar update or re-forge the output prompt directly.

---

## 2. Quick Install from GitHub Releases

1. Go to the **[Releases](https://github.com/ThE-KuSHaL/THE_PROMPT_PROJECT/releases)** page on GitHub (`v1.1.0`).
2. Download the binary for your OS:
   - **Windows (x64):** `UI-Prompt-Forge-1.1.0-win-x64-setup.exe` (installer) or `UI-Prompt-Forge-1.1.0-win-x64-portable.exe` (single portable executable, no installation required).
   - **macOS (Apple Silicon / Intel):** `UI-Prompt-Forge-1.1.0-mac-arm64.dmg` or `UI-Prompt-Forge-1.1.0-mac-x64.dmg`.
   - **Linux (x64):** `UI-Prompt-Forge-1.1.0-linux-x64.AppImage` or `UI-Prompt-Forge-1.1.0-linux-x64.deb`.
3. Verify the SHA-256 checksum (see Section 8) and launch **UI Prompt Forge**.
4. Click the model selector pill in the top-right (`Download / Manage Models...`) and click **Download & Connect** on `Qwen3-VL 4B Instruct` (2.8 GB, flagship accuracy for 6 GB pure VRAM) or `SmolVLM 500M Instruct` (521 MB, fast lightweight smoke testing) — or connect any local `.gguf` model detected across your drive.

---

## 3. The Airlock Lifecycle

Chromium and local vision LLMs are both memory-hungry. Running both concurrently on a 16 GB RAM / 6 GB VRAM machine causes VRAM spillover, stutter, and SSD swap thrashing. **The Airlock Pipeline** enforces strict sequential isolation across 4 stages:

```text
[1. Probe & Pre-Flight Guard]
   ├─ Parallel 300ms probe across ports 11434, 1234, 1337, 4891, 8080 (+ managed llama-server)
   ├─ Multi-path local .gguf scan across managed, ~/models, HuggingFace, LM Studio, GPT4All, Jan & custom folders
   ├─ Live RAM (os.freemem) + GPU VRAM (nvidia-smi) telemetry
   └─ Traffic-Light Check: Green (Pure VRAM) / Amber (MoE) / Red (Blocked)
          │
          ▼
[2. Ephemeral Scraper Airlock]
   ├─ Strict SSRF filter (http/https public hosts only + DNS IP validation)
   ├─ Hidden sandboxed BrowserWindow (1280x800, multi-scroll top -> mid -> bottom, 20s hard timeout)
   ├─ Anti-bot / Turnstile / CAPTCHA / empty-body wall detection
   ├─ Captures: stitched screenshot.jpg (<=1280px q82), design-tokens.json (+ motion & animations), dom-skeleton.html (<=14k chars)
   └─ MANDATORY TEARDOWN: session.clearCache() -> win.destroy() -> assert isDestroyed()
          │
          ▼  (0 MB Chromium overhead remaining)
[3. Budgeted Vision Inference]
   ├─ Unified adapter: Ollama (/api/chat) or OpenAI-compatible (/v1/chat/completions)
   ├─ Single-Pass (default) or Two-Pass Precision (JSON UI spec -> Prompt, ideal for 4B)
   ├─ Streams tokens live to UI with num_ctx=8192 and keep_alive="0"
   └─ Unloads model weights from VRAM immediately upon completion
          │
          ▼
[4. Local SQLite Vault]
   ├─ Pure WASM SQLite (sql.js — zero native node-gyp dependencies)
   └─ Atomic history.db + self-contained run folders enabling instant zero-scrape re-runs
```

---

## 4. Standalone Local Model Gallery & Multi-Path Auto-Discovery

You do **not** need Ollama installed to run UI Prompt Forge. Open the **Models** modal (top-right next to **Docs**) to:

### One-Click Direct Model Downloads (Handy-Style Catalog)
| Model | Type | Size | Quant | Best For |
| --- | --- | --- | --- | --- |
| **SmolVLM 500M Instruct** | Vision + `mmproj` | ~521 MB | `Q8_0` | Fastest vision model; works on any CPU or GPU |
| **Llama 3.2 1B Instruct** | Text-only (Llama) | ~770 MB | `Q4_K_M` | Ultra-lightweight Llama for DOM + token synthesis |
| **Qwen2.5-VL 3B Instruct** | Vision + `mmproj` | ~2.6 GB | `Q4_K_M` | Balanced layout perception on 4–6 GB VRAM |
| **Qwen3-VL 4B Instruct** | Vision + `mmproj` | ~2.8 GB | `Q4_K_M` | Flagship fidelity inside 6 GB pure VRAM |

Clicking **Download & Connect** streams the `.gguf` (and `.mmproj` if vision) directly from HuggingFace, automatically locates or installs the official `ggml-org/llama.cpp` `llama-server` binary, spawns it on a conflict-free local port with `-fa on -ctk q8_0 -ctv q8_0`, and selects it immediately.

### Automatic Multi-Path GGUF Scanning
UI Prompt Forge automatically scans all of these directories recursively for `.gguf` models and pairs sibling `mmproj-*.gguf` files:
- App Managed Folder (`<userData>/models`)
- Home Models Folder (`~/models`)
- HuggingFace Hub Cache (`~/.cache/huggingface/hub`)
- LM Studio (`~/.lmstudio/models` & `~/.cache/lm-studio/models`)
- GPT4All (`%LOCALAPPDATA%/nomic.ai/GPT4All` / `~/Library/Application Support/nomic.ai/GPT4All`)
- Jan (`~/jan/models` & `%APPDATA%/Jan/data/models`)
- Any custom directory added via **+ Add Folder...**

### Zero-Config Local Server Matrix
| Runtime | Port | Probe Endpoint | Inference API | Notes |
| --- | --- | --- | --- | --- |
| **Managed `llama-server`** | `8080` (or `18080+`) | `GET /v1/models` | `POST /v1/chat/completions` | Auto-launched by clicking **Connect** on any `.gguf` |
| **Ollama** | `11434` | `GET /api/tags` | `POST /api/chat` | Optional; one-click **Start Ollama** if installed offline |
| **LM Studio** | `1234` | `GET /v1/models` | `POST /v1/chat/completions` | Enable Local Server in LM Studio Developer tab |
| **Jan** | `1337` | `GET /v1/models` | `POST /v1/chat/completions` | Enable API Server in Jan settings |
| **GPT4All** | `4891` | `GET /v1/models` | `POST /v1/chat/completions` | Enable Local API Server in GPT4All settings |
| **`llama-server` (manual)** | `8080` | `GET /v1/models` | `POST /v1/chat/completions` | External `llama.cpp` server |

### Using Your Local Models Directly in Terminal (`llama.cpp`)
If you want to chat with or serve your installed `.gguf` models directly from PowerShell / terminal without Ollama:

```powershell
# Check GPU devices on dual-GPU laptops (e.g. Vulkan0 = iGPU, Vulkan1 = RTX 4050)
llama-cli --list-devices

# Interactive chat with Llama 3.2 1B Instruct on discrete GPU (114+ tok/s on RTX 4050)
llama-cli -m "$env:USERPROFILE\models\llama-3.2-1b-instruct\llama-3.2-1b-instruct-q4_k_m.gguf" -dev Vulkan1 -ngl 99

# One-shot prompt in terminal
llama-cli -m "$env:USERPROFILE\models\llama-3.2-1b-instruct\llama-3.2-1b-instruct-q4_k_m.gguf" -dev Vulkan1 -ngl 99 -st -p "Write a responsive Tailwind navbar."

# Start OpenAI-compatible Vision API server manually on port 18080 (connects automatically in UI Prompt Forge)
llama-server `
  -m "$env:APPDATA\ui-prompt-forge\models\qwen3-vl-4b-instruct\Qwen3VL-4B-Instruct-Q4_K_M.gguf" `
  --mmproj "$env:APPDATA\ui-prompt-forge\models\qwen3-vl-4b-instruct\mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf" `
  -dev Vulkan1 --host 127.0.0.1 --port 18080 --ctx-size 8192 -fa on -ctk q8_0 -ctv q8_0 -ngl 99
```

---

## 5. 16 GB RAM / 6 GB VRAM Optimization Guide

Mid-tier laptops (such as an RTX 3060 / 4050 6 GB with 16 GB DDR5 RAM) hit severe performance cliffs when dense models spill weights over PCIe or page out to NVMe SSD.

### Pre-Flight Memory Guard Ceilings
Before every run, UI Prompt Forge estimates **`modelWeightMB + mmprojMB + kvCacheMB`** (assuming `q8_0` KV cache at `num_ctx = 8192`) against live telemetry:

- **GREEN — Pure VRAM:** Fits cleanly inside free VRAM (strictly capped at **5.0 GB / 5,120 MB** on 6 GB cards to reserve ~1 GB for Windows WDDM / desktop compositor). Fastest token throughput.
- **AMBER — Controlled Hybrid MoE:** Only permitted for **sparse Mixture-of-Experts (MoE)** models where attention layers, `mmproj`, and `q8_0` KV cache remain inside VRAM while sparse routed experts reside in DDR5—provided **at least 2.5 GB (2,560 MB)** of free DDR5 headroom remains after allocation.
- **RED — Spillover / SSD Paging Risk:** Blocked by default! Dense models that exceed free VRAM are **never** silently spilled into DDR5, and models threatening the 2.5 GB DDR5 floor are halted with the **exact MB overrun** plus actionable suggestions (`qwen3-vl:4b`, `gemma3:4b`, or dropping `num_ctx` to `4096`). An explicit **Override Anyway** checkbox is provided only if you deliberately accept slower execution.

### Why SSD Weight-Streaming Is Intentionally Avoided
Streaming weights from an NVMe SSD during autoregressive token generation turns a 30 tok/s GPU pass into a <0.5 tok/s disk-thrashing bottleneck and accelerates SSD wear. UI Prompt Forge fails fast at Pre-Flight instead of locking up your laptop.

### Recommended Ollama Environment Flags (If Using Ollama)
```powershell
# Windows (PowerShell)
$env:OLLAMA_FLASH_ATTENTION="1"
$env:OLLAMA_KV_CACHE_TYPE="q8_0"
ollama serve
```

```bash
# macOS / Linux
export OLLAMA_FLASH_ATTENTION=1
export OLLAMA_KV_CACHE_TYPE=q8_0
ollama serve
```

---

## 6. Local Vault Structure & Re-Run Workflow

Every completed analysis is persisted locally under Electron's `userData` directory using **pure WASM SQLite (`sql.js`)**—no C++ native addons or `node-gyp` build toolchains required:

```text
<userData>/vault/
├── history.db                               # Atomic SQLite index (WASM sql.js)
└── 20261207-205510_example.com/
    ├── screenshot.jpg                       # Max 1280px wide, JPEG quality 82
    ├── design-tokens.json                   # Computed colors, fonts, scale, radii, flex/grid
    ├── dom-skeleton.html                    # Pruned semantic DOM (<3,500 tokens / 14,000 chars)
    └── prompt.md                            # Generated frontend engineering prompt
```

Select any previous scan in the **Vault** sidebar (or right after an analysis completes) and click **Re-run with Different Model** to reuse saved artifacts directly without re-scraping.

---

## 7. Build from Source & GitHub Releases

### Prerequisites
- **Node.js 20+** (tested on Node 22) & **npm 10+**

### Local Development & Build
```bash
git clone https://github.com/ThE-KuSHaL/THE_PROMPT_PROJECT.git
cd THE_PROMPT_PROJECT
npm install
npm run dev
```

```bash
# Run typecheck and automated test suite
npm run typecheck
npm test

# Build production bundle
npm run build

# Build Windows installers (.exe NSIS + portable) to ./release/
npm run dist
```

### Automated Cross-Platform Releases
Push a semantic version tag (`v*`) to trigger `.github/workflows/release.yml`, which builds Windows (`.exe`), macOS (`.dmg`/`.zip`), and Linux (`.AppImage`/`.deb`) binaries along with `SHA256SUMS-*.txt` checksums:

```bash
git tag v1.1.0
git push origin v1.1.0
```

---

## 8. OS Security Notice & Checksum Verification

Because UI Prompt Forge is an open-source community binary without paid Apple Developer ID notarization or a commercial EV Windows Authenticode certificate, operating systems display standard unsigned-app warnings on first launch:

- **Windows (Microsoft Defender SmartScreen):**
  Click **"More info"** -> **"Run anyway"** if SmartScreen shows *"Windows protected your PC"*.
- **macOS (Gatekeeper):**
  Open **System Settings -> Privacy & Security -> Open Anyway**, or strip quarantine after verifying the checksum:
  ```bash
  xattr -cr "/Applications/UI Prompt Forge.app"
  ```

### Verify SHA-256 Checksums Before Running
```powershell
# Windows (PowerShell)
Get-FileHash .\UI-Prompt-Forge-1.1.0-win-x64-portable.exe -Algorithm SHA256
```

```bash
# macOS
shasum -a 256 UI-Prompt-Forge-1.1.0-mac-arm64.dmg

# Linux
sha256sum UI-Prompt-Forge-1.1.0-linux-x64.AppImage
```
