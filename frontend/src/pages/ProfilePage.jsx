import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import {
    User,
    Shield,
    Mail,
    Briefcase,
    Clock,
    MapPin,
    CheckCircle2,
    Save,
    LogOut,
    Lock,
    AlertCircle
} from "lucide-react";

const CAPABILITY_CATALOG = [
    { key: "view_telemetry", label: "Real-time Telemetry Polling", scope: "All 8 Monitored Assets" },
    { key: "view_machines", label: "Machinery Fleet Access", scope: "Asset Catalog & Specs" },
    { key: "acknowledge_alerts", label: "Diagnostic Alarm Acknowledgment", scope: "Alarm Console" },
    { key: "view_prognostics", label: "AI Prognostics & RUL Endpoints", scope: "Predictive Inference" },
    { key: "manage_maintenance", label: "Create & Manage Work Orders", scope: "Maintenance Module" },
    { key: "simulate_faults", label: "Fault Injection Simulation", scope: "Demo & Testing Rig" },
    { key: "manage_users", label: "User & Role Provisioning", scope: "Administrator Console" },
];

export default function ProfilePage() {
    const { user, hasPermission, updateProfile, changePassword, logout } = useAuth();
    const navigate = useNavigate();

    const [name, setName] = useState(user?.name || "");
    const [department, setDepartment] = useState(user?.department || "");
    const [shift, setShift] = useState(user?.shift || "Shift A (07:00 - 15:30)");
    const [saveMsg, setSaveMsg] = useState("");
    const [saveErr, setSaveErr] = useState("");
    const [savingProfile, setSavingProfile] = useState(false);

    // Password Change State
    const [currentPw, setCurrentPw] = useState("");
    const [newPw, setNewPw] = useState("");
    const [confirmPw, setConfirmPw] = useState("");
    const [pwMsg, setPwMsg] = useState("");
    const [pwErr, setPwErr] = useState("");
    const [savingPw, setSavingPw] = useState(false);

    useEffect(() => {
        if (user) {
            setName(user.name || "");
            setDepartment(user.department || "");
            setShift(user.shift || "Shift A (07:00 - 15:30)");
        }
    }, [user]);

    const handleSave = async (e) => {
        e.preventDefault();
        setSaveMsg("");
        setSaveErr("");
        setSavingProfile(true);
        try {
            await updateProfile({ full_name: name, department, shift });
            setSaveMsg("Profile details updated on server.");
            setTimeout(() => setSaveMsg(""), 3500);
        } catch (err) {
            setSaveErr(err.message || "Unable to save profile changes.");
        } finally {
            setSavingProfile(false);
        }
    };

    const handlePasswordUpdate = async (e) => {
        e.preventDefault();
        setPwMsg("");
        setPwErr("");
        if (newPw !== confirmPw) {
            setPwErr("New passwords do not match.");
            return;
        }
        setSavingPw(true);
        try {
            const msg = await changePassword(currentPw, newPw);
            setPwMsg(msg);
            setCurrentPw("");
            setNewPw("");
            setConfirmPw("");
        } catch (err) {
            setPwErr(err.message || "Failed to update password.");
        } finally {
            setSavingPw(false);
        }
    };

    const handleLogout = async () => {
        await logout();
        navigate("/login", { replace: true });
    };

    return (
        <div className="dashboard-content profile-page">
            {/* PAGE HEADER */}
            <div className="fleet-header-block">
                <div>
                    <div className="section-kicker">
                        <User size={13} /> OPERATOR IDENTITY &amp; RBAC
                    </div>
                    <h1>Engineer Profile &amp; Credentials</h1>
                    <p>
                        Server-verified operator credentials, assigned factory bays, active shift schedule, and enforced role permissions.
                    </p>
                </div>
            </div>

            <div className="profile-grid">
                {/* LEFT: IDENTITY CARD */}
                <div className="dashboard-section profile-identity-card">
                    <div className="profile-avatar-large">
                        {user?.avatar || "OP"}
                    </div>

                    <h2>{user?.name || "Operator"}</h2>
                    <span className="profile-badge-pill">{user?.role}</span>

                    <div className="profile-meta-list">
                        <div className="pml-item">
                            <Mail size={15} color="#00E5BF" />
                            <span>{user?.email}</span>
                        </div>
                        <div className="pml-item">
                            <Briefcase size={15} color="#8B5CF6" />
                            <span>{user?.department}</span>
                        </div>
                        <div className="pml-item">
                            <Clock size={15} color="#F59E0B" />
                            <span>{shift}</span>
                        </div>
                        <div className="pml-item">
                            <MapPin size={15} color="#10B981" />
                            <span>Bays A, B, C &amp; D (All 8 Units)</span>
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={handleLogout}
                        className="profile-logout-btn"
                    >
                        <LogOut size={16} />
                        <span>Sign Out of Platform</span>
                    </button>
                </div>

                {/* RIGHT: EDIT DETAILS, PASSWORD & PERMISSIONS */}
                <div className="profile-details-col">
                    {/* EDIT FORM */}
                    <div className="dashboard-section">
                        <div className="section-header">
                            <div>
                                <div className="section-kicker">
                                    <Shield size={13} /> ACCOUNT INFORMATION
                                </div>
                                <h3>Operator Profile Details</h3>
                            </div>
                        </div>

                        {saveMsg && (
                            <div className="profile-success-banner">
                                <CheckCircle2 size={16} />
                                <span>{saveMsg}</span>
                            </div>
                        )}

                        {saveErr && (
                            <div className="login-error-banner" style={{ marginBottom: "14px" }}>
                                <AlertCircle size={16} />
                                <span>{saveErr}</span>
                            </div>
                        )}

                        <form onSubmit={handleSave} className="profile-form">
                            <div className="form-row-2">
                                <div className="form-group">
                                    <label>Full Name</label>
                                    <input
                                        type="text"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        disabled={user?.is_demo}
                                        required
                                    />
                                </div>

                                <div className="form-group">
                                    <label>Registered Email (Admin Managed)</label>
                                    <input
                                        type="email"
                                        value={user?.email || ""}
                                        disabled
                                        style={{ opacity: 0.7, cursor: "not-allowed" }}
                                    />
                                </div>
                            </div>

                            <div className="form-row-2">
                                <div className="form-group">
                                    <label>Department / Plant Division</label>
                                    <input
                                        type="text"
                                        value={department}
                                        onChange={(e) => setDepartment(e.target.value)}
                                        disabled={user?.is_demo}
                                        required
                                    />
                                </div>

                                <div className="form-group">
                                    <label>Assigned Plant Shift</label>
                                    <select
                                        value={shift}
                                        onChange={(e) => setShift(e.target.value)}
                                        disabled={user?.is_demo}
                                    >
                                        <option value="Shift A (07:00 - 15:30)">Shift A (07:00 - 15:30)</option>
                                        <option value="Shift B (15:00 - 23:30)">Shift B (15:00 - 23:30)</option>
                                        <option value="Shift C (23:00 - 07:30)">Shift C (23:00 - 07:30)</option>
                                    </select>
                                </div>
                            </div>

                            {!user?.is_demo && (
                                <button
                                    type="submit"
                                    className="login-submit-btn"
                                    style={{ width: "auto", minWidth: "180px", alignSelf: "flex-start" }}
                                    disabled={savingProfile}
                                >
                                    <Save size={15} />
                                    <span>{savingProfile ? "Saving..." : "Save Changes"}</span>
                                </button>
                            )}
                        </form>
                    </div>

                    {/* CHANGE PASSWORD */}
                    {!user?.is_demo && (
                        <div className="dashboard-section">
                            <div className="section-header">
                                <div>
                                    <div className="section-kicker">
                                        <Lock size={13} /> CREDENTIAL SECURITY
                                    </div>
                                    <h3>Change Account Password</h3>
                                </div>
                            </div>

                            {pwMsg && (
                                <div className="profile-success-banner">
                                    <CheckCircle2 size={16} />
                                    <span>{pwMsg}</span>
                                </div>
                            )}

                            {pwErr && (
                                <div className="login-error-banner" style={{ marginBottom: "14px" }}>
                                    <AlertCircle size={16} />
                                    <span>{pwErr}</span>
                                </div>
                            )}

                            <form onSubmit={handlePasswordUpdate} className="profile-form">
                                <div className="form-group">
                                    <label>Current Password</label>
                                    <input
                                        type="password"
                                        value={currentPw}
                                        onChange={(e) => setCurrentPw(e.target.value)}
                                        required
                                    />
                                </div>
                                <div className="form-row-2">
                                    <div className="form-group">
                                        <label>New Password (min 8 chars, letters + numbers)</label>
                                        <input
                                            type="password"
                                            value={newPw}
                                            onChange={(e) => setNewPw(e.target.value)}
                                            required
                                        />
                                    </div>
                                    <div className="form-group">
                                        <label>Confirm New Password</label>
                                        <input
                                            type="password"
                                            value={confirmPw}
                                            onChange={(e) => setConfirmPw(e.target.value)}
                                            required
                                        />
                                    </div>
                                </div>
                                <button
                                    type="submit"
                                    className="login-submit-btn"
                                    style={{ width: "auto", minWidth: "200px", alignSelf: "flex-start" }}
                                    disabled={savingPw}
                                >
                                    <Lock size={15} />
                                    <span>{savingPw ? "Updating..." : "Update Password"}</span>
                                </button>
                            </form>
                        </div>
                    )}

                    {/* RBAC PERMISSIONS */}
                    <div className="dashboard-section">
                        <div className="section-header">
                            <div>
                                <div className="section-kicker">
                                    <Shield size={13} /> SECURITY &amp; AUTHORIZATION
                                </div>
                                <h3>Server-Enforced Role Permissions ({user?.role})</h3>
                            </div>
                        </div>

                        <div className="rbac-table-wrapper">
                            <table className="rbac-table">
                                <thead>
                                    <tr>
                                        <th>Platform Capability</th>
                                        <th>Scope</th>
                                        <th>Permission State</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {CAPABILITY_CATALOG.map((cap) => {
                                        const granted = hasPermission(cap.key);
                                        return (
                                            <tr key={cap.key}>
                                                <td>{cap.label}</td>
                                                <td>{cap.scope}</td>
                                                <td>
                                                    {granted ? (
                                                        <span className="rbac-granted">✓ Granted</span>
                                                    ) : (
                                                        <span className="rbac-admin">Restricted</span>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
