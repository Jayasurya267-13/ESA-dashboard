/**
 * Centralized API Configuration for ESA Predictive Maintenance System.
 * Supports local development and production deployments (e.g., GitHub Pages).
 */

export const API_BASE_URL = (
    import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

export const API_ENDPOINTS = {
    SENSOR_DATA: `${API_BASE_URL}/api/sensor-data`,
    MACHINES: `${API_BASE_URL}/api/machines`,
    ALERTS: `${API_BASE_URL}/api/alerts`,
    MAINTENANCE: `${API_BASE_URL}/api/maintenance`,
    AI_PREDICTION: `${API_BASE_URL}/api/ai-prediction`,
    CHAT: `${API_BASE_URL}/api/chat`,
    TELEMETRY: `${API_BASE_URL}/api/telemetry`,
    THRESHOLDS: `${API_BASE_URL}/api/thresholds`,
};
