"""
Centralized sensor thresholds and status boundaries for the ESA Predictive Maintenance System.
Consistent across Backend, Fault Detection, Health Calculation, and Frontend UI.
Includes both Industrial Plant standard limits and ESP32 Edge Hardware Demonstration thresholds.
"""

# Standard Industrial Fleet Thresholds (for industrial pumps & CNC machinery)
SENSOR_THRESHOLDS = {
    "temperature": {
        "unit": "°C",
        "warning": 70.0,
        "critical": 80.0,
        "normal_range": (50.0, 69.9),
    },
    "vibration": {
        "unit": "mm/s",
        "warning": 5.0,
        "critical": 8.0,
        "normal_range": (0.5, 4.99),
    },
    "current": {
        "unit": "A",
        "warning": 10.0,
        "critical": 12.0,
        "normal_range": (2.0, 9.99),
    },
}

# Prototype Demonstration Thresholds for ESP32 Edge Node (MTR-001 with DHT11, ADXL345, ACS712)
HARDWARE_DEMO_THRESHOLDS = {
    "temperature": {
        "unit": "°C",
        "warning": 40.0,
        "critical": 50.0,
        "normal_range": (20.0, 39.9),
    },
    "vibration": {
        "unit": "m/s²",
        "warning": 2.0,
        "critical": 4.0,
        "normal_range": (0.0, 1.99),
    },
    "current": {
        "unit": "A",
        "warning": 5.0,
        "critical": 10.0,
        "normal_range": (0.0, 4.99),
    },
    "humidity": {
        "unit": "%",
        "warning": 80.0,
        "critical": 90.0,
        "normal_range": (30.0, 79.9),
    },
    "rpm": {
        "unit": "RPM",
        "warning_low": 500.0,
        "warning_high": 3500.0,
        "critical_high": 4200.0,
        "normal_range": (600.0, 3200.0),
    }
}

HEALTH_THRESHOLDS = {
    "normal_min": 80.0,
    "warning_min": 60.0,
}


def get_sensor_severity(
    sensor_type: str,
    value: float,
    is_hardware: bool = False
) -> str:
    """
    Returns 'Normal', 'Warning', or 'Critical' for a given sensor and value.
    Supports both standard plant thresholds and ESP32 hardware demonstration limits.
    """
    threshold_dict = HARDWARE_DEMO_THRESHOLDS if is_hardware else SENSOR_THRESHOLDS
    config = threshold_dict.get(sensor_type.lower())
    if not config:
        # Fallback to standard if not in hardware dict
        config = SENSOR_THRESHOLDS.get(sensor_type.lower())
        if not config:
            return "Normal"

    if "critical" in config and value >= config["critical"]:
        return "Critical"
    if "warning" in config and value >= config["warning"]:
        return "Warning"
    return "Normal"


def get_health_status(health: float) -> str:
    """
    Returns 'Normal', 'Warning', or 'Critical' based on health percentage (0-100).
    """
    if health >= HEALTH_THRESHOLDS["normal_min"]:
        return "Normal"
    if health >= HEALTH_THRESHOLDS["warning_min"]:
        return "Warning"
    return "Critical"
