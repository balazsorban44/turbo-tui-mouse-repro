# turbo TUI leaves mouse reporting enabled on abnormal exit

Minimal reproduction for https://github.com/vercel/turborepo/issues/9304.

The `ui: "tui"` renderer enables terminal mouse reporting on boot
(`CSI ?1000h ?1002h ?1003h ?1006h ?1015h`) but only emits the matching
disable sequences from its exit handler. If the turbo process dies without
that handler running (SIGKILL, a panic, or being force-killed by a parent
process manager during teardown), mouse reporting is left on. Every
subsequent mouse move then prints raw SGR reports (`35;<col>;<row>M ...`)
into the shell.

## Reproduce interactively

```bash
npm install
npm run dev            # TUI starts, mouse reporting now enabled
# in another pane, kill it without a clean signal:
pkill -9 -f '@turbo/.*/bin/turbo'
# now move the mouse over the first terminal -> garbage escape codes
```

Recover the terminal with `reset` (or `printf '\e[?1000l\e[?1002l\e[?1003l\e[?1006l'`).

## Reproduce with a script

`verify.ts` automates the check. It launches the TUI on the current terminal,
hard-kills turbo's whole subtree (SIGKILL skips the exit handler, like a crash
or OOM), then asks the terminal itself whether mouse reporting is still on via
a DECRQM query (`CSI ? 1003 $ p`). No dependencies and no pty library: Node
runs the TypeScript directly, and a real terminal already provides the tty.

```bash
npm install
node verify.ts            # Node v23.6+/v25; on v22.6+ use --experimental-strip-types
```

```
mouse reporting (mode 1003) still enabled after hard-kill: true
REPRODUCED: turbo left the terminal in mouse-reporting mode.
```

Exit code 1 = reproduced, 0 = terminal was restored, 2 = not run in a real
terminal. It restores the terminal before exiting either way.

## Notes

- Graceful exits (SIGINT, SIGTERM) and turbo aborting on its own because a
  task failed all restore the terminal correctly. The leak is specific to
  exits that skip the handler.
- `ui: "stream"` avoids it entirely, since stream mode never enables mouse
  reporting.
