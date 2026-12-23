import { createContext, useContext, useState, useEffect, useRef, useCallback } from "react";
import { AUTH_ENDPOINTS, apiFetch, registerAuthCallbacks } from "../config/api";

const AuthContext = createContext(null);

async function parseJsonSafe(res) {
    try {
        return await res.json();
    } catch {
        return {};
    }
}

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [authLoading, setAuthLoading] = useState(true);
    const [actionLoading, setActionLoading] = useState(false);
    const [sessionExpiredMsg, setSessionExpiredMsg] = useState("");
    const [providers, setProviders] = useState({
        needs_setup: false,
        google_enabled: false,
        smtp_enabled: false,
        dev_console_otp: false,
        demo_enabled: false,
        roles: [
            "Senior Maintenance Engineer",
            "Plant Operations Lead",
            "Industrial Systems Architect",
        ],
    });

    // In-memory CSRF token only — never written to localStorage or sessionStorage
    const csrfTokenRef = useRef(null);

    const handleSessionExpired = useCallback(() => {
        csrfTokenRef.current = null;
        setUser((prev) => {
            if (prev) {
                setSessionExpiredMsg("Your session has expired or been revoked. Please sign in again.");
            }
            return null;
        });
    }, []);

    // Register CSRF & 401 handlers immediately
    useEffect(() => {
        registerAuthCallbacks(
            () => csrfTokenRef.current,
            handleSessionExpired
        );
    }, [handleSessionExpired]);

    const fetchProviders = useCallback(async () => {
        try {
            const res = await apiFetch(AUTH_ENDPOINTS.PROVIDERS, { skipAuthRedirect: true });
            if (res.ok) {
                const data = await parseJsonSafe(res);
                setProviders((prev) => ({ ...prev, ...data }));
            }
        } catch {
            // Backend may be starting up or temporarily unreachable
        }
    }, []);

    const restoreSession = useCallback(async () => {
        setAuthLoading(true);
        // Clean up any legacy simulated localStorage keys
        try {
            localStorage.removeItem("esa_auth_user");
            sessionStorage.removeItem("esa_auth_user");
        } catch {
            // Ignore storage access restrictions
        }

        await fetchProviders();

        try {
            const res = await apiFetch(AUTH_ENDPOINTS.ME, { skipAuthRedirect: true });
            if (res.ok) {
                const data = await parseJsonSafe(res);
                csrfTokenRef.current = data.csrf_token || null;
                setUser(data.user || null);
                setSessionExpiredMsg("");
            } else {
                csrfTokenRef.current = null;
                setUser(null);
            }
        } catch {
            csrfTokenRef.current = null;
            setUser(null);
        } finally {
            setAuthLoading(false);
        }
    }, [fetchProviders]);

    useEffect(() => {
        restoreSession();
    }, [restoreSession]);

    const bootstrapAdmin = async ({ full_name, email, password, department }) => {
        setActionLoading(true);
        try {
            const res = await apiFetch(AUTH_ENDPOINTS.BOOTSTRAP, {
                method: "POST",
                skipAuthRedirect: true,
                body: JSON.stringify({ full_name, email, password, department }),
            });
            const data = await parseJsonSafe(res);
            if (!res.ok) {
                throw new Error(data.detail || "Initial administrator setup failed.");
            }
            csrfTokenRef.current = data.csrf_token || null;
            setUser(data.user);
            setSessionExpiredMsg("");
            setProviders((prev) => ({ ...prev, needs_setup: false }));
            return data.user;
        } finally {
            setActionLoading(false);
        }
    };

    const login = async (email, password, rememberMe = false) => {
        setActionLoading(true);
        try {
            const res = await apiFetch(AUTH_ENDPOINTS.LOGIN, {
                method: "POST",
                skipAuthRedirect: true,
                body: JSON.stringify({
                    email: email.trim(),
                    password,
                    remember_me: Boolean(rememberMe),
                }),
            });
            const data = await parseJsonSafe(res);
            if (!res.ok) {
                throw new Error(data.detail || "Authentication failed. Please check your credentials.");
            }
            csrfTokenRef.current = data.csrf_token || null;
            setUser(data.user);
            setSessionExpiredMsg("");
            return data.user;
        } finally {
            setActionLoading(false);
        }
    };

    const requestLoginOtp = async (email) => {
        setActionLoading(true);
        try {
            const res = await apiFetch(AUTH_ENDPOINTS.OTP_REQUEST, {
                method: "POST",
                skipAuthRedirect: true,
                body: JSON.stringify({ email: email.trim() }),
            });
            const data = await parseJsonSafe(res);
            if (!res.ok) {
                throw new Error(data.detail || "Unable to request OTP verification code.");
            }
            return data.message;
        } finally {
            setActionLoading(false);
        }
    };

    const verifyLoginOtp = async (email, otpCode, rememberMe = false) => {
        setActionLoading(true);
        try {
            const res = await apiFetch(AUTH_ENDPOINTS.OTP_VERIFY, {
                method: "POST",
                skipAuthRedirect: true,
                body: JSON.stringify({
                    email: email.trim(),
                    otp_code: otpCode.trim(),
                    remember_me: Boolean(rememberMe),
                }),
            });
            const data = await parseJsonSafe(res);
            if (!res.ok) {
                throw new Error(data.detail || "Invalid or expired OTP code.");
            }
            csrfTokenRef.current = data.csrf_token || null;
            setUser(data.user);
            setSessionExpiredMsg("");
            return data.user;
        } finally {
            setActionLoading(false);
        }
    };

    const requestPasswordReset = async (email) => {
        setActionLoading(true);
        try {
            const res = await apiFetch(AUTH_ENDPOINTS.FORGOT_REQUEST, {
                method: "POST",
                skipAuthRedirect: true,
                body: JSON.stringify({ email: email.trim() }),
            });
            const data = await parseJsonSafe(res);
            if (!res.ok) {
                throw new Error(data.detail || "Unable to initiate password recovery.");
            }
            return data.message;
        } finally {
            setActionLoading(false);
        }
    };

    const verifyPasswordResetOtp = async (email, otpCode) => {
        setActionLoading(true);
        try {
            const res = await apiFetch(AUTH_ENDPOINTS.FORGOT_VERIFY, {
                method: "POST",
                skipAuthRedirect: true,
                body: JSON.stringify({ email: email.trim(), otp_code: otpCode.trim() }),
            });
            const data = await parseJsonSafe(res);
            if (!res.ok) {
                throw new Error(data.detail || "OTP verification failed.");
            }
            return data.reset_token;
        } finally {
            setActionLoading(false);
        }
    };

    const completePasswordReset = async (email, resetToken, newPassword) => {
        setActionLoading(true);
        try {
            const res = await apiFetch(AUTH_ENDPOINTS.FORGOT_RESET, {
                method: "POST",
                skipAuthRedirect: true,
                body: JSON.stringify({
                    email: email.trim(),
                    reset_token: resetToken,
                    new_password: newPassword,
                }),
            });
            const data = await parseJsonSafe(res);
            if (!res.ok) {
                throw new Error(data.detail || "Password reset failed.");
            }
            return data.message;
        } finally {
            setActionLoading(false);
        }
    };

    const demoLogin = async (role = "engineer") => {
        setActionLoading(true);
        try {
            const res = await apiFetch(AUTH_ENDPOINTS.DEMO_LOGIN, {
                method: "POST",
                skipAuthRedirect: true,
                body: JSON.stringify({ role }),
            });
            const data = await parseJsonSafe(res);
            if (!res.ok) {
                throw new Error(data.detail || "Demo access is disabled.");
            }
            csrfTokenRef.current = data.csrf_token || null;
            setUser(data.user);
            setSessionExpiredMsg("");
            return data.user;
        } finally {
            setActionLoading(false);
        }
    };

    const logout = async () => {
        try {
            await apiFetch(AUTH_ENDPOINTS.LOGOUT, {
                method: "POST",
                skipAuthRedirect: true,
            });
        } catch {
            // Even if network fails, clear client memory state
        } finally {
            csrfTokenRef.current = null;
            setUser(null);
            setSessionExpiredMsg("");
        }
    };

    const updateProfile = async ({ full_name, department, shift }) => {
        const res = await apiFetch(AUTH_ENDPOINTS.PROFILE, {
            method: "PUT",
            body: JSON.stringify({ full_name, department, shift }),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
            throw new Error(data.detail || "Failed to update profile.");
        }
        setUser(data.user);
        return data.user;
    };

    const changePassword = async (currentPassword, newPassword) => {
        const res = await apiFetch(AUTH_ENDPOINTS.CHANGE_PASSWORD, {
            method: "POST",
            body: JSON.stringify({
                current_password: currentPassword,
                new_password: newPassword,
            }),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
            throw new Error(data.detail || "Failed to change password.");
        }
        if (data.csrf_token) {
            csrfTokenRef.current = data.csrf_token;
        }
        return data.message;
    };

    const hasPermission = useCallback(
        (permission) => {
            if (!user || !Array.isArray(user.permissions)) return false;
            return user.permissions.includes(permission);
        },
        [user]
    );

    return (
        <AuthContext.Provider
            value={{
                user,
                isAuthenticated: Boolean(user),
                isAdmin: Boolean(user?.is_admin),
                hasPermission,
                loading: authLoading || actionLoading,
                authLoading,
                actionLoading,
                providers,
                sessionExpiredMsg,
                clearSessionExpiredMsg: () => setSessionExpiredMsg(""),
                refreshSession: restoreSession,
                bootstrapAdmin,
                login,
                requestLoginOtp,
                verifyLoginOtp,
                requestPasswordReset,
                verifyPasswordResetOtp,
                completePasswordReset,
                demoLogin,
                logout,
                updateProfile,
                changePassword,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error("useAuth must be used within an AuthProvider");
    }
    return context;
}
