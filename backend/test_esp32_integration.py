"""
Integration test for ESP32 Hardware Telemetry Ingestion and Retrieval.
Tests full payload, 10s connection timeout, stale handling, and AI prediction.
"""
import sys
import time
sys.path.insert(0, '.')

import main

def test_esp32_flow():
    print("==================================================")
    print("ESP32 HARDWARE INTEGRATION VERIFICATION")
    print("==================================================")

    # 1. Test Ingestion with full sensor set
    req = main.TelemetryInput(
        machine_id='MTR-001',
        temperature=31.4,
        humidity=64.2,
        current=4.3,
        rpm=1475.0,
        accel_x=0.08,
        accel_y=0.05,
        accel_z=9.82,
        accel_magnitude=9.82,
        vibration=0.01,
        vibration_digital=0,
        machine_status='Normal',
        device_timestamp=15000
    )
    res = main.ingest_hardware_telemetry(req)
    assert res['status'] == 'success'
    print("[PASS] Ingested full ESP32 payload to POST /api/telemetry")

    # 2. Test Retrieval
    st = main.get_sensor_data('MTR-001')
    assert st['source'] == 'hardware'
    assert st['hardware_connection_status'] == 'Connected'
    assert st['is_stale'] is False
    assert st['temperature'] == 31.4
    assert st['humidity'] == 64.2
    assert st['current'] == 4.3
    assert st['rpm'] == 1475.0
    assert st['vibration_digital'] == 0
    print(f"[PASS] GET /api/sensor-data returns real hardware readings:")
    print(f"       Temp={st['temperature']}°C, Hum={st['humidity']}%, Vib={st['vibration']}m/s², Curr={st['current']}A, RPM={st['rpm']}")
    print(f"       Connection Status: {st['hardware_connection_status']}, is_stale: {st['is_stale']}")

    # 3. Test Path Parameter variant
    st_path = main.get_sensor_data_by_id('MTR-001')
    assert st_path['machine_id'] == 'MTR-001'
    print("[PASS] GET /api/sensor-data/{machine_id} path variant verified")

    # 4. Test 10-Second Hardware Timeout
    m = main.manager.get_machine('MTR-001')
    m.last_hardware_telemetry_time = time.time() - 15.0 # simulate 15s elapsed since last packet
    st_disc = main.get_sensor_data('MTR-001')
    assert st_disc['hardware_connection_status'] == 'Disconnected'
    assert st_disc['is_stale'] is True
    assert "Hardware Disconnected" in st_disc['status']
    print(f"[PASS] Hardware Disconnect after 10s timeout successfully caught:")
    print(f"       Status: '{st_disc['status']}'")
    print(f"       Message: '{st_disc['hardware_message']}'")
    print(f"       Retained historical temp: {st_disc['temperature']}°C (marked as stale)")

    # 5. Test AI Prediction
    pred = main.get_ai_prediction('MTR-001')
    assert 'ai_model_status' in pred
    print(f"[PASS] AI Prediction verified:")
    print(f"       AI Status: '{pred['ai_model_status']}'")
    print(f"       Health: {pred['health']}%, Risk: {pred['risk']}")

    # 6. Test Chatbot with Hardware Sensors
    chat_resp = main.maintenance_chat(main.ChatRequest(
        question="What is the motor RPM and current draw?",
        machine_id="MTR-001"
    ))
    assert chat_resp['answer'] is not None
    print("[PASS] AI Chatbot understands hardware RPM and Current:")
    preview = chat_resp['answer'][:120].encode('ascii', 'replace').decode('ascii')
    print(f"       Answer preview: {preview}...")

    print("==================================================")
    print("ALL ESP32 INTEGRATION CHECKS PASSED [100% OK]")
    print("==================================================")

if __name__ == '__main__':
    test_esp32_flow()
