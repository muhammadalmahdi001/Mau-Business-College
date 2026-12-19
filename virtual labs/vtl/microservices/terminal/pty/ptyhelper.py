#!/usr/bin/env python3
"""PTY bridge for the VTL terminal service (standard library only).

Node cannot allocate a pseudo-terminal without a native addon, so this tiny helper does it:

    ptyhelper.py [--cols N] [--rows N] -- command [args ...]

  stdin   bytes typed by the learner      -> written to the PTY master
  stdout  bytes the program printed       <- read from the PTY master
  stderr  helper events, one per line, prefixed "@vtl:" (foreground process changes, errors)
  fd 3    control channel from the service, one command per line:
            R <cols> <rows>   resize the terminal
            S <SIGNAME>       signal the foreground process group (INT, TERM, HUP, QUIT, KILL, STOP, CONT)
            K                 kill the whole session (SIGHUP then SIGKILL)

The helper exits with the child's exit status (128+N when the child died from signal N).
"""

import errno
import fcntl
import os
import pty
import select
import signal
import struct
import sys
import termios
import time

CTL_FD = 3
SIGNALS = {
    "INT": signal.SIGINT,
    "TERM": signal.SIGTERM,
    "HUP": signal.SIGHUP,
    "QUIT": signal.SIGQUIT,
    "KILL": signal.SIGKILL,
    "STOP": signal.SIGSTOP,
    "CONT": signal.SIGCONT,
    "TSTP": signal.SIGTSTP,
}


def event(msg):
    try:
        os.write(2, ("@vtl:" + msg + "\n").encode("utf-8", "replace"))
    except OSError:
        pass


def set_winsize(fd, cols, rows):
    cols = max(1, min(int(cols), 1000))
    rows = max(1, min(int(rows), 1000))
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))


def comm_of(pid):
    try:
        with open("/proc/%d/comm" % pid) as f:
            return f.read().strip()
    except OSError:
        return "?"


def parse_args(argv):
    cols, rows = 80, 24
    i = 1
    while i < len(argv):
        a = argv[i]
        if a == "--":
            return cols, rows, argv[i + 1 :]
        if a == "--cols":
            cols = int(argv[i + 1])
            i += 2
        elif a == "--rows":
            rows = int(argv[i + 1])
            i += 2
        else:
            break
    return cols, rows, argv[i:]


def main():
    cols, rows, cmd = parse_args(sys.argv)
    if not cmd:
        event("error no command given")
        return 2

    pid, master = pty.fork()
    if pid == 0:
        try:
            os.execvp(cmd[0], cmd)
        except OSError as e:
            os.write(2, ("exec failed: %s: %s\n" % (cmd[0], e)).encode())
            os._exit(127)

    try:
        set_winsize(master, cols, rows)
    except OSError:
        pass

    ctl_buf = b""
    ctl_open = True
    stdin_open = True
    last_fg = None
    last_fg_check = 0.0
    status = None
    out_fd = 1
    flags = fcntl.fcntl(master, fcntl.F_GETFL)
    fcntl.fcntl(master, fcntl.F_SETFL, flags | os.O_NONBLOCK)

    def kill_session():
        try:
            os.killpg(os.getpgid(pid), signal.SIGHUP)
        except OSError:
            pass
        time.sleep(0.15)
        try:
            os.killpg(os.getpgid(pid), signal.SIGKILL)
        except OSError:
            pass

    def handle_ctl(line):
        parts = line.strip().split()
        if not parts:
            return
        op = parts[0]
        if op == "R" and len(parts) == 3:
            try:
                set_winsize(master, parts[1], parts[2])
                os.killpg(os.getpgid(pid), signal.SIGWINCH)
            except (OSError, ValueError):
                pass
        elif op == "S" and len(parts) == 2 and parts[1] in SIGNALS:
            try:
                target = os.tcgetpgrp(master)
            except OSError:
                target = pid
            try:
                os.killpg(target, SIGNALS[parts[1]])
            except OSError:
                pass
        elif op == "K":
            kill_session()

    child_done = False
    while True:
        rlist = [master]
        if stdin_open:
            rlist.append(0)
        if ctl_open:
            rlist.append(CTL_FD)
        try:
            ready, _, _ = select.select(rlist, [], [], 0.5)
        except InterruptedError:
            continue
        except OSError:
            break

        for fd in ready:
            if fd == master:
                try:
                    data = os.read(master, 65536)
                except BlockingIOError:
                    continue
                except OSError as e:
                    if e.errno == errno.EIO:
                        data = b""
                    else:
                        raise
                if not data:
                    child_done = True
                    break
                view = memoryview(data)
                while len(view):
                    try:
                        n = os.write(out_fd, view)
                        view = view[n:]
                    except BlockingIOError:
                        select.select([], [out_fd], [], 1.0)
                    except BrokenPipeError:
                        kill_session()
                        return 1
            elif fd == 0:
                try:
                    data = os.read(0, 65536)
                except OSError:
                    data = b""
                if not data:
                    stdin_open = False
                    kill_session()
                    continue
                view = memoryview(data)
                while len(view):
                    try:
                        n = os.write(master, view)
                        view = view[n:]
                    except BlockingIOError:
                        select.select([], [master], [], 0.5)
                    except OSError:
                        view = view[len(view) :]
            elif fd == CTL_FD:
                try:
                    chunk = os.read(CTL_FD, 4096)
                except OSError:
                    chunk = b""
                if not chunk:
                    ctl_open = False
                    continue
                ctl_buf += chunk
                while b"\n" in ctl_buf:
                    line, ctl_buf = ctl_buf.split(b"\n", 1)
                    handle_ctl(line.decode("utf-8", "replace"))
        if child_done:
            break

        now = time.time()
        if now - last_fg_check > 0.5:
            last_fg_check = now
            try:
                fg = os.tcgetpgrp(master)
            except OSError:
                fg = None
            if fg != last_fg and fg is not None:
                last_fg = fg
                event("fg %d %s" % (fg, comm_of(fg)))
        try:
            wp, st = os.waitpid(pid, os.WNOHANG)
            if wp == pid:
                status = st
                # drain whatever is left in the PTY before leaving
                try:
                    while True:
                        data = os.read(master, 65536)
                        if not data:
                            break
                        os.write(out_fd, data)
                except OSError:
                    pass
                break
        except ChildProcessError:
            break

    if status is None:
        try:
            _, status = os.waitpid(pid, 0)
        except ChildProcessError:
            status = 0
    if os.WIFEXITED(status):
        code = os.WEXITSTATUS(status)
    elif os.WIFSIGNALED(status):
        code = 128 + os.WTERMSIG(status)
    else:
        code = 1
    event("exit %d" % code)
    return code


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
