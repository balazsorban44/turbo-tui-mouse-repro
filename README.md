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

## Reproduce headlessly

`verify.py` drives the TUI under a pty (with a real window size, otherwise
turbo falls back to stream mode), SIGKILLs the real turbo binary, and checks
whether the disable sequence was emitted:

```bash
npm install
python3 verify.py
```

```
turbo 2.10.6-canary.5
mouse reporting enabled on boot : True
mouse reporting restored on kill: False   <-- False = terminal left broken
```

## Notes

- Graceful exits (SIGINT, SIGTERM) and turbo aborting on its own because a
  task failed all restore the terminal correctly. The leak is specific to
  exits that skip the handler.
- `ui: "stream"` avoids it entirely, since stream mode never enables mouse
  reporting.
