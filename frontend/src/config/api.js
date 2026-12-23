/**
 * Centralized API Configuration and Authenticated HTTP Client for ESA Dashboard.
 * Supports local HTTP development (cookie alignment) and cross-origin HTTPS production (GitHub Pages).
 */

function resolveApiBaseUrl() {
    const configured = (import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");

    // In local Vite development, align loopback hostname (localhost vs 127.0.0.1)
    // with the browser's current origin so SameSite=Lax HTTP-only cookies attach reliably.
    if (import.meta.env.DEV && typeof window !== "undefined") {
        try {
            const url = new URL(configured);
            const pageHost = window.location.hostname;
            if (
                (pageHost === "localhost" && url.hostname === "127.0.0.1") ||
                (pageHost === "127.0.0.1" && url.hostname === "localhost")
            ) {
                url.hostname = pageHost;
                return url.toString().replace(/\/+$/, "");
            }
        } catch {
            // Fall back to configured string
        }
    }

    return configured;
}

export const API_BASE_URL = resolveApiBaseUrl();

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

export const AUTH_ENDPOINTS = {
    PROVIDERS: `${API_BASE_URL}/api/auth/providers`,
    BOOTSTRAP: `${API_BASE_URL}/api/auth/bootstrap`,
    LOGIN: `${API_BASE_URL}/api/auth/login`,
    ME: `${API_BASE_URL}/api/auth/me`,
    LOGOUT: `${API_BASE_URL}/api/auth/logout`,
    OTP_REQUEST: `${API_BASE_URL}/api/auth/otp/request`,
    OTP_VERIFY: `${API_BASE_URL}/api/auth/otp/verify`,
    FORGOT_REQUEST: `${API_BASE_URL}/api/auth/forgot-password/request`,
    FORGOT_VERIFY: `${API_BASE_URL}/api/auth/forgot-password/verify`,
    FORGOT_RESET: `${API_BASE_URL}/api/auth/forgot-password/reset`,
    GOOGLE_LOGIN: `${API_BASE_URL}/api/auth/google/login`,
    DEMO_LOGIN: `${API_BASE_URL}/api/auth/demo-login`,
    PROFILE: `${API_BASE_URL}/api/auth/profile`,
    CHANGE_PASSWORD: `${API_BASE_URL}/api/auth/change-password`,
    ADMIN_USERS: `${API_BASE_URL}/api/admin/users`,
    ADMIN_AUDIT: `${API_BASE_URL}/api/admin/audit-logs`,
};

// In-memory CSRF & session-expiration handlers registered by AuthProvider
let _getCsrfToken = () => null;
let _onUnauthorized = null;

export function registerAuthCallbacks(getCsrfFn, onUnauthorizedFn) {
    _getCsrfToken = getCsrfFn;
    _onUnauthorized = onUnauthorizedFn;
}

/**
 * Credentialed fetch wrapper attaching HTTP-only session cookies and X-CSRF-Token on mutations.
 */
export async function apiFetch(pathOrUrl, options = {}) {
    const url = pathOrUrl.startsWith("http")
        ? pathOrUrl
        : `${API_BASE_URL}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;

    const method = (options.method || "GET").toUpperCase();
    const headers = new Headers(options.headers || {});

    if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
    }

    if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
        const csrf = _getCsrfToken ? _getCsrfToken() : null;
        if (csrf && !headers.has("X-CSRF-Token")) {
            headers.set("X-CSRF-Token", csrf);
        }
    }

    const res = await fetch(url, {
        ...options,
        method,
        headers,
        credentials: "include",
    });

    if (res.status === 401 && !options.skipAuthRedirect && _onUnauthorized) {
        _onUnauthorized();
    }

    return res;
}
