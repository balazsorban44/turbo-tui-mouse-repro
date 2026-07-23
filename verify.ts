/**
 * Headless-ish proof that turbo's TUI leaves mouse reporting enabled when it
 * dies without running its exit handler.
 *
 * Runs on a real terminal (no deps, no pty library): it launches the TUI on
 * this terminal, hard-kills the turbo process (skipping the exit handler, like
 * a crash / OOM / force-kill), then asks the terminal itself whether mouse
 * reporting (DEC private mode 1003) is still set using a DECRQM query. A real,
 * cleaned-up exit would answer "reset"; the bug leaves it "set".
 *
 * Node runs TypeScript natively (v22.6+ with --experimental-strip-types,
 * v23.6+/v25 with no flag), so: `node verify.ts`
 */
import { spawn } from "node:child_process";
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const TURBO = "./node_modules/.bin/turbo";
const BOOT_MS = 4000;

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error(
    "verify.ts must run in a real terminal (it needs a tty to reproduce the TUI and query its state).",
  );
  process.exit(2);
}

/** Every descendant pid of `root`, deepest first, via one `ps` snapshot. */
function descendants(root: number): number[] {
  const out = execFileSync("ps", ["-Ao", "pid=,ppid="], { encoding: "utf8" });
  const children = new Map<number, number[]>();
  for (const line of out.split("\n")) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (!pid) continue;
    (children.get(ppid) ?? children.set(ppid, []).get(ppid)!).push(pid);
  }
  const acc: number[] = [];
  const walk = (p: number) => {
    for (const c of children.get(p) ?? []) {
      walk(c);
      acc.push(c);
    }
  };
  walk(root);
  return acc;
}

/** Ask the terminal if a DEC private mode is set: DECRQM -> DECRPM. */
function queryMode(mode: number): Promise<boolean | null> {
  return new Promise((resolve) => {
    let buf = "";
    const reply = new RegExp(`\\x1b\\[\\?${mode};(\\d)\\$y`);
    const finish = (v: boolean | null) => {
      clearTimeout(timer);
      process.stdin.off("data", onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      resolve(v);
    };
    const onData = (d: Buffer) => {
      buf += d.toString("latin1");
      const m = buf.match(reply);
      // DECRPM value 1 = set, 3 = permanently set
      if (m) finish(m[1] === "1" || m[1] === "3");
    };
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on("data", onData);
    const timer = setTimeout(() => finish(null), 1000);
    process.stdout.write(`\x1b[?${mode}$p`);
  });
}

const child = spawn(TURBO, ["run", "dev"], { stdio: "inherit" });
await sleep(BOOT_MS); // let the TUI boot and enable mouse reporting

// Hard-kill turbo and its whole subtree: SIGKILL can't be caught, so turbo's
// terminal-restore handler never runs. Scoped to our own spawn, no collateral.
for (const pid of descendants(child.pid!)) {
  try {
    process.kill(pid, "SIGKILL");
  } catch {}
}
child.kill("SIGKILL");
await sleep(500);

const stillEnabled = await queryMode(1003);

// Always hand the terminal back in a sane state.
process.stdout.write(
  "\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1015l\x1b[?1049l\x1b[?25h",
);

if (stillEnabled === null) {
  console.log(
    "\ncould not read the terminal's mode state (no DECRPM reply). Try a terminal that supports DECRQM.",
  );
  process.exit(3);
}
console.log(
  `\nmouse reporting (mode 1003) still enabled after hard-kill: ${stillEnabled}`,
);
console.log(
  stillEnabled
    ? "REPRODUCED: turbo left the terminal in mouse-reporting mode."
    : "not reproduced: the terminal was restored.",
);
process.exit(stillEnabled ? 1 : 0);
