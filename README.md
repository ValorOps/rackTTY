# rackTTY

A host-first terminal for sysadmins and MSP techs. Built with Tauri 2 (Rust backend), a vanilla TypeScript + Vite frontend, xterm.js for rendering and portable-pty for the pseudo-terminal.

Status: early development (Milestone 1, local shell in a window). macOS first, Windows next.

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

## Layout

```
index.html, src/     frontend (TypeScript, Vite)
src-tauri/           Rust backend (Tauri app, PTY handling)
  src/lib.rs         app setup
  tauri.conf.json    window and bundle config
```

## License

MIT, see [LICENSE](LICENSE).
