# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["pyntcore==2026.2.2"]
# ///
"""Run from studio with uv run systemcore/simulate.py after building the service and web app."""
import math
import os
from pathlib import Path
import subprocess
import time

import ntcore
import wpiutil

root = Path("build/simulation")
internal = root / "logs"
usb = root / "usb"
for directory in (internal, usb):
    directory.mkdir(parents=True, exist_ok=True)


def sample(path, speed):
    if path.exists():
        return
    log = wpiutil.DataLogWriter(str(path))
    entry = log.start("/Drive/Speed", "double", "", 1)
    for i in range(1000):
        log.appendDouble(entry, speed * math.sin(i / 100), 20_000 * (i + 1))
    log.stop()


def server(name, port):
    instance = ntcore.NetworkTableInstance.create()
    instance.startServer(str(root / f"{name}.json"), "127.0.0.1", port + 1000, port)
    return instance


if not (root / "initialized").exists():
    sample(internal / "Drivetrain test.wpilog", 4)
    sample(internal / "WPILIB_20270315_143000_CAPH_Q12.wpilog", 2)
    sample(usb / "Intake tuning.wpilog", 1)
    (root / "initialized").touch()

diagnostics = server("diagnostics", 6810)
cpu = diagnostics.getDoubleTopic("/sys/cpu").publish()
robot = None
command = ["build/systemcore/studio", str(root / "studio.sqlite")]
env = dict(os.environ, SYSTEMCORE_LOGS=str(internal), SYSTEMCORE_USB=str(usb))
with (
    subprocess.Popen(command, env=env) as service,
    subprocess.Popen(command, env=dict(env, SYSTEMCORE_CLOUD="1")) as cloud,
):
    try:
        print("Studio at http://127.0.0.1:5819", flush=True)
        while service.poll() is None and cloud.poll() is None:
            stopped = (root / "stopped").exists()
            if robot is None and not stopped:
                robot = server("robot", 5810)
                speed = robot.getDoubleTopic("/Drive/Speed").publish()
                control = robot.getRawTopic("/DriverStation/ControlWord").publish("struct:ControlWord")
            elif robot is not None and stopped:
                # Release publishers before a new instance can reuse their native handles.
                speed.close()
                control.close()
                del speed, control
                robot.stopServer()
                ntcore.NetworkTableInstance.destroy(robot)
                robot = None
            if robot is not None:
                speed.set(3 * math.sin(time.monotonic()))
                enabled = (root / "enabled").exists()
                control.set((int(enabled) << 58).to_bytes(8, "little"))
            cpu.set(20 + math.sin(time.monotonic()))
            time.sleep(0.05)
    except KeyboardInterrupt:
        pass
    finally:
        service.terminate()
        cloud.terminate()
