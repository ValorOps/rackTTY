# rackTTY

A host-first terminal for sysadmins and MSP techs. Built with Tauri 2 (Rust backend), a vanilla TypeScript + Vite frontend, xterm.js for rendering and portable-pty for the pseudo-terminal.

Status: early development. Milestone 1 (local shell in a window), Milestone 2 (host sidebar with live status) and Milestone 3 (heartbeat line) are done. macOS first, Windows next.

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

The sidebar on the left lists **Local shell** and your saved hosts.

- **Add a host** with **+ Add host**: a display name, the host name or IP (an alias from `~/.ssh/config` works too), an optional user and the SSH port (default 22).
- **Edit or delete** with the pencil that appears when you hover a host. Delete asks for a second click.
- **Connect** by clicking a host. The terminal switches to `ssh` to that host and the previous session is closed. Click **Local shell** to go back.
- **Status badge**: every 5 seconds rackTTY opens a TCP connection to each host's SSH port. Green means it answered, red means it didn't (hover for the reason), grey means not checked yet.

Connecting runs the system `ssh` command, so everything in `~/.ssh/config` (aliases, `ProxyJump`, keys, the SSH agent, `known_hosts`) works the same as in Terminal.app. Password and host-key prompts appear in the terminal.

Hosts are saved to `hosts.json` in the app data folder. On macOS that is:

```
~/Library/Application Support/com.valorops.racktty/hosts.json
```

The file is plain JSON; you can back it up or copy it to another Mac. rackTTY stores no passwords or keys.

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

Amber and red need to know when a command starts and ends. For the local shell rackTTY gets that from zsh: it starts zsh with `ZDOTDIR` pointing at a small shim (`src-tauri/shell-integration/zsh/.zshenv`) that loads your own startup files and adds OSC 133 prompt markers. Nothing in your home folder changes. Password prompts are detected from the terminal's echo setting, so they also work for `ssh` and `sudo`. In `ssh` sessions, other shells, and full-screen programs like `vim` or `htop`, the line only reacts to output and never turns amber or red. The pulse respects the macOS "Reduce motion" setting.

To turn the zsh integration off, start rackTTY with `RACKTTY_SHELL_INTEGRATION=0` in its environment, for example:

```bash
RACKTTY_SHELL_INTEGRATION=0 npm run tauri dev
RACKTTY_SHELL_INTEGRATION=0 /Applications/rackTTY.app/Contents/MacOS/racktty
```

zsh then starts with your normal startup files only, and the line falls back to reacting to output.

## Tests

```bash
cd src-tauri && cargo test   # Rust unit tests (probe, ssh command line, shell integration)
npm test                     # heartbeat state machine tests
npx tsc --noEmit             # frontend type check
```

## Layout

```
index.html, src/     frontend (TypeScript, Vite)
  main.ts            terminal and session switching
  sidebar.ts         host list, add/edit/delete dialog
  status.ts          reachability badges
  commands.ts        command state from OSC 133 markers
  beat.ts            heartbeat state machine
  heartbeat.ts       draws the heartbeat line
tests/               frontend unit tests (node --test)
src-tauri/           Rust backend (Tauri app, PTY handling)
  src/lib.rs         app setup and commands
  src/pty.rs         local shell or ssh on a PTY
  src/hosts.rs       hosts.json load/save
  src/probe.rs       TCP reachability probe
  src/shell_integration.rs  zsh ZDOTDIR shim setup
  shell-integration/ zsh shim with OSC 133 hooks
  tauri.conf.json    window and bundle config
```

## License

MIT, see [LICENSE](LICENSE).
