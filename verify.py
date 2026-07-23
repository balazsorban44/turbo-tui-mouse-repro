#!/usr/bin/env python3
"""Headless proof: turbo's TUI enables mouse reporting and does not restore it
when the process dies without running its exit handler (SIGKILL / panic).
Requires a real window size on the pty, otherwise turbo falls back to stream mode.
Run: npm install && python3 verify.py"""
import os, pty, time, select, signal, re, struct, fcntl, termios, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
ENABLE = rb"\x1b\[\?100[0236]h"
def real_turbo(pgid):
    out = subprocess.run(["ps","-o","pid,args","--no-headers","-g",str(pgid)],
                         capture_output=True, text=True).stdout
    for l in out.splitlines():
        if "@turbo/" in l and "/bin/turbo" in l:
            return int(l.split()[0])

pid, fd = pty.fork()
if pid == 0:
    os.environ["TERM"] = "xterm-256color"
    os.chdir(HERE)
    os.execvp("./node_modules/.bin/turbo", ["turbo", "run", "dev"])
    os._exit(127)
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 120, 0, 0))
buf = b""
def drain(t):
    global buf; e = time.time() + t
    while time.time() < e:
        r, _, _ = select.select([fd], [], [], 0.2)
        if r:
            try: buf += os.read(fd, 65536)
            except OSError: return
drain(4.0)
enabled = bool(re.search(b"\x1b\\[\\?1003h", buf))
rt = real_turbo(os.getpgid(pid))
os.kill(rt, signal.SIGKILL)          # hard crash: no exit handler runs
drain(2.0)
try: os.kill(pid, signal.SIGKILL)
except: pass
restored = b"\x1b[?1003l" in buf
print(f"turbo {open(os.path.join(HERE,'node_modules/turbo/package.json')).read().split(chr(34)+'version'+chr(34)+':')[1].split(chr(34))[1]}")
print(f"mouse reporting enabled on boot : {enabled}")
print(f"mouse reporting restored on kill: {restored}   <-- False = terminal left broken")
