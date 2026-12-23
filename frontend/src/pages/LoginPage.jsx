import { useState, useEffect } from "react";
import { useNavigate, useLocation, useSearchParams, Navigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { AUTH_ENDPOINTS } from "../config/api";
import {
    Cpu,
    Mail,
    Lock,
    Eye,
    EyeOff,
    ArrowRight,
    AlertCircle,
    CheckCircle2,
    Shield,
    Activity,
    KeyRound,
    HelpCircle,
    UserPlus,
    X,
    Info
} from "lucide-react";

const OAUTH_ERROR_MESSAGES = {
    google_not_configured: "Google Sign-In is not configured on the backend server (missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).",
    google_cancelled: "Google authentication was cancelled before completion.",
    google_state_invalid: "Google OAuth security state validation failed. Please try again.",
    google_verify_failed: "Unable to verify Google identity token.",
    account_not_registered: "Your Google email is not registered on this platform. Contact an Administrator to create your account.",
    account_inactive: "This account has been deactivated by an administrator.",
};

export default function LoginPage() {
    const {
        isAuthenticated,
        authLoading,
        loading,
        providers,
        sessionExpiredMsg,
        clearSessionExpiredMsg,
        bootstrapAdmin,
        login,
        requestLoginOtp,
        verifyLoginOtp,
        requestPasswordReset,
        verifyPasswordResetOtp,
        completePasswordReset,
        demoLogin,
    } = useAuth();

    const navigate = useNavigate();
    const location = useLocation();
    const [searchParams, setSearchParams] = useSearchParams();

    const from = location.state?.from?.pathname || "/dashboard";

    // Tab: "password" | "otp"
    const [authTab, setAuthTab] = useState("password");

    // Password login state (never prefilled with hardcoded credentials)
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [rememberMe, setRememberMe] = useState(false);

    // OTP login state
    const [otpEmail, setOtpEmail] = useState("");
    const [otpCode, setOtpCode] = useState("");
    const [otpSent, setOtpSent] = useState(false);
    const [otpCooldown, setOtpCooldown] = useState(0);

    // First-install Bootstrap Admin state
    const [bootName, setBootName] = useState("");
    const [bootEmail, setBootEmail] = useState("");
    const [bootDept, setBootDept] = useState("Edge AI & IoT Systems");
    const [bootPassword, setBootPassword] = useState("");
    const [bootConfirm, setBootConfirm] = useState("");

    // Banners
    const [error, setError] = useState("");
    const [infoBanner, setInfoBanner] = useState("");

    // Genuine 3-step Forgot Password modal state
    const [showForgotModal, setShowForgotModal] = useState(false);
    const [forgotStep, setForgotStep] = useState(1); // 1: Email, 2: Verify OTP, 3: New Password, 4: Done
    const [forgotEmail, setForgotEmail] = useState("");
    const [forgotOtp, setForgotOtp] = useState("");
    const [forgotResetToken, setForgotResetToken] = useState("");
    const [forgotNewPassword, setForgotNewPassword] = useState("");
    const [forgotConfirmPassword, setForgotConfirmPassword] = useState("");
    const [forgotError, setForgotError] = useState("");
    const [forgotInfo, setForgotInfo] = useState("");

    useEffect(() => {
        const oauthErr = searchParams.get("auth_error");
        if (oauthErr) {
            setError(OAUTH_ERROR_MESSAGES[oauthErr] || "Authentication error occurred.");
            searchParams.delete("auth_error");
            setSearchParams(searchParams, { replace: true });
        }
    }, [searchParams, setSearchParams]);

    useEffect(() => {
        if (otpCooldown <= 0) return;
        const timer = setInterval(() => {
            setOtpCooldown((prev) => (prev > 0 ? prev - 1 : 0));
        }, 1000);
        return () => clearInterval(timer);
    }, [otpCooldown]);

    if (!authLoading && isAuthenticated) {
        return <Navigate to="/dashboard" replace />;
    }

    const handlePasswordLogin = async (e) => {
        e.preventDefault();
        setError("");
        setInfoBanner("");
        clearSessionExpiredMsg();

        if (!email.trim() || !password) {
            setError("Please enter both your registered email and password.");
            return;
        }

        try {
            await login(email, password, rememberMe);
            navigate(from, { replace: true });
        } catch (err) {
            setError(err.message || "Authentication failed.");
        }
    };

    const handleRequestOtp = async (e) => {
        e.preventDefault();
        setError("");
        setInfoBanner("");
        if (!otpEmail.trim()) {
            setError("Enter your registered email address to receive an OTP.");
            return;
        }
        try {
            const msg = await requestLoginOtp(otpEmail);
            setOtpSent(true);
            setOtpCooldown(60);
            setInfoBanner(msg);
        } catch (err) {
            setError(err.message || "Failed to dispatch verification code.");
        }
    };

    const handleVerifyOtp = async (e) => {
        e.preventDefault();
        setError("");
        if (!otpCode.trim()) {
            setError("Enter the 6-digit verification code.");
            return;
        }
        try {
            await verifyLoginOtp(otpEmail, otpCode, rememberMe);
            navigate(from, { replace: true });
        } catch (err) {
            setError(err.message || "OTP verification failed.");
        }
    };

    const handleGoogleSignIn = () => {
        setError("");
        setInfoBanner("");
        if (!providers.google_enabled) {
            setError(OAUTH_ERROR_MESSAGES.google_not_configured);
            return;
        }
        window.location.href = AUTH_ENDPOINTS.GOOGLE_LOGIN;
    };

    const handleBootstrapSubmit = async (e) => {
        e.preventDefault();
        setError("");
        if (bootPassword !== bootConfirm) {
            setError("Passwords do not match.");
            return;
        }
        try {
            await bootstrapAdmin({
                full_name: bootName,
                email: bootEmail,
                password: bootPassword,
                department: bootDept,
            });
            navigate("/dashboard", { replace: true });
        } catch (err) {
            setError(err.message || "Administrator setup failed.");
        }
    };

    const handleDemo = async (role) => {
        setError("");
        try {
            await demoLogin(role);
            navigate("/dashboard", { replace: true });
        } catch (err) {
            setError(err.message || "Demo sign-in unavailable.");
        }
    };

    // Forgot Password Handlers
    const openForgotModal = () => {
        setShowForgotModal(true);
        setForgotStep(1);
        setForgotEmail(email || "");
        setForgotOtp("");
        setForgotResetToken("");
        setForgotNewPassword("");
        setForgotConfirmPassword("");
        setForgotError("");
        setForgotInfo("");
    };

    const handleForgotRequest = async (e) => {
        e.preventDefault();
        setForgotError("");
        setForgotInfo("");
        try {
            const msg = await requestPasswordReset(forgotEmail);
            setForgotInfo(msg);
            setForgotStep(2);
        } catch (err) {
            setForgotError(err.message || "Unable to send recovery OTP.");
        }
    };

    const handleForgotVerifyOtp = async (e) => {
        e.preventDefault();
        setForgotError("");
        try {
            const token = await verifyPasswordResetOtp(forgotEmail, forgotOtp);
            setForgotResetToken(token);
            setForgotInfo("Verification confirmed. Create a strong new password below.");
            setForgotStep(3);
        } catch (err) {
            setForgotError(err.message || "Invalid or expired OTP.");
        }
    };

    const handleForgotComplete = async (e) => {
        e.preventDefault();
        setForgotError("");
        if (forgotNewPassword !== forgotConfirmPassword) {
            setForgotError("New passwords do not match.");
            return;
        }
        try {
            const msg = await completePasswordReset(forgotEmail, forgotResetToken, forgotNewPassword);
            setForgotInfo(msg);
            setForgotStep(4);
        } catch (err) {
            setForgotError(err.message || "Failed to update password.");
        }
    };

    return (
        <div className="login-page">
            {/* LEFT SIDE: INDUSTRIAL VISUAL HERO */}
            <div className="login-hero-side">
                <div className="login-hero-bg"></div>
                <div className="login-hero-overlay"></div>

                <div className="login-hero-content">
                    <div className="login-brand">
                        <div className="login-logo-icon">
                            <Cpu size={26} />
                        </div>
                        <div className="login-brand-text">
                            <h2>ESA DASHBOARD</h2>
                            <span>Edge AI Based Predictive Maintenance</span>
                        </div>
                    </div>

                    <div className="login-hero-middle">
                        <div className="login-hero-pill">
                            <Activity size={14} />
                            <span>INDUSTRY 4.0 DIAGNOSTICS</span>
                        </div>
                        <h1>Intelligent Industrial Machinery Monitoring</h1>
                        <p>
                            Continuous multi-sensor telemetry, Edge AI degradation forecasting,
                            and prescriptive maintenance intervention for high-reliability factory assets.
                        </p>

                        <div className="login-feature-list">
                            <div className="login-feature-item">
                                <CheckCircle2 size={16} color="#00E5BF" />
                                <span>Live ESP32 vibration, temperature, humidity, current &amp; RPM telemetry</span>
                            </div>
                            <div className="login-feature-item">
                                <CheckCircle2 size={16} color="#00E5BF" />
                                <span>Automated root cause classification &amp; Remaining Useful Life (RUL)</span>
                            </div>
                            <div className="login-feature-item">
                                <CheckCircle2 size={16} color="#00E5BF" />
                                <span>Role-based access control &amp; server-validated security sessions</span>
                            </div>
                        </div>
                    </div>

                    <div className="login-hero-footer">
                        <span>Secured by HTTP-only Sessions, Argon2id Hashing &amp; ESP32 Edge Telemetry</span>
                    </div>
                </div>
            </div>

            {/* RIGHT SIDE: AUTHENTICATION CARD */}
            <div className="login-form-side">
                <div className="login-card">
                    <div className="login-card-header">
                        <div className="login-mobile-brand">
                            <Cpu size={22} color="#00E5BF" />
                            <span>ESA DASHBOARD</span>
                        </div>

                        {providers.needs_setup ? (
                            <>
                                <h2>Initial Administrator Setup</h2>
                                <p>Create the first Industrial Systems Architect account to initialize platform access.</p>
                            </>
                        ) : (
                            <>
                                <h2>Operator Sign In</h2>
                                <p>Authenticate to access real-time telemetry, alarms, and diagnostics.</p>
                            </>
                        )}
                    </div>

                    {sessionExpiredMsg && (
                        <div className="login-error-banner" role="alert">
                            <AlertCircle size={16} />
                            <span>{sessionExpiredMsg}</span>
                        </div>
                    )}

                    {error && (
                        <div className="login-error-banner" role="alert">
                            <AlertCircle size={16} />
                            <span>{error}</span>
                        </div>
                    )}

                    {infoBanner && (
                        <div className="login-info-banner" role="status">
                            <Info size={16} />
                            <span>{infoBanner}</span>
                        </div>
                    )}

                    {/* FIRST-INSTALL BOOTSTRAP MODE */}
                    {providers.needs_setup ? (
                        <form onSubmit={handleBootstrapSubmit} className="login-form">
                            <div className="login-field-group">
                                <label htmlFor="boot-name">Full Name</label>
                                <div className="login-input-wrapper">
                                    <UserPlus size={16} className="input-icon" />
                                    <input
                                        id="boot-name"
                                        type="text"
                                        value={bootName}
                                        onChange={(e) => setBootName(e.target.value)}
                                        placeholder="Administrator full name"
                                        required
                                    />
                                </div>
                            </div>

                            <div className="login-field-group">
                                <label htmlFor="boot-email">Administrator Email</label>
                                <div className="login-input-wrapper">
                                    <Mail size={16} className="input-icon" />
                                    <input
                                        id="boot-email"
                                        type="email"
                                        value={bootEmail}
                                        onChange={(e) => setBootEmail(e.target.value)}
                                        placeholder="admin@company.com"
                                        required
                                    />
                                </div>
                            </div>

                            <div className="login-field-group">
                                <label htmlFor="boot-dept">Department</label>
                                <div className="login-input-wrapper">
                                    <Shield size={16} className="input-icon" />
                                    <input
                                        id="boot-dept"
                                        type="text"
                                        value={bootDept}
                                        onChange={(e) => setBootDept(e.target.value)}
                                        required
                                    />
                                </div>
                            </div>

                            <div className="login-field-group">
                                <label htmlFor="boot-pass">Password (min 8 chars, letters + numbers)</label>
                                <div className="login-input-wrapper">
                                    <Lock size={16} className="input-icon" />
                                    <input
                                        id="boot-pass"
                                        type={showPassword ? "text" : "password"}
                                        value={bootPassword}
                                        onChange={(e) => setBootPassword(e.target.value)}
                                        placeholder="Create strong password"
                                        required
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPassword(!showPassword)}
                                        className="password-toggle-btn"
                                        aria-label={showPassword ? "Hide password" : "Show password"}
                                    >
                                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                    </button>
                                </div>
                            </div>

                            <div className="login-field-group">
                                <label htmlFor="boot-confirm">Confirm Password</label>
                                <div className="login-input-wrapper">
                                    <Lock size={16} className="input-icon" />
                                    <input
                                        id="boot-confirm"
                                        type="password"
                                        value={bootConfirm}
                                        onChange={(e) => setBootConfirm(e.target.value)}
                                        placeholder="Re-enter password"
                                        required
                                    />
                                </div>
                            </div>

                            <button type="submit" className="login-submit-btn" disabled={loading}>
                                {loading ? <span>Provisioning Administrator...</span> : (
                                    <>
                                        <span>Initialize Platform &amp; Sign In</span>
                                        <ArrowRight size={16} />
                                    </>
                                )}
                            </button>
                        </form>
                    ) : (
                        <>
                            {/* AUTHENTICATION METHOD TABS */}
                            <div className="auth-method-tabs" role="tablist" aria-label="Sign-in methods">
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={authTab === "password"}
                                    className={`auth-method-tab ${authTab === "password" ? "active" : ""}`}
                                    onClick={() => {
                                        setAuthTab("password");
                                        setError("");
                                        setInfoBanner("");
                                    }}
                                >
                                    <Lock size={14} />
                                    <span>Password</span>
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={authTab === "otp"}
                                    className={`auth-method-tab ${authTab === "otp" ? "active" : ""}`}
                                    onClick={() => {
                                        setAuthTab("otp");
                                        setError("");
                                        setInfoBanner("");
                                    }}
                                >
                                    <KeyRound size={14} />
                                    <span>Email OTP</span>
                                </button>
                            </div>

                            {/* TAB 1: EMAIL & PASSWORD */}
                            {authTab === "password" ? (
                                <form onSubmit={handlePasswordLogin} className="login-form">
                                    <div className="login-field-group">
                                        <label htmlFor="login-email">Registered Email Address</label>
                                        <div className="login-input-wrapper">
                                            <Mail size={16} className="input-icon" />
                                            <input
                                                id="login-email"
                                                type="email"
                                                value={email}
                                                onChange={(e) => setEmail(e.target.value)}
                                                placeholder="Enter your work email"
                                                required
                                                autoComplete="username"
                                            />
                                        </div>
                                    </div>

                                    <div className="login-field-group">
                                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                            <label htmlFor="login-password">Password</label>
                                            <button
                                                type="button"
                                                onClick={openForgotModal}
                                                className="login-forgot-link"
                                            >
                                                Forgot password?
                                            </button>
                                        </div>
                                        <div className="login-input-wrapper">
                                            <Lock size={16} className="input-icon" />
                                            <input
                                                id="login-password"
                                                type={showPassword ? "text" : "password"}
                                                value={password}
                                                onChange={(e) => setPassword(e.target.value)}
                                                placeholder="Enter your password"
                                                required
                                                autoComplete="current-password"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowPassword(!showPassword)}
                                                className="password-toggle-btn"
                                                aria-label={showPassword ? "Hide password" : "Show password"}
                                            >
                                                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                                            </button>
                                        </div>
                                    </div>

                                    <div className="login-options-row">
                                        <label className="remember-checkbox-label">
                                            <input
                                                type="checkbox"
                                                checked={rememberMe}
                                                onChange={(e) => setRememberMe(e.target.checked)}
                                            />
                                            <span>Remember this session</span>
                                        </label>
                                    </div>

                                    <button
                                        type="submit"
                                        className="login-submit-btn"
                                        disabled={loading}
                                    >
                                        {loading ? (
                                            <span>Verifying credentials...</span>
                                        ) : (
                                            <>
                                                <span>Sign In to Dashboard</span>
                                                <ArrowRight size={16} />
                                            </>
                                        )}
                                    </button>
                                </form>
                            ) : (
                                /* TAB 2: EMAIL OTP LOGIN */
                                <div className="login-form">
                                    <form onSubmit={otpSent ? handleVerifyOtp : handleRequestOtp} className="login-form">
                                        <div className="login-field-group">
                                            <label htmlFor="otp-email">Registered Email Address</label>
                                            <div className="login-input-wrapper">
                                                <Mail size={16} className="input-icon" />
                                                <input
                                                    id="otp-email"
                                                    type="email"
                                                    value={otpEmail}
                                                    onChange={(e) => setOtpEmail(e.target.value)}
                                                    placeholder="Enter your registered email"
                                                    required
                                                />
                                            </div>
                                        </div>

                                        {otpSent && (
                                            <>
                                                <div className="login-field-group">
                                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                                        <label htmlFor="otp-code">6-Digit Verification Code</label>
                                                        <button
                                                            type="button"
                                                            onClick={handleRequestOtp}
                                                            disabled={otpCooldown > 0 || loading}
                                                            className="login-forgot-link"
                                                        >
                                                            {otpCooldown > 0 ? `Resend in ${otpCooldown}s` : "Resend code"}
                                                        </button>
                                                    </div>
                                                    <div className="login-input-wrapper">
                                                        <KeyRound size={16} className="input-icon" />
                                                        <input
                                                            id="otp-code"
                                                            type="text"
                                                            inputMode="numeric"
                                                            maxLength={8}
                                                            value={otpCode}
                                                            onChange={(e) => setOtpCode(e.target.value)}
                                                            placeholder="Enter 6-digit OTP"
                                                            required
                                                        />
                                                    </div>
                                                </div>

                                                <div className="login-options-row">
                                                    <label className="remember-checkbox-label">
                                                        <input
                                                            type="checkbox"
                                                            checked={rememberMe}
                                                            onChange={(e) => setRememberMe(e.target.checked)}
                                                        />
                                                        <span>Remember this session</span>
                                                    </label>
                                                </div>
                                            </>
                                        )}

                                        <button
                                            type="submit"
                                            className="login-submit-btn"
                                            disabled={loading}
                                        >
                                            {loading ? (
                                                <span>Processing...</span>
                                            ) : otpSent ? (
                                                <>
                                                    <span>Verify OTP &amp; Sign In</span>
                                                    <ArrowRight size={16} />
                                                </>
                                            ) : (
                                                <>
                                                    <span>Send One-Time Code</span>
                                                    <ArrowRight size={16} />
                                                </>
                                            )}
                                        </button>
                                    </form>

                                    {providers.dev_console_otp && (
                                        <p className="demo-security-disclaimer" style={{ marginTop: "10px" }}>
                                            Development Notice: SMTP is not configured; check backend server console for test OTPs.
                                        </p>
                                    )}
                                </div>
                            )}

                            {/* FEDERATED GOOGLE SIGN-IN */}
                            <div className="login-divider">
                                <span>OR FEDERATED IDENTITY</span>
                            </div>

                            <button
                                type="button"
                                className="google-oauth-btn"
                                onClick={handleGoogleSignIn}
                                disabled={loading}
                            >
                                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                                    <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.8-5.5 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.9 1.5l2.7-2.6C16.9 3.2 14.7 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12S6.6 21.8 12 21.8c6.9 0 9.6-4.8 9.6-7.3 0-.5-.1-.9-.1-1.3H12z"/>
                                </svg>
                                <span>Continue with Google</span>
                            </button>

                            {/* EXPLICITLY ENABLED NON-ADMIN DEMO ACCESS */}
                            {providers.demo_enabled && (
                                <div className="login-demo-section">
                                    <div className="login-divider">
                                        <span>SANDBOX DEMO ACCESS</span>
                                    </div>
                                    <div className="demo-accounts-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
                                        <button
                                            type="button"
                                            onClick={() => handleDemo("engineer")}
                                            className="demo-account-chip"
                                            disabled={loading}
                                        >
                                            <span className="demo-chip-role">Demo Engineer</span>
                                            <span className="demo-chip-email">Diagnostics (Non-Admin)</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDemo("operator")}
                                            className="demo-account-chip"
                                            disabled={loading}
                                        >
                                            <span className="demo-chip-role">Demo Operations</span>
                                            <span className="demo-chip-email">Read-Only Fleet</span>
                                        </button>
                                    </div>
                                </div>
                            )}

                            <p className="demo-security-disclaimer">
                                <Shield size={12} style={{ display: "inline", marginRight: "4px" }} />
                                Accounts are provisioned exclusively by an Administrator.
                            </p>
                        </>
                    )}
                </div>
            </div>

            {/* GENUINE 3-STEP FORGOT PASSWORD MODAL */}
            {showForgotModal && (
                <div className="modal-backdrop" onClick={() => setShowForgotModal(false)}>
                    <div className="modal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="forgot-title">
                        <div className="modal-header">
                            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                <HelpCircle size={20} color="#00E5BF" />
                                <h3 id="forgot-title" style={{ margin: 0, color: "#F8FAFC" }}>Account Password Recovery</h3>
                            </div>
                            <button
                                type="button"
                                className="modal-close-btn"
                                onClick={() => setShowForgotModal(false)}
                                aria-label="Close modal"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        {forgotError && (
                            <div className="login-error-banner" role="alert" style={{ marginBottom: "14px" }}>
                                <AlertCircle size={15} />
                                <span>{forgotError}</span>
                            </div>
                        )}

                        {forgotInfo && (
                            <div className="login-info-banner" role="status" style={{ marginBottom: "14px" }}>
                                <CheckCircle2 size={15} />
                                <span>{forgotInfo}</span>
                            </div>
                        )}

                        {forgotStep === 1 && (
                            <form onSubmit={handleForgotRequest} className="modal-form">
                                <p style={{ fontSize: "13px", color: "#94A3B8", margin: 0 }}>
                                    Enter your registered email address to receive a single-use verification OTP.
                                </p>
                                <div className="form-group">
                                    <label htmlFor="forgot-email">Registered Email</label>
                                    <input
                                        id="forgot-email"
                                        type="email"
                                        value={forgotEmail}
                                        onChange={(e) => setForgotEmail(e.target.value)}
                                        placeholder="you@organization.com"
                                        required
                                    />
                                </div>
                                <div className="modal-actions">
                                    <button type="button" className="btn-secondary" onClick={() => setShowForgotModal(false)}>
                                        Cancel
                                    </button>
                                    <button type="submit" className="login-submit-btn" style={{ width: "auto" }} disabled={loading}>
                                        {loading ? "Sending..." : "Send Recovery OTP"}
                                    </button>
                                </div>
                            </form>
                        )}

                        {forgotStep === 2 && (
                            <form onSubmit={handleForgotVerifyOtp} className="modal-form">
                                <div className="form-group">
                                    <label htmlFor="forgot-otp">Enter 6-Digit Email OTP</label>
                                    <input
                                        id="forgot-otp"
                                        type="text"
                                        inputMode="numeric"
                                        maxLength={8}
                                        value={forgotOtp}
                                        onChange={(e) => setForgotOtp(e.target.value)}
                                        placeholder="6-digit code"
                                        required
                                    />
                                </div>
                                <div className="modal-actions">
                                    <button type="button" className="btn-secondary" onClick={() => setForgotStep(1)}>
                                        Back
                                    </button>
                                    <button type="submit" className="login-submit-btn" style={{ width: "auto" }} disabled={loading}>
                                        {loading ? "Verifying..." : "Verify Code"}
                                    </button>
                                </div>
                            </form>
                        )}

                        {forgotStep === 3 && (
                            <form onSubmit={handleForgotComplete} className="modal-form">
                                <div className="form-group">
                                    <label htmlFor="forgot-new-pw">New Password (min 8 chars, letters + numbers)</label>
                                    <input
                                        id="forgot-new-pw"
                                        type="password"
                                        value={forgotNewPassword}
                                        onChange={(e) => setForgotNewPassword(e.target.value)}
                                        required
                                    />
                                </div>
                                <div className="form-group">
                                    <label htmlFor="forgot-confirm-pw">Confirm New Password</label>
                                    <input
                                        id="forgot-confirm-pw"
                                        type="password"
                                        value={forgotConfirmPassword}
                                        onChange={(e) => setForgotConfirmPassword(e.target.value)}
                                        required
                                    />
                                </div>
                                <div className="modal-actions">
                                    <button type="button" className="btn-secondary" onClick={() => setShowForgotModal(false)}>
                                        Cancel
                                    </button>
                                    <button type="submit" className="login-submit-btn" style={{ width: "auto" }} disabled={loading}>
                                        {loading ? "Updating..." : "Reset Password"}
                                    </button>
                                </div>
                            </form>
                        )}

                        {forgotStep === 4 && (
                            <div className="modal-form">
                                <p style={{ fontSize: "13px", color: "#CBD5E1", margin: 0 }}>
                                    Your password has been updated and prior active sessions have been revoked.
                                </p>
                                <button
                                    type="button"
                                    className="login-submit-btn"
                                    onClick={() => setShowForgotModal(false)}
                                >
                                    Return to Sign In
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
