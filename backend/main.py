"""
ESA Predictive Maintenance System - Backend API
FastAPI service delivering real-time industrial telemetry, AI health predictions,
fault diagnostics, multi-machine tracking, and conversational maintenance assistance.
Supports physical ESP32 DevKit V1 Edge IoT telemetry ingestion.
"""

import os
import hmac
import logging
from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field

from fastapi import Depends, FastAPI, Query, HTTPException, Path, Request, Header, status
from fastapi.middleware.cors import CORSMiddleware

from config.thresholds import SENSOR_THRESHOLDS, HARDWARE_DEMO_THRESHOLDS, HEALTH_THRESHOLDS, get_sensor_severity
from services.machine_manager import manager
from services.rate_limiter import rate_limiter
from prediction import predict_machine_health

# Configure Logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger("esa_backend")

APP_ENV = os.getenv("APP_ENV", "development").strip().lower()
ESP32_DEVICE_KEY = os.getenv("ESP32_DEVICE_KEY", "").strip()
CONTROL_API_KEY = os.getenv("CONTROL_API_KEY", "").strip()
PUBLIC_READ_ONLY = os.getenv("PUBLIC_READ_ONLY", "false").strip().lower() in ("1", "true", "yes")

VALID_SIMULATION_MODES = {
    "normal",
    "high_temperature",
    "elevated_temperature",
    "excessive_vibration",
    "elevated_vibration",
    "over_current",
    "elevated_current",
    "multiple",
}


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def rate_limit_guard(bucket: str, max_requests: int, window_seconds: int):
    def _check(request: Request):
        ip = _client_ip(request)
        allowed, retry_after = rate_limiter.check_and_record(bucket, ip, max_requests, window_seconds)
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Rate limit exceeded. Please wait {retry_after}s before retrying.",
            )
    return _check


def verify_esp32_device(
    x_device_key: Optional[str] = Header(default=None, alias="X-Device-Key"),
    authorization: Optional[str] = Header(default=None),
) -> None:
    """
    Independent device credential check for ESP32 / edge gateway telemetry uploads.
    Active whenever ESP32_DEVICE_KEY is configured in environment variables.
    """
    if not ESP32_DEVICE_KEY:
        return
    token = x_device_key
    if not token and authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
    if not token or not hmac.compare_digest(token, ESP32_DEVICE_KEY):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing ESP32 device credential.",
        )


def verify_write_control(
    x_control_key: Optional[str] = Header(default=None, alias="X-Control-Key"),
) -> None:
    """
    Optional deployment guard for sensitive write operations (fault simulation / maintenance creation).
    When PUBLIC_READ_ONLY=true or CONTROL_API_KEY is set, requires matching X-Control-Key header.
    """
    if CONTROL_API_KEY:
        if not x_control_key or not hmac.compare_digest(x_control_key, CONTROL_API_KEY):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Write operation requires valid X-Control-Key header in this deployment.",
            )
    elif PUBLIC_READ_ONLY:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Server is configured in public read-only showcase mode.",
        )


# Initialize FastAPI App
app = FastAPI(
    title="ESA Predictive Maintenance API",
    description="Edge AI Based Predictive Maintenance Monitoring Platform with Physical ESP32 Hardware Integration",
    version="2.2.0"
)

# CORS Middleware configuration - strict explicit whitelist (never '*')
allowed_origins_env = os.getenv("ALLOWED_ORIGINS")
if allowed_origins_env:
    cors_origins = [
        o.strip().rstrip("/")
        for o in allowed_origins_env.split(",")
        if o.strip() and o.strip() != "*"
    ]
else:
    cors_origins = [
        "https://jayasurya267-13.github.io",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-Device-Key", "X-Control-Key", "Authorization"],
)


# =========================================================
# PYDANTIC DATA CONTRACTS
# =========================================================

class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=500)
    machine_id: Optional[str] = Field(default="MTR-001", max_length=32)


class TelemetryInput(BaseModel):
    machine_id: str = Field(default="MTR-001", max_length=32, description="Identifier of the monitored machine")
    temperature: Optional[float] = Field(None, ge=-50.0, le=300.0, description="Temperature in °C from DHT11")
    humidity: Optional[float] = Field(None, ge=0.0, le=100.0, description="Relative humidity in % from DHT11")
    current: Optional[float] = Field(None, ge=0.0, le=200.0, description="Current in A from ACS712 20A")
    rpm: Optional[float] = Field(None, ge=0.0, le=30000.0, description="Motor RPM from A3144 Hall Effect sensor")
    accel_x: Optional[float] = Field(None, description="Acceleration X in m/s² from ADXL345")
    accel_y: Optional[float] = Field(None, description="Acceleration Y in m/s² from ADXL345")
    accel_z: Optional[float] = Field(None, description="Acceleration Z in m/s² from ADXL345")
    accel_magnitude: Optional[float] = Field(None, description="Total acceleration vector magnitude in m/s²")
    vibration: Optional[float] = Field(None, ge=0.0, le=200.0, description="Vibration deviation / RMS in m/s²")
    vibration_digital: Optional[int] = Field(None, ge=0, le=1, description="SW-420 digital shock signal: 0=Normal, 1=Impact")
    machine_status: Optional[str] = Field(None, max_length=64, description="Status string computed by ESP32 edge node")
    device_timestamp: Optional[int] = Field(None, ge=0, description="Uptime or timestamp from ESP32 in ms")


class FaultSimulationRequest(BaseModel):
    mode: str = Field(
        ...,
        max_length=40,
        description="Simulation mode: normal, high_temperature, elevated_temperature, excessive_vibration, elevated_vibration, over_current, elevated_current, multiple"
    )


class MaintenanceRecordInput(BaseModel):
    machine_id: str = Field(..., max_length=32)
    type: str = Field(default="Inspection & Servicing", max_length=80)
    description: str = Field(default="Standard preventative maintenance inspection.", max_length=400)
    technician: str = Field(default="Jayasurya R (Lead)", max_length=80)
    date: Optional[str] = Field(default=None, max_length=32)
    next_due: Optional[str] = Field(default=None, max_length=32)
    status: Optional[str] = Field(default="Scheduled", max_length=32)


# =========================================================
# API ENDPOINTS
# =========================================================

@app.get("/")
def root():
    """Service health check."""
    return {
        "message": "ESA Predictive Maintenance API is active",
        "status": "online",
        "version": "2.1.0",
        "timestamp": datetime.now().isoformat()
    }


@app.get("/api/thresholds")
def get_thresholds():
    """Retrieve centralized sensor thresholds and health status criteria."""
    return {
        "sensor_thresholds": SENSOR_THRESHOLDS,
        "hardware_demo_thresholds": HARDWARE_DEMO_THRESHOLDS,
        "health_thresholds": HEALTH_THRESHOLDS
    }


@app.get("/api/machines")
def get_machines():
    """Retrieve list of all monitored machines."""
    return manager.list_machines()


@app.get("/api/machines/{machine_id}")
def get_machine_detail(machine_id: str):
    """Retrieve details and live telemetry for a specific machine."""
    machine = manager.get_machine(machine_id)
    machine.update_simulation()
    return machine.get_full_status()


@app.get("/api/alerts")
def get_alerts(machine_id: Optional[str] = None, severity: Optional[str] = None):
    """Retrieve active and historical predictive maintenance alerts across the fleet."""
    alerts = manager.get_fleet_alerts()
    if machine_id:
        alerts = [a for a in alerts if a["machine_id"] == machine_id]
    if severity and severity.lower() != "all":
        alerts = [a for a in alerts if a["severity"].lower() == severity.lower()]
    return alerts


@app.post("/api/alerts/{alert_id}/acknowledge", dependencies=[Depends(verify_write_control), Depends(rate_limit_guard("alerts_ack", 30, 60))])
def acknowledge_alert(alert_id: str):
    """Acknowledge and mark an active alert as resolved."""
    return manager.acknowledge_alert(alert_id)


@app.get("/api/maintenance")
def get_maintenance_records(machine_id: Optional[str] = None):
    """Retrieve scheduled and historical maintenance logs."""
    records = manager.get_maintenance_records()
    if machine_id:
        records = [r for r in records if r["machine_id"] == machine_id]
    return records


@app.post("/api/maintenance", dependencies=[Depends(verify_write_control), Depends(rate_limit_guard("maintenance_write", 20, 60))])
def create_maintenance_record(record: MaintenanceRecordInput):
    """Create a new maintenance or inspection work order."""
    created = manager.add_maintenance_record(record.model_dump())
    logger.info(f"Created maintenance record {created['id']} for {record.machine_id}")
    return created


@app.get("/api/sensor-data")
def get_sensor_data(machine_id: Optional[str] = Query("MTR-001")):
    """
    Get live sensor telemetry, health, and fault diagnostics for the active machine.
    Returns real hardware readings when available, with source and connection metadata.
    """
    try:
        machine = manager.get_machine(machine_id)
        machine.update_simulation()
        return machine.get_full_status()
    except Exception as e:
        logger.error(f"Error generating sensor data for {machine_id}: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to retrieve sensor data")


@app.get("/api/sensor-data/{machine_id}")
def get_sensor_data_by_id(machine_id: str = Path(..., description="Machine ID")):
    """
    Path-parameter variant for retrieving live sensor telemetry.
    """
    try:
        machine = manager.get_machine(machine_id)
        machine.update_simulation()
        return machine.get_full_status()
    except Exception as e:
        logger.error(f"Error generating sensor data for {machine_id}: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to retrieve sensor data")


@app.post("/api/telemetry", dependencies=[Depends(verify_esp32_device), Depends(rate_limit_guard("telemetry_ingest", 120, 60))])
def ingest_hardware_telemetry(payload: TelemetryInput):
    """
    Ingest real hardware telemetry from ESP32 DevKit V1 (DHT11, ADXL345, SW-420, ACS712, A3144 Hall).
    Switches data source to 'hardware' and activates live telemetry tracking.
    """
    try:
        machine = manager.get_machine(payload.machine_id)
        machine.set_hardware_telemetry(
            temperature=payload.temperature,
            humidity=payload.humidity,
            current=payload.current,
            rpm=payload.rpm,
            accel_x=payload.accel_x,
            accel_y=payload.accel_y,
            accel_z=payload.accel_z,
            accel_magnitude=payload.accel_magnitude,
            vibration=payload.vibration,
            vibration_digital=payload.vibration_digital,
            machine_status=payload.machine_status,
            device_timestamp=payload.device_timestamp,
        )
        logger.info(
            f"Ingested hardware telemetry for {payload.machine_id}: "
            f"T={payload.temperature}°C, H={payload.humidity}%, V={payload.vibration}m/s², "
            f"I={payload.current}A, RPM={payload.rpm}, Shock={payload.vibration_digital}"
        )
        return {
            "status": "success",
            "message": f"Hardware telemetry processed for {payload.machine_id}",
            "machine_status": machine.get_full_status()
        }
    except Exception as e:
        logger.error(f"Error ingesting hardware telemetry: {e}", exc_info=True)
        raise HTTPException(status_code=400, detail=f"Failed to ingest telemetry: {str(e)}")


@app.get("/api/ai-prediction")
def get_ai_prediction(machine_id: Optional[str] = Query("MTR-001")):
    """
    Get AI-based health prediction, risk assessment, and RUL for the current machine telemetry.
    """
    try:
        machine = manager.get_machine(machine_id)
        is_hw = machine.source == "hardware" or machine.last_hardware_telemetry_time is not None
        prediction = predict_machine_health(
            machine.current_temp,
            machine.current_vib,
            machine.current_curr,
            is_hardware=is_hw
        )
        return {
            "machine_id": machine.id,
            "timestamp": datetime.now().isoformat(),
            "temperature": machine.current_temp,
            "vibration": machine.current_vib,
            "current": machine.current_curr,
            "humidity": machine.current_humidity,
            "rpm": machine.current_rpm,
            "health": prediction["health"],
            "current_health": prediction["current_health"],
            "status": prediction["status"],
            "risk": prediction["risk"],
            "recommendation": prediction["recommendation"],
            "anomaly_score": prediction["anomaly_score"],
            "estimated_rul_hours": prediction["estimated_rul_hours"],
            "model_version": prediction["model_version"],
            "ai_model_status": prediction.get("ai_model_status", "AI Model Not Available – Using Sensor-Based Fault Detection"),
            "hardware_evaluated": is_hw
        }
    except Exception as e:
        logger.error(f"Error calculating AI prediction for {machine_id}: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to generate AI prediction")


@app.post("/api/chat", dependencies=[Depends(rate_limit_guard("copilot_chat", 40, 60))])
def maintenance_chat(request: ChatRequest):
    """
    AI Maintenance Assistant chatbot.
    Answers diagnostic, safety, sensor, and maintenance questions using active telemetry.
    Prioritizes specific sensor and safety questions before generic matching.
    """
    try:
        raw_question = request.question.strip()
        question = raw_question.lower()
        machine_id = request.machine_id or "MTR-001"

        machine = manager.get_machine(machine_id)
        status_data = machine.get_full_status()

        temperature = status_data["temperature"]
        vibration = status_data["vibration"]
        current = status_data["current"]
        humidity = status_data.get("humidity", 55.0)
        rpm = status_data.get("rpm", 1450.0)
        shock = status_data.get("vibration_digital", 0)
        health = status_data["health"]
        status = status_data["status"]
        fault = status_data["fault"]
        explanation = status_data.get("fault_explanation", "Normal machine operation.")
        action = status_data.get("recommended_action", "Continue standard predictive monitoring.")
        ai_pred = status_data.get("ai_prediction", {})
        ai_risk = ai_pred.get("risk", "Low")
        source = status_data.get("source", "simulated")
        hw_status = status_data.get("hardware_connection_status", "Unknown")

        is_hw = (source == "hardware" or machine.last_hardware_telemetry_time is not None)
        temp_sev = get_sensor_severity("temperature", temperature, is_hardware=is_hw)
        vib_sev = get_sensor_severity("vibration", vibration, is_hardware=is_hw)
        curr_sev = get_sensor_severity("current", current, is_hardware=is_hw)

        context_prefix = (
            f"Based on current telemetry for {machine.name} ({machine_id}) [{source} | Hardware: {hw_status}]:\n\n"
        )

        # -------------------------------------------------------------
        # 0. DISCONNECTED HARDWARE QUERY
        # -------------------------------------------------------------
        if status_data.get("is_stale"):
            answer = (
                f"{context_prefix}"
                f"⚠️ Hardware Status: DISCONNECTED\n"
                f"• Machine State: {status}\n"
                f"• Alert: {fault}\n"
                f"• Explanation: {explanation}\n\n"
                f"Action Required:\n{action}"
            )

        # -------------------------------------------------------------
        # 1. SAFETY & OPERATION QUERIES
        # -------------------------------------------------------------
        elif any(w in question for w in ["safe", "continue", "operate", "operation", "shut down", "stop", "danger", "run"]):
            if "Critical" in status or health < 60:
                answer = (
                    f"{context_prefix}"
                    f"⚠️ Safety Status: NOT SAFE\n"
                    f"• Machine Condition: Critical (Health: {health}%)\n"
                    f"• Active Fault: {fault}\n"
                    f"• Risk Assessment: High\n\n"
                    f"Explanation:\n{explanation}\n\n"
                    f"Recommended Action:\n{action}\n\n"
                    f"Continued operation risks severe mechanical or electrical failure. Immediately disconnect and perform inspection."
                )
            elif "Warning" in status or health < 80:
                answer = (
                    f"{context_prefix}"
                    f"⚠️ Safety Status: CAUTION\n"
                    f"• Machine Condition: Warning (Health: {health}%)\n"
                    f"• Active Issue: {fault}\n"
                    f"• Risk Assessment: Moderate\n\n"
                    f"Explanation:\n{explanation}\n\n"
                    f"Recommended Action:\n{action}\n\n"
                    f"The machine may continue temporary operation under close supervision, but inspection is strongly advised."
                )
            else:
                answer = (
                    f"{context_prefix}"
                    f"✅ Safety Status: SAFE TO OPERATE\n"
                    f"• Machine Condition: Normal (Health: {health}%)\n"
                    f"• Active Fault: None detected\n"
                    f"• AI Risk Assessment: Low\n\n"
                    f"All monitored parameters (Temperature: {temperature}°C, Vibration: {vibration} m/s², Current: {current}A, RPM: {rpm}) are within safe engineering limits."
                )

        # -------------------------------------------------------------
        # 2. VIBRATION & SHOCK QUERIES
        # -------------------------------------------------------------
        elif any(w in question for w in ["vibrat", "shake", "shaking", "bearing", "alignment", "oscillation", "shock", "adxl345", "sw-420"]):
            v_unit = "m/s²" if is_hw else "mm/s"
            answer = (
                f"{context_prefix}"
                f"📊 Vibration & Accelerometer Analysis:\n"
                f"• Current Reading: {vibration} {v_unit}\n"
                f"• Severity: {vib_sev}\n"
                f"• SW-420 Shock State: {'Triggered (Impact / Structural Collision)' if shock == 1 else 'Stable (No sudden impact)'}\n"
                f"• Triaxial Vector: X={status_data.get('accel_x', 0.0)}g, Y={status_data.get('accel_y', 0.0)}g, Z={status_data.get('accel_z', 1.0)}g\n\n"
                f"Meaning:\n"
                f"{'Vibration is critical! High risk of mechanical bearing failure, severe imbalance, or looseness.' if vib_sev == 'Critical' else 'Vibration is elevated above normal. May indicate early bearing wear, shaft misalignment, or unbalance.' if vib_sev == 'Warning' else 'Vibration is well within normal operating thresholds.'}\n\n"
                f"Recommended Action:\n{action}"
            )

        # -------------------------------------------------------------
        # 3. TEMPERATURE & HUMIDITY QUERIES
        # -------------------------------------------------------------
        elif any(w in question for w in ["temperature", "hot", "heat", "overheat", "overheating", "thermal", "cooling", "humidity", "dht11"]):
            answer = (
                f"{context_prefix}"
                f"🌡️ Thermal & Environmental Analysis:\n"
                f"• Temperature: {temperature} °C ({temp_sev})\n"
                f"• Relative Humidity: {humidity} % (DHT11)\n\n"
                f"Meaning:\n"
                f"{'Temperature is critically high! Danger of winding insulation breakdown or thermal seizure.' if temp_sev == 'Critical' else 'Temperature is elevated above normal operational limits. Inspect cooling vents and lubrication.' if temp_sev == 'Warning' else 'Thermal conditions are optimal.'}\n\n"
                f"Recommended Action:\n{action}"
            )

        # -------------------------------------------------------------
        # 4. CNC SPINDLE DIAGNOSTICS (Checked before generic motor speed)
        # -------------------------------------------------------------
        elif any(w in question for w in ["spindle", "spindle load", "spindle speed"]):
            if machine.is_cnc:
                s_speed = machine.current_spindle_speed
                s_load = machine.current_spindle_load
                answer = (
                    f"{context_prefix}"
                    f"⚙️ CNC Spindle Telemetry Analysis:\n"
                    f"• Spindle Speed: {s_speed} RPM\n"
                    f"• Spindle Motor Load: {s_load}%\n"
                    f"• Core Thermal Status: {temperature} °C\n\n"
                    f"Assessment:\n"
                    f"{'Spindle load is elevated (>80%). Adjust feed rate and check tool sharpness to prevent spindle bearing fatigue.' if s_load > 80.0 else 'Spindle performance is optimal with smooth torque delivery.'}\n\n"
                    f"Recommended Action: Verify pneumatic drawbar pressure and spindle chiller coolant supply."
                )
            else:
                answer = f"{context_prefix}{machine.name} is an industrial motor/pump asset without a CNC cutting spindle."

        # -------------------------------------------------------------
        # 4B. CNC TOOL WEAR DIAGNOSTICS
        # -------------------------------------------------------------
        elif any(w in question for w in ["tool", "wear", "insert", "cutter", "flute"]):
            if machine.is_cnc:
                t_wear = machine.current_tool_wear
                t_status = "CRITICAL (Replace Immediately)" if t_wear >= 75.0 else "ELEVATED (Schedule Swap)" if t_wear >= 50.0 else "GOOD"
                answer = (
                    f"{context_prefix}"
                    f"🔪 CNC Tool Condition & Degradation Analysis:\n"
                    f"• Tool Wear Index: {t_wear}%\n"
                    f"• Health State: {t_status}\n"
                    f"• Maximum Tolerance: 80.0%\n\n"
                    f"Assessment:\n"
                    f"{'Cutting tool wear is critical! High risk of surface finish loss, chatter marks, or tool breakage. Replace tool insert in ATC.' if t_wear >= 75.0 else 'Tool is showing steady abrasive wear. Monitor vibration during finishing passes.' if t_wear >= 50.0 else 'Tooling edge is sharp and operating in prime wear region.'}\n\n"
                    f"Recommended Action: Check ATC carousel for replacement indexable inserts."
                )
            else:
                answer = f"{context_prefix}Tool wear tracking is applied to CNC milling & turning centers. {machine.name} is a fixed motor drive."

        # -------------------------------------------------------------
        # 4C. MOTOR SPEED & RPM QUERIES (ESP32 A3144 Hall Effect Sensor)
        # -------------------------------------------------------------
        elif any(w in question for w in ["rpm", "speed", "hall", "a3144", "rotation", "tachometer"]):
            answer = (
                f"{context_prefix}"
                f"🔄 Motor Shaft Speed Analysis:\n"
                f"• Measured Speed: {rpm} RPM (A3144 Hall Effect Sensor)\n"
                f"• Operating Nominal: 1400 – 1500 RPM\n\n"
                f"Assessment:\n"
                f"{'Motor RPM is stable with nominal rotation frequency.' if 600 <= rpm <= 3500 else 'Shaft rotation is abnormal or stalled. Check motor power input and mechanical transmission.'}\n\n"
                f"Recommended Action: Verify shaft coupling and magnetic pole alignment."
            )

        # -------------------------------------------------------------
        # 5. CURRENT / ELECTRICAL QUERIES
        # -------------------------------------------------------------
        elif any(w in question for w in ["current", "electrical", "amp", "amps", "amperage", "load", "motor stress", "voltage", "acs712"]):
            answer = (
                f"{context_prefix}"
                f"⚡ Current & Electrical Load Analysis:\n"
                f"• Current Draw: {current} A ({curr_sev}) [ACS712 Sensor]\n\n"
                f"Meaning:\n"
                f"{'Current draw is in the critical overload zone! Imminent risk of tripping circuit protection or burning motor windings.' if curr_sev == 'Critical' else 'Current draw is elevated, indicating excessive mechanical resistance or elevated line demand.' if curr_sev == 'Warning' else 'Current draw is normal and within nominal rating.'}\n\n"
                f"Recommended Action:\n{action}"
            )

        # -------------------------------------------------------------
        # 6. CNC SPINDLE & TOOLING (If applicable)
        # -------------------------------------------------------------
        elif machine.is_cnc and any(w in question for w in ["spindle", "tool", "wear", "cutter"]):
            s_speed = machine.current_spindle_speed
            s_load = machine.current_spindle_load
            t_wear = machine.current_tool_wear
            answer = (
                f"{context_prefix}"
                f"⚙️ CNC Tooling & Spindle Telemetry:\n"
                f"• Spindle Speed: {s_speed} RPM | Spindle Load: {s_load}%\n"
                f"• Tool Wear Index: {t_wear}%\n\n"
                f"Recommended Action: Check ATC carousel for replacement indexable inserts."
            )

        # -------------------------------------------------------------
        # 7. AI PREDICTION & RUL QUERIES
        # -------------------------------------------------------------
        elif any(w in question for w in ["predict", "ai", "rul", "remaining", "forecast", "future", "risk"]):
            answer = (
                f"{context_prefix}"
                f"🤖 Edge AI Prediction Report:\n"
                f"• Model Status: {ai_pred.get('ai_model_status', 'AI Model Not Available – Using Sensor-Based Fault Detection')}\n"
                f"• Predicted Health: {ai_pred.get('health', health)}%\n"
                f"• AI Risk Classification: {ai_risk}\n"
                f"• Estimated Remaining Useful Life (RUL): ~{ai_pred.get('estimated_rul_hours', 'N/A')} operating hours\n"
                f"• Anomaly Likelihood Score: {ai_pred.get('anomaly_score', 0.05)}\n\n"
                f"Advisory:\n{ai_pred.get('recommendation', 'Continue normal predictive monitoring.')}"
            )

        # -------------------------------------------------------------
        # 8. GENERAL STATUS & HEALTH QUERIES
        # -------------------------------------------------------------
        elif any(w in question for w in ["status", "health", "overview", "condition", "how is"]):
            answer = (
                f"{context_prefix}"
                f"📋 Machine Overview:\n"
                f"• Machine: {machine.name} ({machine.type})\n"
                f"• Hardware Connection: {hw_status}\n"
                f"• Overall Health: {health}%\n"
                f"• System Status: {status}\n"
                f"• Active Fault: {fault}\n\n"
                f"Telemetry Snapshot:\n"
                f"• Temperature: {temperature} °C ({temp_sev})\n"
                f"• Humidity: {humidity} %\n"
                f"• Vibration: {vibration} ({vib_sev})\n"
                f"• Current: {current} A ({curr_sev})\n"
                f"• Speed: {rpm} RPM"
            )

        # -------------------------------------------------------------
        # 9. GREETING
        # -------------------------------------------------------------
        elif any(w in question for w in ["hello", "hi", "hey", "help", "assistant"]):
            answer = (
                f"Hello! I am your AI Maintenance Assistant for the ESA Predictive Maintenance System.\n\n"
                f"Currently monitoring: {machine.name} ({machine_id}) [{source} | Hardware: {hw_status}].\n\n"
                f"You can ask me questions such as:\n"
                f"• 'Is the machine safe to operate?'\n"
                f"• 'What is the current temperature and humidity?'\n"
                f"• 'Why is vibration high or is there any shock detected?'\n"
                f"• 'What is the motor RPM and current draw?'\n"
                f"• 'What is the AI prediction and remaining useful life?'"
            )

        # -------------------------------------------------------------
        # 10. FALLBACK
        # -------------------------------------------------------------
        else:
            answer = (
                f"{context_prefix}"
                f"I can assist with machine diagnostics and predictive maintenance:\n"
                f"• Safety & Operation: 'Is the machine safe to run?'\n"
                f"• Sensor Analysis: 'What are the temperature, vibration, and RPM readings?'\n"
                f"• Electrical Load: 'What is the current draw?'\n"
                f"• Fault & Actions: 'What should I do for maintenance?'\n"
                f"• AI Forecasting: 'What is the predicted health and RUL?'"
            )

        return {
            "question": raw_question,
            "answer": answer,
            "machine_id": machine_id,
            "machine_status": status,
            "health": health,
            "fault": fault,
            "hardware_connection_status": hw_status,
            "timestamp": datetime.now().isoformat()
        }

    except Exception as e:
        logger.error(f"Error in maintenance chat: {e}", exc_info=True)
        return {
            "question": request.question,
            "answer": "An error occurred while analyzing machine telemetry. Please ensure the machine manager is running.",
            "machine_status": "Unknown",
            "health": 0,
            "fault": "Internal error"
        }


@app.post("/api/machines/{machine_id}/simulate-fault", dependencies=[Depends(verify_write_control), Depends(rate_limit_guard("simulate_fault", 30, 60))])
def set_simulation_fault(machine_id: str, request: FaultSimulationRequest):
    """
    Toggle fault injection simulation for academic demonstration and system testing.
    """
    if request.mode not in VALID_SIMULATION_MODES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid simulation mode '{request.mode}'. Allowed: {', '.join(sorted(VALID_SIMULATION_MODES))}",
        )
    machine = manager.get_machine(machine_id)
    machine.simulation_mode = request.mode
    machine.source = "simulated"
    machine.update_simulation()
    logger.info(f"Set simulation mode on {machine_id} to '{request.mode}'")
    return {
        "machine_id": machine_id,
        "simulation_mode": request.mode,
        "status": machine.get_full_status()
    }
