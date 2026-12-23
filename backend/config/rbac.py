"""
Role-Based Access Control (RBAC) configuration for ESA Predictive Maintenance System.
All permissions are enforced server-side. Frontend uses the permission list only for UX visibility.
"""

from typing import Dict, List, Set

ROLE_ADMIN = "Industrial Systems Architect"
ROLE_ENGINEER = "Senior Maintenance Engineer"
ROLE_OPERATIONS = "Plant Operations Lead"

VALID_ROLES: List[str] = [
    ROLE_ENGINEER,
    ROLE_OPERATIONS,
    ROLE_ADMIN,
]

# Legacy / alias normalization map when admin selects Designation
ROLE_ALIASES: Dict[str, str] = {
    "administrator": ROLE_ADMIN,
    "admin": ROLE_ADMIN,
    "industrial systems architect": ROLE_ADMIN,
    "industrial systems architect / administrator": ROLE_ADMIN,
    "senior maintenance engineer": ROLE_ENGINEER,
    "maintenance engineer": ROLE_ENGINEER,
    "plant operations lead": ROLE_OPERATIONS,
    "operations lead": ROLE_OPERATIONS,
    "operator": ROLE_OPERATIONS,
}

ROLE_PERMISSIONS: Dict[str, Set[str]] = {
    ROLE_ADMIN: {
        "manage_users",
        "manage_settings",
        "view_telemetry",
        "view_machines",
        "view_alerts",
        "acknowledge_alerts",
        "view_diagnostics",
        "view_prognostics",
        "view_maintenance",
        "manage_maintenance",
        "use_copilot",
        "simulate_faults",
    },
    ROLE_ENGINEER: {
        "view_telemetry",
        "view_machines",
        "view_alerts",
        "acknowledge_alerts",
        "view_diagnostics",
        "view_prognostics",
        "view_maintenance",
        "manage_maintenance",
        "use_copilot",
        "simulate_faults",
    },
    ROLE_OPERATIONS: {
        "view_telemetry",
        "view_machines",
        "view_alerts",
        "acknowledge_alerts",
        "view_maintenance",
        "use_copilot",
    },
}


def normalize_role(raw_role: str) -> str:
    if not raw_role:
        raise ValueError("Role is required")
    key = raw_role.strip().lower()
    if key in ROLE_ALIASES:
        return ROLE_ALIASES[key]
    for valid in VALID_ROLES:
        if valid.lower() == key:
            return valid
    raise ValueError(f"Invalid role '{raw_role}'. Must be one of: {', '.join(VALID_ROLES)}")


def get_permissions_for_role(role: str) -> List[str]:
    return sorted(ROLE_PERMISSIONS.get(role, set()))


def has_permission(role: str, permission: str) -> bool:
    return permission in ROLE_PERMISSIONS.get(role, set())
