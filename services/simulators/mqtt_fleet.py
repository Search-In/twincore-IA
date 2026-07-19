#!/usr/bin/env python3
"""Compose-profile MQTT sensor fleet (SIMULATED-stamped) — §4.2 simulators.
demo-lite runs simulators in-process (TS) per ADR-0002; this fleet publishes the
same deterministic signals onto Mosquitto for the full-stack profile.
"""
import json, math, os, time
try:
    import paho.mqtt.client as mqtt
except ImportError:
    raise SystemExit("pip install paho-mqtt (compose profile installs automatically)")

HOST = os.environ.get("MQTT_HOST", "localhost")
SEED = os.environ.get("TWINCORE_SEED", "sagarpur-2026")

def tide(t):  # mirrors packages/shared/src/seed/signals.ts semidiurnal model
    hr = t / 3600.0
    return round(2.6 + 1.15 * math.sin(2 * math.pi / 12.42 * hr) + 0.45 * math.sin(2 * math.pi / 12.0 * hr + 1.1), 3)

def main():
    c = mqtt.Client()
    c.connect(HOST, 1883 if HOST == "localhost" else 8883, 60)
    while True:
        now = time.time()
        for station in ("t1", "t2"):
            c.publish(f"sagarpur/tide/{station}", json.dumps({
                "level_m": tide(now), "station_id": station,
                "ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now)),
                "data_mode": "SIMULATED", "source_id": f"sim://mqtt/{station}",
            }))
        time.sleep(5)

if __name__ == "__main__":
    main()
