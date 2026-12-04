
"""
ESA Edge AI - Bench Dataset Collector
Collects actual ESP32 telemetry through FastAPI.

IMPORTANT:
bench_no_motor is a sensor-validation label, NOT a
normal-running-motor or machine-fault training label.
"""

import csv
import json
import time
import urllib.request
from datetime import datetime
from pathlib import Path

API_URL = "http://127.0.0.1:8000/api/sensor-data"

OUTPUT_DIR = Path(__file__).parent / "datasets"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

duration_seconds = 300
sample_interval = 2

filename = (
    "bench_no_motor_"
    + datetime.now().strftime("%Y%m%d_%H%M%S")
    + ".csv"
)
output_file = OUTPUT_DIR / filename

FIELDS = [
    "collected_at",
    "api_timestamp",
    "machine_id",
    "source",
    "operating_condition",
    "label",
    "label_id",
    "hardware_connection_status",
    "is_stale",
    "temperature",
    "humidity",
    "current",
    "rpm",
    "accel_x",
    "accel_y",
    "accel_z",
    "accel_magnitude",
    "vibration",
    "vibration_digital",
]

def get_telemetry():
    request = urllib.request.Request(
        API_URL,
        headers={"Accept": "application/json"}
    )

    with urllib.request.urlopen(request, timeout=5) as response:
        return json.loads(response.read().decode("utf-8"))


def main():
    print("ESA Edge AI - Bench Dataset Collection")
    print("---------------------------------------")
    print("Condition: BENCH - MOTOR NOT AVAILABLE")
    print(f"Duration: {duration_seconds} seconds")
    print(f"Output: {output_file}")
    print()

    saved = 0
    skipped = 0
    start = time.monotonic()

    with output_file.open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=FIELDS)
        writer.writeheader()

        try:
            while time.monotonic() - start < duration_seconds:
                try:
                    data = get_telemetry()

                    if (
                        data.get("source") != "hardware"
                        or data.get("hardware_connection_status") != "Connected"
                        or data.get("is_stale") is not False
                    ):
                        skipped += 1
                        print("[SKIP] Hardware data unavailable or stale")
                    else:
                        row = {
                            "collected_at": datetime.now().astimezone().isoformat(),
                            "api_timestamp": data.get("timestamp"),
                            "machine_id": data.get("machine_id"),
                            "source": data.get("source"),
                            "operating_condition": "bench_no_motor",
                            "label": "bench_no_motor",
                            "label_id": -1,
                            "hardware_connection_status": data.get(
                                "hardware_connection_status"
                            ),
                            "is_stale": data.get("is_stale"),
                        }

                        for field in FIELDS:
                            if field not in row:
                                row[field] = data.get(field)

                        writer.writerow(row)
                        file.flush()
                        saved += 1

                        print(
                            f"[SAVED {saved}] "
                            f"Temp={row['temperature']} C | "
                            f"Current={row['current']} A | "
                            f"RPM={row['rpm']} | "
                            f"Vibration={row['vibration']}"
                        )

                except Exception as error:
                    skipped += 1
                    print(f"[ERROR] Could not collect telemetry: {error}")

                time.sleep(sample_interval)

        except KeyboardInterrupt:
            print("\n[STOP] Collection interrupted by user.")

    print("\nCollection finished.")
    print(f"Saved rows: {saved}")
    print(f"Skipped samples: {skipped}")
    print(f"CSV file: {output_file}")


if __name__ == "__main__":
    main()
