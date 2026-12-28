#!/usr/bin/env python3
# display-first-load.py: a display's first load, measured on the display device itself in headless Chromium through
# the DevTools protocol on a pipe, with the CPU slowed if asked (docs/perf.md, "A display's first load").

# Python, not Bun: it runs on the display, a Debian mini PC or a Raspberry Pi, which has Python and Chromium and not
# Bun. Usage: display-first-load.py <display URL> <CPU slowdown> <runs>, as root (it passes --no-sandbox). Each run
# starts a fresh profile, so a cold cache; opens the URL; and waits until the pairing code shows, so point it at a
# display page that isn't paired. Prints each run's milliseconds and the medians as JSON.

import fcntl
import json
import os
import shutil
import statistics
import subprocess
import sys
import tempfile
import time

URL, RATE, RUNS = sys.argv[1], float(sys.argv[2]), int(sys.argv[3])


def run_once() -> dict:
    profile = tempfile.mkdtemp(prefix="lantern-perf-")
    # Above any descriptor the child needs, so wiring 3 and 4 in the child can't overwrite one of them.
    def high(fd):
        moved = fcntl.fcntl(fd, fcntl.F_DUPFD, 10)
        os.close(fd)
        return moved

    cmd_read, cmd_write = map(high, os.pipe())
    out_read, out_write = map(high, os.pipe())

    def wire():
        # Chromium reads commands on 3 and writes answers on 4; dup2 makes both survive the exec.
        os.dup2(cmd_read, 3)
        os.dup2(out_write, 4)

    proc = subprocess.Popen(
        [
            "chromium", "--headless=new", "--no-sandbox", "--remote-debugging-pipe", "--disable-gpu",
            "--no-first-run", "--window-size=1920,1080", f"--user-data-dir={profile}", "about:blank",
        ],
        close_fds=False, preexec_fn=wire, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    os.close(cmd_read)
    os.close(out_write)
    buffer = b""
    counter = [0]

    def send(method, params=None, session=None):
        counter[0] += 1
        message = {"id": counter[0], "method": method, "params": params or {}}
        if session:
            message["sessionId"] = session
        os.write(cmd_write, json.dumps(message).encode() + b"\0")
        return counter[0]

    def receive(until, timeout=60):
        nonlocal buffer
        deadline = time.time() + timeout
        while time.time() < deadline:
            while b"\0" in buffer:
                raw, buffer = buffer.split(b"\0", 1)
                message = json.loads(raw)
                if until(message):
                    return message
            buffer += os.read(out_read, 1 << 20)
        raise TimeoutError

    try:
        ident = send("Target.createTarget", {"url": "about:blank"})
        target = receive(lambda m: m.get("id") == ident)
        ident = send("Target.attachToTarget", {"targetId": target["result"]["targetId"], "flatten": True})
        session = receive(lambda m: m.get("id") == ident)["result"]["sessionId"]
        for method, params in [
            ("Emulation.setCPUThrottlingRate", {"rate": RATE}),
            ("Network.enable", {}),
            ("Network.setCacheDisabled", {"cacheDisabled": True}),
            ("Page.enable", {}),
        ]:
            ident = send(method, params, session)
            receive(lambda m, i=ident: m.get("id") == i)
        started = time.time()
        send("Page.navigate", {"url": URL}, session)
        receive(lambda m: m.get("method") == "Page.loadEventFired", 60)
        # Usable: the pairing code is on screen, which needs the page's script and its first request.
        while time.time() - started < 60:
            ident = send("Runtime.evaluate", {
                "expression": "[...document.querySelectorAll('.font-mono')].some((node) => /^[A-HJ-KM-NP-Z2-9]{6}$/.test(node.textContent.trim()))", "returnByValue": True,
            }, session)
            if receive(lambda m, i=ident: m.get("id") == i)["result"]["result"].get("value"):
                break
            time.sleep(0.05)
        ident = send("Runtime.evaluate", {
            "expression": "JSON.stringify({nav: performance.getEntriesByType('navigation')[0].toJSON(), "
            "paint: Object.fromEntries(performance.getEntriesByType('paint').map((p) => [p.name, p.startTime])), "
            "now: performance.now()})",
            "returnByValue": True,
        }, session)
        timing = json.loads(receive(lambda m, i=ident: m.get("id") == i)["result"]["result"]["value"])
        return {
            "responseEnd": round(timing["nav"]["responseEnd"]),
            "firstContentfulPaint": round(timing["paint"].get("first-contentful-paint", -1)),
            "load": round(timing["nav"]["loadEventEnd"]),
            "codeShown": round(timing["now"]),
        }
    finally:
        proc.kill()
        proc.wait()
        os.close(cmd_write)
        os.close(out_read)
        shutil.rmtree(profile, ignore_errors=True)


results = [run_once() for _ in range(RUNS)]
print(json.dumps({
    "runs": results,
    "median": {key: statistics.median(run[key] for run in results) for key in results[0]},
}))
