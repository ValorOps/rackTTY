# Vormux

(Formerly rackTTY. The repository and the app's internal identifier, `com.valorops.racktty`, keep the old name so your hosts, settings and layouts carry over.)

A host-first terminal for sysadmins and MSP techs. Built with Tauri 2 (Rust backend), a vanilla TypeScript + Vite frontend, xterm.js for rendering and portable-pty for the pseudo-terminal.

Status: early development. Milestone 1 (local shell in a window), Milestone 2 (host sidebar with live status) and Milestone 3 (heartbeat line) are done. Milestone 4 (background sessions and host glow) and Milestone 5 (find, Keep Awake, smarter status, ssh config import, drawers, per-host layouts, tool floats) are in testing. macOS first, Windows next.

## Prerequisites (macOS)

1. **Xcode Command Line Tools**

   ```bash
   xcode-select --install
   ```

2. **Rust** via rustup (stable toolchain)

   ```bash
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   ```

   Then open a new terminal (or run `. "$HOME/.cargo/env"`) and check with `rustc --version`.

3. **Node.js LTS** (v22 or newer) with npm. For example with Homebrew: `brew install node`.

## Build and run

```bash
npm install          # frontend + Tauri CLI dependencies
npm run tauri dev    # dev build with hot reload; opens the app window
```

The first `tauri dev` compiles every Rust dependency and takes a few minutes. Later runs are incremental.

To produce a release build and a `.app` / `.dmg` bundle:

```bash
npm run tauri build
```

Output lands in `src-tauri/target/release/bundle/`.

## Using the host sidebar

The sidebar on the left has two sections. **Workspaces** lists your local shells, each named after the folder it is in (`rackTTY`, with `~/claude/rackTTY` below); **+** there opens another one. Workspaces are saved: one stays listed with its folder after its shell ends, and clicking it starts a shell there again (right-click, **Remove from Sidebar** to drop it). **⌃⌘S** or the button beside the window buttons hides and shows the sidebar.

**Reopening where you left off.** When you quit and reopen Vormux, your panes come back: splits and their sizes, floating panes and their positions, open drawers, and workspaces running in the background. The scratch shell and tool floats aren't brought back.

**Sessions that survive quitting.** With tmux on this Mac (`brew install tmux`, version 3.2 or newer), workspaces and host sessions keep running after you quit Vormux and are picked up, with what they were doing, when you open it again. Vormux runs them in its own private tmux server with no status bar and no key bindings, so nothing looks or behaves like tmux, and nothing is installed on remote hosts. Without tmux, shells start fresh in their saved folder and hosts reconnect. Running programs can't outlive a restart of the Mac; after one, each pane shows its earlier scrollback above a "restored" line and a fresh shell below. To make that possible the last 2,000 lines of each kept pane are saved in a file only you can read, under `~/Library/Application Support/com.valorops.racktty/scrollback/`, and deleted when you close the pane. Turn it off, or end everything that's still running, in Settings under Workspaces. **Remote Hosts** lists your saved hosts. A pane's title bar reads like a Mac terminal tab: the shell (`zsh`) or the running command, then the folder or host.

- **Add a host** with **+** next to the Remote Hosts heading: a display name, the host name or IP (an alias from `~/.ssh/config` works too), an optional user and the SSH port (default 22).
- **Edit or delete** with the pencil that appears when you hover a host. Delete asks for a second click.
- **Connect** by clicking a host. The terminal switches to `ssh` to that host. Other sessions keep running in the background: click a host again to go back to its session (or to reconnect if it ended). Hover a host with an open session and click **×** to close it.
- **Track commands on this host** (in the add/edit dialog, on by default) loads Vormux's shell integration over SSH so the heartbeat works there too; see below. Turn it off for switches, firewalls and other devices whose login isn't a bash or zsh shell, or the connection will close straight away.
- **Import** (the arrow next to **+**) reads `~/.ssh/config` (and the files it `Include`s) and lists its `Host` aliases, skipping wildcard entries and ones already in the sidebar. Tick the ones you want. An imported host connects by its alias, so ssh still applies the rest of its config; its status check goes to the alias's `HostName`.
- **Status badge**: every 5 seconds, and again as soon as Vormux comes to the front, it connects to each host's SSH port and reads the server's greeting (before any login). Green means sshd answered, amber means the port is open but it isn't answering as SSH, red means no answer (hover for the reason and the SSH version), grey means not checked yet. A ring around the badge means you have a session open to that host. If the host name is an alias that doesn't resolve by itself, set **Status check → Check address** in the host dialog.

Connecting runs the system `ssh` command, so everything in `~/.ssh/config` (aliases, `ProxyJump`, keys, the SSH agent, `known_hosts`) works the same as in Terminal.app. Password and host-key prompts appear in the terminal.

Hosts are saved to `hosts.json` in the app data folder. On macOS that is:

```
~/Library/Application Support/com.valorops.racktty/hosts.json
```

The file is plain JSON; you can back it up or copy it to another Mac. Vormux stores no passwords or keys.

## The heartbeat line

A thin line along the top of the terminal shows whether the session is doing something:

| Line | Meaning |
| --- | --- |
| dim grey, or none | at the prompt, nothing running |
| green pulse | output is arriving right now |
| green | a command is running and went quiet only briefly |
| amber | a command has printed nothing for 5 seconds |
| red | a command has printed nothing for 30 seconds; it may be stuck |
| breathing violet | a password prompt is waiting for you |

Hover the line for the reason (for example "no output for 42s"). Try `sleep 60` to see it go green, amber, then red.

### On every host in the sidebar

Each host with an open session shows the same heartbeat as a light around its box in the sidebar, so you can start a long job on one host, move to another, and still see it: a light runs around the box while output flows, and the box turns amber, red or violet like the line. When a background session gets stuck, asks for a password, or finishes a command that ran 10 seconds or more, its host floats to the top of the sidebar until you open it. If Vormux isn't the app in front, macOS also shows a notification (allow it the first time macOS asks).

Amber and red need to know when a command starts and ends. For the local shell Vormux gets that from zsh: it starts zsh with `ZDOTDIR` pointing at a small shim (`src-tauri/shell-integration/zsh/.zshenv`) that loads your own startup files and adds OSC 133 prompt markers. Nothing in your home folder changes. Password prompts are detected from the terminal's echo setting, so they also work for `ssh` and `sudo`.

For SSH sessions to hosts with **Track commands on this host** on, Vormux asks `ssh` to run a short bootstrap instead of the bare login shell. It writes the zsh shim, or a bash equivalent (`src-tauri/shell-integration/bash/rc`), to a temporary folder on the host, starts your login shell with it, and the shell deletes the folder as soon as it has read the file. Nothing is installed on the host and your dotfiles aren't touched. Other shells (fish, sh, csh) get a plain login. Inside SSH a password prompt is recognized from the text before the cursor ("Password:", "[sudo] password for ..."), and interactive programs started from the remote shell (a nested `ssh`, `psql`, `tail -f`, `docker exec -it`...) only react to output, so an idle one isn't shown as stuck. If you already use a bash DEBUG trap (bash-preexec, starship, atuin), the bash hooks stay off.

In other shells, sessions without integration, and full-screen programs like `vim` or `htop`, the line only reacts to output and never turns amber or red. The pulse respects the macOS "Reduce motion" setting.

To turn the shell integration off everywhere (local and SSH), start Vormux with `VORMUX_SHELL_INTEGRATION=0` in its environment, for example:

```bash
VORMUX_SHELL_INTEGRATION=0 npm run tauri dev
VORMUX_SHELL_INTEGRATION=0 /Applications/Vormux.app/Contents/MacOS/vormux
```

zsh then starts with your normal startup files only, and the line falls back to reacting to output.

## Look

Vormux aims for a quiet, native Mac look: a frosted sidebar (macOS vibrancy), a title bar over the terminal showing what's running and where, soft charcoal colors and Apple's system colors. The heartbeat line and the host glow are meant to be the only bright color on screen. The frosted sidebar needs the window to be transparent, which Tauri enables through `macOSPrivateApi`. That's fine for a direct download but not allowed in the Mac App Store.

## Finder and Get Info

Hover a pane's title bar for two more buttons. The folder button opens the shell's current folder in Finder. The **i** button opens Finder's Get Info window for that folder; the first time, macOS asks whether Vormux may control Finder. On a remote host's pane there's no Finder button, and **i** shows the host's address, user, port, connection and status. Right-clicking a workspace in the sidebar offers **Show in Finder** and **Get Info** too.

## Settings

The gear at the top right of the sidebar (or **⌘,**) opens Settings in its own window, so you can move it aside and watch themes and fonts change live in the main window (Esc or ⌘W closes it):

- **Appearance:** 21 themes (Vormux Charcoal, Dracula, Nord, Catppuccin Latte/Frappé/Macchiato/Mocha, Tokyo Night, Gruvbox Dark/Light, Solarized Dark/Light, One Dark, Rosé Pine/Moon/Dawn, and Vormux's own Midnight Hairline, Ember Den, Indigo Grid, Void Emerald and Paper Mono), following macOS light and dark with a theme for each, importing iTerm2 (`.itermcolors`) and Ghostty theme files, accent color and sidebar frost.
- **Terminal:** font, size, line height, cursor, scrollback, copy on select, Option as Meta.
- **Heartbeat:** when the line turns amber and red, the sidebar glow, and which events need you.
- **Remote Hosts:** default user and command tracking for new hosts, import from `~/.ssh/config`.
- **Workspaces:** reopen where you left off, and whether new shells start at home or in the current folder.
- **Shortcuts:** click a shortcut and press the new keys to change it. Esc cancels, Delete removes it, Reset brings the default back. A shortcut needs ⌘ or ⌃, and one that's already taken is refused.
- **About:** version, Report an Issue.

Theme palettes are MIT licensed; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## Command palette and sticky notes

**⌘K** opens the command palette: type a few letters to jump to a host or workspace, switch theme, open a Settings page, or run any action (splits, drawers, tools, Keep Awake). Arrow keys and Return pick; Esc closes.

Right-click a host or workspace and choose **Add Note…** to pin a sticky note to it ("UPS on circuit B"). Its first line shows under the entry in the sidebar and in the pane's title bar; click it to read or edit. Each note has its own color: pick one of the eight swatches under the text, or any other color from the rainbow dot. Notes are kept on this Mac only and are searched by the palette.

## Panes

Right-click any entry in the sidebar to open it in a **split right**, a **split down** or a **floating pane**. Each pane shows a whole session: its own title bar (what's running and where), its own heartbeat line along the bottom of that bar, and its own ⌘B/⌘\\ drawers. Clicking a sidebar entry opens it in the pane you last clicked or typed in, or jumps to it if it's already on screen.

- ⌘D opens a new local shell in a split to the right; ⌘⇧D opens one below.
- Drag a divider to resize a split.
- Move a floating pane by its title bar and resize it from its bottom-right corner.
- Hover a title bar for buttons to split, float or dock, and close the pane. Closing a pane leaves its session running in the background; **End Session** in the right-click menu (or the sidebar's ×) ends it.

## Find, drawers and tools

| Keys | What it does |
| --- | --- |
| ⌘F | Find in the focused terminal's scrollback. Enter goes to the next older match, Shift+Enter to the next newer one, Esc closes. |
| ⌘B | Bottom drawer: a second terminal under the main one. Press again inside it to close it. |
| ⌘\\ | Right drawer. |
| ⌘⌥1 to ⌘⌥9 | Open or hide a tool float. |
| ⌘J | Scratch shell: a throwaway local shell in a float, opened in the folder your current terminal is in. Closing it (⌘J again, ×, or `exit`) ends it. Handy for a quick `git pull` while the main shell is busy. |

Drawers belong to the host you're on, keep running while closed, and have their own heartbeat line. By default a drawer is a shell on this Mac. In the host dialog, **Drawers** sets what each drawer runs for that host (for example `journalctl -f` on the host in the bottom drawer, `htop` on the right), and whether it opens when you connect. Typing `exit` in a drawer closes it.

**Rack view** (⇧⌘R, the rack icon in the sidebar footer, or "Rack view" in the ⌘K palette) lays every open session out as a tile on one board. The tiles hold the real terminals, so you can click one and type, and each tile glows with its heartbeat like its sidebar entry, which makes a stuck or waiting session easy to spot among many. Drag a tile by its title to move it and by its corner to resize it; scroll outside a terminal or drag the background to pan; pinch or ⌘-scroll to zoom, or use the − / + / **Fit All** buttons. Picking a host or workspace in the sidebar adds it to the board. Double-click a tile's title, or press **Back to Panes**, to return to your panes exactly as you left them. Where each tile sits, its size and the zoom are remembered. Two limits: drawers aren't shown on the board, and selecting text with the mouse is only exact at 100% zoom.

**Tools** (the grid icon in the sidebar footer) are named commands that open in a floating terminal over the current session, on this Mac or on the host you're looking at. Hiding a float leaves it running, so it's ready the next time you press its key. Vormux starts with `top` (⌘⌥1) and `df -h` (⌘⌥2) as examples.

**Awake** (the cup icon in the sidebar footer) keeps the Mac from idle-sleeping: off, on while Vormux is open, or only while a command is running in any session. It uses macOS's `caffeinate` and lets go when Vormux quits. Closing a laptop lid still sleeps it.

## Tests

```bash
cd src-tauri && cargo test   # Rust unit tests (probe, ssh command line, shell integration)
npm test                     # heartbeat, command classification and palette search tests
npx tsc --noEmit             # frontend type check
node tests/e2e/run.cjs       # UI checks in Chromium against a fake backend (needs Playwright)
```

## Layout

```
index.html, src/     frontend (TypeScript, Vite)
  main.ts            workspaces in panes, drawers, tool floats, hotkeys
  panes.ts           pane view, split tree, floating panes
  menu.ts            right-click menu
  find.ts            find in scrollback
  awake.ts           Keep Awake control
  tools.ts           tool floats: list and dialog
  importer.ts        import hosts from ~/.ssh/config
  session.ts         one terminal + PTY + heartbeat per session
  attention.ts       needs-you hoisting and notifications
  sidebar.ts         host list, add/edit/delete dialog
  status.ts          reachability badges
  commands.ts        command state from OSC 133 markers
  beat.ts            heartbeat state machine
  heartbeat.ts       per-session heartbeat, draws the line
  interactive.ts     which command lines are interactive programs
tests/               frontend unit tests (node --test)
  e2e/               UI checks with a fake Tauri backend
src-tauri/           Rust backend (Tauri app, PTY handling)
  src/lib.rs         app setup and commands
  src/pty.rs         local shell or ssh on a PTY
  src/hosts.rs       hosts.json load/save
  src/probe.rs       reachability probe and SSH greeting
  src/ssh_config.rs  reads ~/.ssh/config for the import
  src/keep_awake.rs  caffeinate power assertion
  src/shell_integration.rs  zsh shim setup, SSH bootstrap
  shell-integration/ zsh and bash OSC 133 hooks
  tauri.conf.json    window and bundle config
```

## License

MIT, see [LICENSE](LICENSE).
