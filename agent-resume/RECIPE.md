# Agent Resume

Bring your coding-agent conversations back after a reboot. Herdr saves the agent sessions open in your spaces every 5 minutes: each session's id, title, folder and place. After a reboot, a "에이전트 세션 복구" (agent session restore) dialog opens once. It lists the sessions that were running before the reboot, and one click resumes them in their recovered terminals. Sessions you ended yourself drop off the list. A "세션 복구" button at the top right opens the dialog at any time.

![Agent Resume dialog with three sessions waiting to be restored](preview.png)

## What you see

- **Top bar:** Herdr's tab bar, unchanged except for one extra button. It sits right after `+` / Files / Changes and before the window buttons.
  - Button: 26 px high, 8 px side padding, 6 px radius, background `chrome`, text `muted`. On hover the background is `hover` and the text is `foreground`.
  - Content: a 14 px circular-arrow-with-play icon, then the 12 px label "세션 복구".
- **Dialog:** 620 × 480, background `popover`, radius 8, padding 18, gap 10, text 13 px.
  - **Header:** "에이전트 세션 복구" in 15 px semibold `foreground`, with a dim 11 px "Esc" on the right.
  - **Subline:** 11 px `muted`, "마지막 저장 <local time> · Herdr에 열린 세션을 5분마다 저장".
  - **First section, "재부팅 전 세션 (복구 대기 N개)":** the sessions waiting to be restored. The heading is 12 px semibold `muted`.
    - Each row has a `surface` background, radius 6 and 8/10 padding.
    - Row content: an 8 px status dot, the title (13 px `foreground`), and a dim 11 px line `where · agent · first 8 of id · folder`.
    - On the right: a status word in 11 px, then 복구 and 제외 buttons.
  - **Second section, "지금 저장 중인 세션 (N개)":** the sessions saved now, as plain rows with a `done`-colored dot.
  - **Footer, right-aligned:**
    - On the left, a message such as "복구 2개 · 실패 1개".
    - 모두 제외: shown only when something can be restored.
    - 닫기.
    - A primary button: "모두 복구 (N)", or "복구할 것 없음" when disabled. It uses the `solid` and `solid_foreground` colors.
  - **Buttons:** 28 px high, radius 7, border `input`, background `raised`.

## How it behaves

- **Saving:** at app start and every 5 minutes, Herdr's tab-bar mod saves every live core terminal that meets two conditions:
  - Its `herdr.space` label names an open space.
  - A known agent with a session it can find runs in it: its foreground program, or else the nearest agent process under the terminal's root process (`Get-CimInstance Win32_Process`, one call per save). While an agent runs a tool, the tool is the foreground.

  A session that is no longer running (the agent exited or its tab closed) is simply not in the next save. That is how ending a session removes it.
- **"Reboot" detection:** the save records the herdr-core terminal holder instance (`hc server status --json`, the sorted `holders[].instance`). That instance changes only when running programs were lost: a reboot, a shutdown (also with Windows Fast Startup) or a holder crash. It does not change on an app restart or a core update.

  When a save finds a different instance than the last one, the last save's sessions move to **pending**. Pending sessions leave that list once they run again, or once their terminal runs any agent session again (the person switched to another conversation there).
- **On app start:** if anything is pending, the dialog opens once per holder instance. The instance it opened for is remembered in `shared("agent-resume.opened")`.
- **Status of a pending session**, re-checked every 5 s while the dialog is open:
  - **실행 중** (running): its terminal's foreground is an agent.
  - **꺼짐** (stopped): the terminal is live and back at a shell.
  - **터미널 없음** (gone): no such live terminal.
  - **시작 중** (busy): something other than a shell or an agent is in front, such as the agent still starting. Nothing is typed into it.
  - Also shown: 확인 중… (checking), 복구함 (resumed) and 실패 (failed).
  - Dot colors: `done` for running and resumed, `blocked` for stopped and failed, `muted` for gone.
- **복구 / 모두 복구 / Enter:**
  - **Stopped:** types `Set-Location '<cwd>'; & '<exe>' '--resume' '<id>'` into that terminal with `hc send`.
  - **Gone:** opens `tab.new {name: title, folder: cwd, argv, space}` in the original space when it still exists.
  - Resumed (or already running) sessions leave the pending list at once, so a second click or a reopened dialog cannot type the command again. About 10 s later it saves. A toast reports the count.
- **제외 / 모두 제외:** removes sessions from pending.
- **Esc:** closes the dialog.
- **Opening the dialog:** with the top-right button or the palette entry "에이전트 세션 복구 (Resume agent sessions)".

## Built from

- **`mods/agent-resume/`**
  - `mod.json`: `place: "none"`, an overlay of 620 × 480, and one palette entry that runs `mod.open {name: "agent-resume"}`.
  - `main.js`: the dialog View.
  - `store.js`: the logic.
  - `resume.svg`: the icon, 16 × 16 and stroked with `currentColor`.
- **`mods/tabs-resume/`:** a `mod.clone` of the shipped `tabs` (0.1.18), with icon paths moved to `mods/tabs-resume/`. Changes:
  - The button described above runs `run("mod.open", {name: "agent-resume"})`.
  - `init(_props, cx)` starts saving unless `checking()`.
    - It runs `bootTime()` (the holder instance) and then `snapshotNow(boot)`. If anything is pending and not yet opened for this boot, it opens the dialog.
    - It runs `cx.timer.every(300000)` with `snapshotNow`.
  - A copy of `store.js` with the same content.
- **The layout:** the user's layout (`layouts/main.json`) has its `tabs` block's `content.mod` changed from `tabs` to `tabs-resume`.
- **`store.js`**
  - `AGENTS`: one entry per agent, of the form `{name, match: process name, find(foreground) → {id, title, cwd}, resume(entry) → argv}`.
    - Claude Code: `match` is `claude.exe`. `find` reads `~/.claude/sessions/<pid>.json` (`sessionId`, `name`, `cwd`). `resume` is `[exe, "--resume", id]`.
  - `collect()`:
    - `hc ls --json`, then `hc get <t> --json` for each terminal (`foreground.{pid,name,argv,cwd}`, `labels`, `title`).
    - Keeps only terminals whose `herdr.space` is in `spaces()`.
  - `snapshotNow(boot)`: merges into the pending list and writes the snapshot.
  - `dismissPending`, `statusOf` and `resumeOne`.
- **Snapshot file:** `<appHome>/data/agent-resume/snapshot.json`, with the fields `{boot, saved, entries[], pending[]}`.
  - Each entry has `terminal, agent, session, title, exe, cwd, space, tab, where, argv`.
  - The snapshot is written with `writeTextFile(path, text, expected)`.
  - If the folder doesn't exist, it is created with `exec("cmd", ["/d","/c","if not exist ... mkdir ..."])`.
  - Live updates are passed with `setShared("agent-resume.snapshot", snap)`.
- **Herdr functions used:**
  - `hc`, `exec`, `home`, `appHome`, `readTextFile`, `writeTextFile`.
  - `spaces`, `shared`, `setShared`, `run`, `notify`.
  - `props`, `closeOverlay`, `theme`, `checking`.
- **Programs run:** `hc`, and `powershell` (only as a 10 s wait after resuming).

## Watch out

- **Imports:** mods cannot import across folders. `../agent-resume/store.js` fails `herdr-app check` with "resolves outside the application directory". Keep two identical copies of `store.js`.
- **Reboot detection:** don't use Windows `LastBootUpTime`. With Fast Startup it stays the same across a shutdown, so every session would look "ended by you".
- **Startup:** an agent blocked on its first-run dialog (Claude's folder-trust prompt) has no session file yet, so it is not saved.
- **Encoding:** write the files as UTF-8. Reading them with Windows PowerShell's `Get-Content` without an encoding mangles the Korean labels and the `−`/`□` glyphs.
- **Shell:** the resume line assumes a PowerShell prompt, which is Herdr's recovery shell on Windows. Other shells need another line.
- **Herdr updates:** `tabs-resume` does not follow later changes to the shipped `tabs`. Re-clone it and re-add the button.
- **Foreground is not the agent:** don't detect agents by the terminal's foreground alone. Saving while an agent runs a tool would drop that session, and typing into a terminal whose foreground isn't a shell sends the resume line into the agent's own input.
- **Reload side effects:** saving any mod file reloads the copies, so `init` runs again. That is why the dialog's auto-open is keyed to the holder instance.

## Done when

- `herdr-app check` passes for both `mods/agent-resume` and `mods/tabs-resume`.
- The top bar shows "세션 복구" before the window buttons, and clicking it opens the dialog.
- Opening a Claude tab in a trusted folder shows it under "지금 저장 중인 세션" after the next save, with its title. Closing that tab removes it at the following save.
- To simulate a reboot, set `boot` in `snapshot.json` to another value and reload `tabs-resume`.
  - The dialog opens by itself, with the last entries under "재부팅 전 세션".
  - 복구 types the resume line into a live shell terminal.
  - 제외 removes the row.
