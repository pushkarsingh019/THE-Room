# Runs a script in Blender, and does not wait for ever. Now and then the graphics chip never answers (somebody else's
# work made it start again, say), and Blender would wait for it until the end of time, with everyone else on this Mac
# waiting behind it. When it says that the chip gave up, or has begun and then neither says nor does anything for a
# minute and a half, it is stopped and tried again. After two such times the processor does the work: that takes longer, but it
# always gets there. (Every script that is run this way understands the word `cpu`.)
#
#   python3 art/watched.py <log> art/empty.py -- <assets> <work folder> full wall light=sideA,sideB
import os
import signal
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))


def blender(log, script, *say):
    """Its words go in the file `log`, and come back when it is done."""
    for ends in signal.SIGTERM, signal.SIGHUP:
        signal.signal(ends, lambda *_: sys.exit(1))  # (whoever stops this, or closes its window, stops its Blender too)
    for go in range(4):
        with open(log, "w") as f:
            p = subprocess.Popen(["bash", os.path.join(HERE, "blender.sh"), script, "--", *say, *(["cpu"] if go > 1 else [])], stdout=f, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            did, since = 0, time.monotonic()  # (which stands still while this Mac sleeps)
            while p.poll() is None and not gave_up(log):
                time.sleep(3)
                # (as long as it has done nothing at all it is waiting for its turn. While the chip works Blender itself does
                # little, but looks how far it is; when the chip is gone it does next to nothing)
                now = worked(p.pid) + os.path.getsize(log)
                if now > did + 0.3 or now < 1:
                    did, since = now, time.monotonic()
                if time.monotonic() - since > 90:
                    break
            if p.poll() is not None and not gave_up(log):
                break
            if go < 3:
                os.replace(log, log + ".stuck")
            print("the graphics chip did not answer:", ("again", "now without it", "once more", "given up")[go], flush=True)
        finally:
            if p.poll() is None:
                try:
                    os.killpg(p.pid, signal.SIGKILL)
                except PermissionError:  # (it has just ended by itself)
                    pass
                p.wait()
    return open(log, errors="replace").read()


def worked(group):
    """How many seconds of the processor a program and what it started have had."""
    lines = subprocess.run(["ps", "-axo", "pgid=,time="], capture_output=True, text=True).stdout.splitlines()
    times = [t.split(":") for its, t in map(str.split, lines) if int(its) == group]
    return sum(float(p) * 60**i for t in times for i, p in enumerate(reversed(t)))


def gave_up(log):
    return "Command buffer not completed" in open(log, errors="replace").read()


if __name__ == "__main__":
    log, script, _, *say = sys.argv[1:]
    said = blender(log, script, *say)
    print(said[-1500:])
    sys.exit(0 if " DONE" in said[-3000:] else 1)
