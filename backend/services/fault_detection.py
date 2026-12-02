"""
Fault Detection Service for ESA Predictive Maintenance System.
Analyzes sensor telemetry against centralized engineering thresholds to detect
and classify machine anomalies.
Supports both standard industrial plant machinery and ESP32 Edge IoT hardware nodes.
"""

from typing import Dict, Any, List, Optional
from config.thresholds import (
    SENSOR_THRESHOLDS,
    HARDWARE_DEMO_THRESHOLDS,
    get_sensor_severity
)


def detect_fault(
    temperature: float,
    vibration: float,
    current: float,
    is_hardware: bool = False,
    vibration_digital: Optional[int] = 0,
    humidity: Optional[float] = None,
    rpm: Optional[float] = None
) -> Dict[str, Any]:
    """
    Detect machine faults, calculate severity, and provide actionable recommendations.

    Args:
        temperature: Temperature in °C
        vibration: Vibration velocity in mm/s or deviation in m/s²
        current: Electrical current in A
        is_hardware: Whether telemetry originates from ESP32 edge node
        vibration_digital: Digital shock reading from SW-420 (0=Normal, 1=Impact/Shock)
        humidity: Relative humidity in % from DHT11
        rpm: Motor RPM from Hall Effect sensor A3144

    Returns:
        Structured fault analysis dictionary.
    """
    temp_sev = get_sensor_severity("temperature", temperature, is_hardware=is_hardware)
    vib_sev = get_sensor_severity("vibration", vibration, is_hardware=is_hardware)
    curr_sev = get_sensor_severity("current", current, is_hardware=is_hardware)

    faults: List[str] = []
    warnings: List[str] = []
    recommendations: List[str] = []

    # Dynamic limits for explanation strings
    limits = HARDWARE_DEMO_THRESHOLDS if is_hardware else SENSOR_THRESHOLDS
    t_crit = limits["temperature"]["critical"]
    t_warn = limits["temperature"]["warning"]
    v_crit = limits["vibration"]["critical"]
    v_warn = limits["vibration"]["warning"]
    c_crit = limits["current"]["critical"]
    c_warn = limits["current"]["warning"]
    v_unit = limits["vibration"]["unit"]

    # 1. Temperature Analysis
    if temp_sev == "Critical":
        faults.append("Critical High Temperature")
        recommendations.append("Immediately shut down machine; inspect cooling pump, heat sink, and ventilation.")
    elif temp_sev == "Warning":
        warnings.append("Elevated Temperature")
        recommendations.append("Inspect cooling airflow, check lubrication levels, and monitor load.")

    # 2. Vibration Analysis
    if vib_sev == "Critical":
        faults.append(f"Excessive Vibration (Critical >= {v_crit} {v_unit})")
        recommendations.append("Halt operation immediately; inspect bearing integrity, coupling misalignment, and shaft balance.")
    elif vib_sev == "Warning":
        warnings.append(f"Elevated Vibration (>={v_warn} {v_unit})")
        recommendations.append("Inspect mechanical alignment, bearing wear, and tighten mounting bolts.")

    # 3. Current Analysis
    if curr_sev == "Critical":
        faults.append("Over Current (Critical)")
        recommendations.append("Check for motor mechanical binding, electrical short circuit, and phase imbalance.")
    elif curr_sev == "Warning":
        warnings.append("Elevated Current")
        recommendations.append("Verify machine mechanical load, supply voltage stability, and winding condition.")

    # 4. SW-420 Digital Shock Sensor (Hardware only)
    if vibration_digital == 1:
        warnings.append("Mechanical Shock / Sudden Impact Detected (SW-420)")
        recommendations.append("Inspect machine housing for sudden external impact, looseness, or transient mechanical shock.")

    # 5. Humidity Analysis (DHT11)
    if humidity is not None and is_hardware:
        if humidity >= 85.0:
            warnings.append(f"High Ambient Humidity ({humidity:.1f}%)")
            recommendations.append("Inspect electrical enclosure seals to avoid condensation and insulation deterioration.")

    # 6. Motor RPM Analysis (A3144 Hall Effect)
    if rpm is not None and is_hardware and rpm > 0:
        if rpm > 3600:
            warnings.append(f"Elevated Shaft Speed ({rpm:.0f} RPM)")
            recommendations.append("Verify motor drive frequency controller and governor settings.")

    # Determine overall status and composite faults
    total_anomalies = len(faults) + len(warnings)

    if faults:
        status = "Critical"
        severity = "Critical"
        if len(faults) > 1 or total_anomalies >= 2:
            primary_fault = "Multiple Sensor Abnormality"
            fault_explanation = (
                f"Multiple critical parameters exceeded safety limits: {', '.join(faults + warnings)}. "
                "Severe mechanical or electrical breakdown is imminent."
            )
            recommended_action = (
                "Execute emergency stop procedure. Conduct full diagnostic inspection of bearings, motor windings, and drive assembly."
            )
        else:
            primary_fault = faults[0]
            if "Temperature" in primary_fault:
                fault_explanation = f"Operating temperature ({temperature:.1f} °C) exceeded safety limit (>= {t_crit} °C), risking thermal breakdown."
                recommended_action = "Stop machine operation and verify cooling system functionality and lubricant quality."
            elif "Vibration" in primary_fault:
                fault_explanation = f"Vibration level ({vibration:.2f} {v_unit}) is critical (>= {v_crit} {v_unit}), indicating severe mechanical failure."
                recommended_action = "Halt machine to prevent catastrophic damage. Inspect bearings and shaft alignment immediately."
            else:
                fault_explanation = f"Current draw ({current:.2f} A) exceeded safety threshold (>= {c_crit} A), indicating severe motor overload."
                recommended_action = "Check motor electrical windings, disconnect power, and inspect mechanical drive train for binding."

    elif warnings:
        status = "Warning"
        severity = "Warning"
        if len(warnings) > 1:
            primary_fault = "Multiple Elevated Sensors"
            fault_explanation = (
                f"Multiple sensors are elevated above normal operating ranges: {', '.join(warnings)}. "
                "Early-stage degradation detected."
            )
            recommended_action = "Schedule maintenance check during next shift. Monitor trend charts for escalating values."
        else:
            primary_fault = warnings[0]
            if "Temperature" in primary_fault:
                fault_explanation = f"Operating temperature ({temperature:.1f} °C) is elevated ({t_warn}–{t_crit-0.1:.1f} °C), above normal range."
                recommended_action = "Inspect cooling vents, verify ambient airflow, and inspect lubrication."
            elif "Vibration" in primary_fault:
                fault_explanation = f"Vibration level ({vibration:.2f} {v_unit}) is above normal range ({v_warn}–{v_crit-0.01:.2f} {v_unit})."
                recommended_action = "Inspect mechanical alignment, bearings, and rotating components for early wear."
            elif "Shock" in primary_fault:
                fault_explanation = "SW-420 vibration sensor triggered a digital high logic state indicating structural shock."
                recommended_action = "Verify physical foundation bolts and inspect for external mechanical collision."
            else:
                fault_explanation = f"Current draw ({current:.2f} A) is above normal load range ({c_warn}–{c_crit-0.01:.2f} A)."
                recommended_action = "Verify machine operating load and verify electrical supply balance."

    else:
        status = "Normal"
        severity = "Normal"
        primary_fault = "No fault detected"
        fault_explanation = "All machine sensors (temperature, vibration, current) are operating within normal tolerances."
        recommended_action = "Continue regular predictive monitoring."

    if not recommendations:
        recommendations.append("Continue normal operation and continuous telemetry monitoring.")

    return {
        "status": status,
        "fault": primary_fault,
        "severity": severity,
        "fault_explanation": fault_explanation,
        "recommended_action": recommended_action,
        "warnings": warnings,
        "faults": faults,
        "recommendations": recommendations,
        "threshold_profile": "hardware_demo" if is_hardware else "industrial_standard",
        "sensor_severities": {
            "temperature": temp_sev,
            "vibration": vib_sev,
            "current": curr_sev,
        }
    }
