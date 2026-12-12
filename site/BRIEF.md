# vormux.app brief

Written from Dillan's ask (Dec 12, 2026): a marketing site for vormux.app, black with red accents like the icon, taking its look and motion cues from nodeterm.dev (ideas only, Nodeterm is BUSL) and the getdesign catalog (Raycast's dark, hairline, product-as-hero system). Everything else below is self-authored.

## What and for whom

Vormux is a host-first terminal for sysadmins, netadmins and MSP techs on macOS and Windows. The visitor runs commands on many machines a day and loses track of which one is busy.

## Belief by the end

"I'd see the stuck job without going looking for it."

## The one action

**Download** (one label everywhere). It goes to the download section, which is honest about the state of things: 0.1.0, macOS builds from source, Windows installers from GitHub Actions, nothing code-signed yet.

## Journey

1. Recognition: a real Vormux window with four hosts working, one glowing red.
2. Tension: the job that hangs is never the one you are watching.
3. Turn (peak): the heartbeat. A working sidebar you can poke, and the discovery that this page has been keeping a heartbeat on you.
4. Substance: rack view, then the everyday tools (palette, notes, panes, kept sessions, themes).
5. Trust: nothing installed on your hosts, no passwords stored, no telemetry.
6. Commitment: download and build steps, held still at the end.

## Feeling curve

| Section | Feeling | Cause |
| --- | --- | --- |
| Hero | Recognition | the real app, one host red among green |
| Heartbeat | Surprise, then control | click a host and watch it age green to amber to red; the line under the nav has been doing the same to you |
| Rack | Overview, calm | one board, every session, zooming to fill the screen |
| Tools | Competence | short, specific features with real screenshots |
| Trust | Relief | plain facts about what does not happen on your hosts |
| Download | Readiness | the commands, copyable, and an honest status |

Peak: the heartbeat section. Tell-someone sentence: "Stop scrolling on vormux.app and the line at the top turns amber, then red, like a stuck command."

## Grammar

Live surface. The product is the argument: the hero is the app already running, the heartbeat demo runs the app's real thresholds (5 s quiet, 30 s stuck) on labelled sample hosts, and the close is real commands you can copy. Filmic one-shot lost because the page is an inventory of tools, not one linear claim; gallery lost because the heartbeat must be felt, not browsed; the others do not fit a software product.

## Signature move

The page heartbeat: a 2 px line under the nav that behaves like the Vormux heartbeat line, with the visitor as the session. Scrolling is output (green pulse), 5 s still turns it amber, 30 s red, and a readout says "quiet 12s". The heartbeat section names it and shows its live state.

## Assets

Real screenshots of the Vormux frontend, taken with `site/tools/shots.cjs` against a demo backend with invented hosts and RFC 5737 documentation addresses (192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24). The icon from `src-tauri/icons`. Geist and Geist Mono, self-hosted (OFL).

## Palette

Warm near-black (#0b0909), red #ff2d37 from the icon as the only brand accent. Green, amber and violet appear only as heartbeat states inside the product and the demo.
