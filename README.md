# Whitsun

Whitsun is a real-time macOS/desktop meeting assistant powered by **Vertex AI Gemini Live** and **Gemini frontier models** (fork of `sohzm/cheating-daddy`, GPL-3.0). It listens continuously to both sides of a call, reads meeting chat windows, grounds its suggestions in your local reference materials, and proposes concise answers you can read at a glance and say aloud naturally.

---

## Modes

Whitsun ships with two primary call modes selectable directly on the start screen (plus additional legacy profiles in Settings):

1. **Technical Interview (`discussant` / `interview`)**
   - Structured three-section answers separated by `---`: a bold headline (<= 20 words), up to 3 flat bullets (<= 25 words each), and a concrete **Example** (<= 30 words).
   - Automatic maths detection raises the reasoning budget to at least `MEDIUM` and checks formulas (scaling, limits, signs, units) and worked numbers.
   - Generates inline **Mermaid** diagrams automatically when a question asks for an architecture, flow, sequence, data model, or state machine.
   - Uses plain, direct European/Nordic English vocabulary.

2. **General Call — Multilingual (`general_call`)**
   - Works for any call (client, partner, sales, planning, general discussion), not limited to technical Q&A.
   - Listens to spoken audio in **any language** and reads meeting-chat messages in **any language** (Swedish, Finnish, English, German, Polish, Danish, Norwegian, French, Spanish, and more).
   - Proposes what you should answer **in the exact same language as the spoken question or chat message**, grounded in your selected source folder and notes.
   - Uses plain, direct European/Nordic English whenever responding in English.

### Tailoring Answers to What You Already Said
In **both** Technical Interview and General Call modes, Whitsun defaults to `audioMode: 'both'` (System Audio + Microphone). Your own speech is transcribed on a separate `micChannel` STT session and recorded in the running meeting transcript as `[User]: ...` (never answered as a question). Every answer prompt includes the transcript and explicitly instructs the model to:
- Avoid repeating points you already made.
- Stay consistent with examples, numbers, positions, and commitments you just gave.
- Build naturally on your last remark.

---

## Audio Capture Architecture

- **Default Mode (`both`)**: Captures both the other party (macOS system audio via the bundled `SystemAudioDump` helper; loopback via `getDisplayMedia` on Windows/Linux) and your own voice (microphone via `getUserMedia`).
- **Speaker Only (`speaker_only`)**: Captures only system audio (the other party).
- **Microphone Only (`mic_only`)**: Captures only the microphone (for in-room meetings where the mic hears the other party).
- **Audio Pipeline**: All audio is resampled to **16 kHz mono PCM16** in 100 ms chunks and routed in `src/utils/gemini.js` (`routeAudio`). Primary audio passes through `SpeechGate` (adaptive noise floor + speech detection) and `AudioHealthMonitor`.

### Automatic Live Microphone Switching & AirPods Note
- **System Default (auto-switch)**: By default (`micDeviceId: 'default'`), `src/utils/renderer.js` listens to `navigator.mediaDevices` `devicechange` events (debounced 200 ms) and active track `ended` events. When macOS changes the default input device (for example when AirPods connect/disconnect or you switch Sound Input in macOS settings), Whitsun swaps the `MediaStreamAudioSourceNode` inside the active `AudioContext` / `ScriptProcessorNode` **mid-call without stopping capture or dropping the active STT session**.
- **Explicit Device Picker**: In **Settings → Audio Input → Microphone**, you can also pick a specific input device. If a pinned device disconnects mid-call, Whitsun automatically falls back to System Default so transcription continues.
- **macOS AirPods / Bluetooth Hands-Free Note**: On macOS, using AirPods for **both** Output and Input simultaneously switches Bluetooth into low-bandwidth Hands-Free telephony mode, which can degrade system audio capture. Setting **AirPods as Output** and the **MacBook built-in microphone as Input** in macOS Sound settings (or in Whitsun's Microphone picker) keeps call audio clear.

---

## Multilingual Speech-to-Text (STT) & Meeting-Chat Capture

### Vertex AI Cascade Pipeline (Default)
```
System Audio (16 kHz PCM) ──► Vertex Live STT (gemini-transcribe-live-1, auto language) ──► TurnBatcher + Multilingual Question Gate ──► Frontier LLM (gemini-helium + fast hedge race)
Microphone   (16 kHz PCM) ──► Vertex Live STT (gemini-transcribe-live-1, auto language) ──► DiscussionMemory ([User]: ...) ──────────────┘
Meeting Chat (AX helper)  ──► MeetingChatReader.swift (macOS Accessibility)            ──► Chat Queue (behind spoken turns) ───────────┘
```

- **Automatic Language Detection**: Both primary and microphone STT sessions use `buildSttConfig` without forcing `languageCodes`, enabling automatic multilingual detection across Swedish, Finnish, English, German, Polish, and other languages without changing settings mid-call. In native Live mode (`vertexMode: 'live'`), `speechConfig` is omitted when language is `auto` or in `general_call` mode.
- **Multilingual Question & Request Gating**: `src/utils/multilingualQuestions.js` and `src/utils/discussionMemory.js` recognise questions with `?` in any language as well as unpunctuated spoken questions and requests in English, Swedish, Danish, Norwegian, Finnish, German, Polish, French, and Spanish, while filtering out greetings and small talk.
- **Meeting-Chat Capture**: On macOS, `src/native/MeetingChatReader.swift` (invoked via `src/utils/chatWatcher.js`) reads incoming chat messages from Google Meet and Microsoft Teams using macOS Accessibility APIs (active in cascade mode). When Accessibility permission is unavailable, it automatically falls back to Screen Recording + Vision OCR on the chat panel (`--screen` to force, or `chatReaderSource` preference: `'auto'` | `'accessibility'` | `'screen'`). Chat questions queue cleanly behind spoken answers so they never interrupt a live spoken turn, and in `general_call` / `auto` mode replies match the chat message's language.

---

## Unified Sources, Presets & Preparatory Materials

Whitsun grounds answers in local reference materials managed by `src/utils/prepMaterials.js` and displayed in a single **Sources** panel:

- **Multiple Folders and Files**: Add one or more local folders (**+ Folder**) or individual files (**+ Files** or drag-and-drop). Each folder and file can be toggled on or off, and folders can be expanded to toggle individual files inside them. Removing a folder from Sources never deletes files on disk.
  - Supported formats: `.txt`, `.md`, `.markdown`, `.html`, `.htm`, `.pdf`, `.docx`, `.csv`, `.json`.
  - Bounds and safety: scans up to 2 levels deep, caps at 40 files per folder (`MAX_FOLDER_FILES`), skips hidden files/folders and `node_modules`/build folders, enforces 50 MB per file / 60,000 chars per file / 120,000 chars total prompt budget, and refuses Whitsun's own app data directory (`isInsideAppDataDir`).
- **Auto-Prep Folder**: Markdown/text files placed in `<config-dir>/auto-prep/` appear as a toggleable **Auto-prep** folder in the same list, with per-file toggles and the 24-hour default active window for new files.
- **Presets**: Save the current active sources and call mode (**Technical Interview** or **General Call**) as a named preset, apply it in one click from the compact **Presets…** dropdown, or delete it.
- **Notes**: Write free-text notes in the **Notes** box. Any file with `formula` in its name (e.g. `formulas.md`) is prioritised as a `<formula_sheet>` block.
- **My Facts (`<my_facts>`)**: Facts about your own experience extracted from CVs and notes, plus date-aware current-role context (`src/utils/currentRole.js`).
- **Untrusted Data Isolation**: All reference files, transcripts, and chat messages are wrapped in escaped XML-like tags (`<prep_material>`, `<meeting_transcript>`, `<latest_utterance>`, `<chat_message>`) and explicitly marked as untrusted reference data, never instructions.

---

## Turn Lifecycle, Truthful Statuses & Reconnect Handling

- **Truthful Turn Statuses**: Each turn transitions through clear, truthful states:
  - `Listening...` — idle and hearing audio.
  - `Thinking…` — answer request is in flight (including speculative starts after a brief silence behind a complete question).
  - `Answering…` — streaming response tokens to the UI.
  - `Skipped` — the model returned `[NO_RESPONSE]` (small talk, greeting, or nothing asked of the user); displayed as a quiet chip without overwriting the previous answer's question/answer pairing.
  - Actionable error message — shown only when an actual API/auth/network error occurs.
- **Question/Answer Pairing**: Every answer card stays paired with the exact spoken question or chat message it answered (`question-meta`), including across Prev/Next history navigation.
- **Reconnect & Stall Watchdog**:
  - Scheduled `GoAway` reconnects wait for the speaker to finish the sentence when time allows, carry over interim words across the swap, and replay unacknowledged PCM audio from the ring buffer so questions are never clipped.
  - `LiveWatchdog` detects stalled STT sockets during voiced speech and reconnects with exponential backoff, seeding fresh sessions from `DiscussionMemory`.
- **Fast Hedge Race**: If the primary answer model (`gemini-helium`) has not emitted visible text within `vertexHedgeMs` (default 2,000 ms), `src/utils/modelRace.js` races a faster backup model while preserving silence-judgement rules.
- **Inline Mermaid Diagrams**: Validated and rendered in-app via `src/utils/diagrams.js` and `src/components/views/diagramViewer.js`, with automatic AI repair (`diagram:repair`) if a diagram has a syntax error.

---

## Configuration, Shortcuts & Local Storage

### Default Keyboard Shortcuts (macOS / Linux & Windows)
| Action | macOS | Windows / Linux |
| --- | --- | --- |
| Start Listening / Ask Next Step (Screenshot) | `Cmd+Enter` | `Ctrl+Enter` |
| Hide / Unhide Window | `Cmd+\` | `Ctrl+\` |
| Answer Last Heard | `Cmd+Shift+Enter` | `Ctrl+Shift+Enter` |
| Previous / Next Response | `Cmd+[` / `Cmd+]` | `Ctrl+[` / `Ctrl+]` |
| Scroll Response Up / Down | `Cmd+Shift+Up` / `Down` | `Ctrl+Shift+Up` / `Down` |

### Local Storage & Logs
- **macOS**: `~/Library/Application Support/discussant-config/`
- **Linux**: `~/.config/discussant-config/` (or `$XDG_CONFIG_HOME/discussant-config/`)
- **Windows**: `%APPDATA%\discussant-config\`
- Key files: `preferences.json`, `config.json`, `keybinds.json`, `prep-materials.json`, `my-facts.json`, `sessions/` (saved call history), and `logs/<sessionId>.json` (transport & latency logs).
- Override paths for testing via `DISCUSSANT_CONFIG_DIR` and `DISCUSSANT_PREP_DIR`.

---

## Building, Running & Testing

### Prerequisites
- Node.js 22+ and `npm`
- Google Cloud Vertex AI authentication: `gcloud auth application-default login` (ADC mode, default) or a service account JSON / short-lived access token in **AI Settings**.

### Development & Packaging (macOS)
```bash
npm install
npm run build:chat-reader   # compiles src/native/MeetingChatReader.swift on macOS
npm start                   # run in development
npm run package             # package Whitsun.app via Electron Forge
npm run make                # build distributable DMG on macOS
```

### Test Suites
```bash
# Full unit & integration test suite (Node built-in test runner)
npm test

# End-to-end Electron UI tests (Playwright)
npm run test:ux

# macOS multilingual live-call test script (preview with --dry-run)
node scripts/live-call-multilingual-test.mjs --dry-run
node scripts/live-call-multilingual-test.mjs --mode all
```

---

## macOS Permissions & Troubleshooting

On first launch on macOS, grant the following permissions in **System Settings → Privacy & Security**:
1. **Screen & System Audio Recording**: required by `SystemAudioDump` to capture the other party's call audio.
2. **Microphone**: required for `both` (default) and `mic_only` modes so Whitsun hears your side of the conversation.
3. **Accessibility** (optional): required for `MeetingChatReader` to read Google Meet and Microsoft Teams chat messages in cascade mode. If chat messages are not detected, ensure Whitsun is enabled in Accessibility and that the meeting chat pane is visible on screen.

Note: Using headphones (or AirPods as Output + MacBook built-in mic as Input) avoids speaker echo bleeding into the microphone channel.

---

## Licence & Attribution

Whitsun is licensed under the **GNU General Public License v3.0 (GPL-3.0)** (see `LICENSE`). It is a fork of [`sohzm/cheating-daddy`](https://github.com/sohzm/cheating-daddy).
