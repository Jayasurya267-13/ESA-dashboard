import { useState, useEffect, useCallback } from "react";
import {
    Users,
    UserPlus,
    Shield,
    KeyRound,
    LogOut,
    Trash2,
    Edit3,
    CheckCircle2,
    AlertCircle,
    X,
    FileClock,
    RefreshCw
} from "lucide-react";
import { AUTH_ENDPOINTS, apiFetch } from "../config/api";
import { useAuth } from "../auth/AuthContext";

const ROLE_OPTIONS = [
    "Senior Maintenance Engineer",
    "Plant Operations Lead",
    "Industrial Systems Architect"
];

export default function AdminUsersPage() {
    const { user: currentUser } = useAuth();
    const [activeTab, setActiveTab] = useState("users"); // "users" | "audit"
    const [users, setUsers] = useState([]);
    const [auditLogs, setAuditLogs] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [banner, setBanner] = useState("");

    // Create User modal
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [createForm, setCreateForm] = useState({
        full_name: "",
        email: "",
        password: "",
        department: "Mechanical Reliability",
        role: "Senior Maintenance Engineer",
        shift: "Shift A (07:00 - 15:30)",
        is_active: true,
    });

    // Edit User modal
    const [editingUser, setEditingUser] = useState(null);
    const [editForm, setEditForm] = useState({
        full_name: "",
        department: "",
        role: "",
        shift: "",
        is_active: true,
    });

    // Reset Password modal
    const [resetTarget, setResetTarget] = useState(null);
    const [newUserPassword, setNewUserPassword] = useState("");

    // Delete confirm modal
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [submitting, setSubmitting] = useState(false);

    const loadData = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const [usersRes, auditRes] = await Promise.all([
                apiFetch(AUTH_ENDPOINTS.ADMIN_USERS),
                apiFetch(AUTH_ENDPOINTS.ADMIN_AUDIT),
            ]);
            if (usersRes.ok) {
                setUsers(await usersRes.json());
            } else {
                const err = await usersRes.json().catch(() => ({}));
                setError(err.detail || "Unable to fetch user roster.");
            }
            if (auditRes.ok) {
                setAuditLogs(await auditRes.json());
            }
        } catch {
            setError("Network error communicating with backend authentication service.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const showSuccessBanner = (msg) => {
        setBanner(msg);
        setTimeout(() => setBanner(""), 4500);
    };

    const handleCreateUser = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        setError("");
        try {
            const res = await apiFetch(AUTH_ENDPOINTS.ADMIN_USERS, {
                method: "POST",
                body: JSON.stringify(createForm),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.detail || "Failed to create account.");
            }
            setShowCreateModal(false);
            setCreateForm({
                full_name: "",
                email: "",
                password: "",
                department: "Mechanical Reliability",
                role: "Senior Maintenance Engineer",
                shift: "Shift A (07:00 - 15:30)",
                is_active: true,
            });
            showSuccessBanner(`Account created for ${data.full_name} (${data.role}).`);
            await loadData();
        } catch (err) {
            setError(err.message);
        } finally {
            setSubmitting(false);
        }
    };

    const openEditModal = (u) => {
        setEditingUser(u);
        setEditForm({
            full_name: u.full_name,
            department: u.department,
            role: u.role,
            shift: u.shift || "Shift A (07:00 - 15:30)",
            is_active: u.is_active,
        });
    };

    const handleEditSubmit = async (e) => {
        e.preventDefault();
        if (!editingUser) return;
        setSubmitting(true);
        setError("");
        try {
            const res = await apiFetch(`${AUTH_ENDPOINTS.ADMIN_USERS}/${editingUser.id}`, {
                method: "PUT",
                body: JSON.stringify(editForm),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.detail || "Failed to update user.");
            }
            setEditingUser(null);
            showSuccessBanner(`Updated account details for ${data.email}.`);
            await loadData();
        } catch (err) {
            setError(err.message);
        } finally {
            setSubmitting(false);
        }
    };

    const handleResetPassword = async (e) => {
        e.preventDefault();
        if (!resetTarget) return;
        setSubmitting(true);
        setError("");
        try {
            const res = await apiFetch(`${AUTH_ENDPOINTS.ADMIN_USERS}/${resetTarget.id}/reset-password`, {
                method: "POST",
                body: JSON.stringify({ new_password: newUserPassword }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.detail || "Password reset failed.");
            }
            setResetTarget(null);
            setNewUserPassword("");
            showSuccessBanner(data.message || "Password reset and active sessions revoked.");
            await loadData();
        } catch (err) {
            setError(err.message);
        } finally {
            setSubmitting(false);
        }
    };

    const handleRevokeSessions = async (targetUser) => {
        setError("");
        try {
            const res = await apiFetch(`${AUTH_ENDPOINTS.ADMIN_USERS}/${targetUser.id}/revoke-sessions`, {
                method: "POST",
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.detail || "Unable to revoke sessions.");
            }
            showSuccessBanner(data.message);
            await loadData();
        } catch (err) {
            setError(err.message);
        }
    };

    const handleDeleteUser = async () => {
        if (!deleteTarget) return;
        setSubmitting(true);
        setError("");
        try {
            const res = await apiFetch(`${AUTH_ENDPOINTS.ADMIN_USERS}/${deleteTarget.id}`, {
                method: "DELETE",
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.detail || "Unable to delete user.");
            }
            setDeleteTarget(null);
            showSuccessBanner(data.message);
            await loadData();
        } catch (err) {
            setError(err.message);
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="dashboard-content admin-users-page">
            <div className="fleet-header-block">
                <div>
                    <div className="section-kicker">
                        <Shield size={13} /> ADMINISTRATOR ACCESS CONTROL
                    </div>
                    <h1>User &amp; Role Management</h1>
                    <p>
                        Provision authorized engineers, manage role permissions, revoke active sessions, and review security audit events.
                    </p>
                </div>

                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                    <button type="button" className="btn-secondary" onClick={loadData} disabled={loading}>
                        <RefreshCw size={15} />
                        <span>Refresh</span>
                    </button>
                    <button type="button" className="create-order-btn" onClick={() => setShowCreateModal(true)}>
                        <UserPlus size={16} />
                        <span>Register User</span>
                    </button>
                </div>
            </div>

            {error && (
                <div className="login-error-banner" role="alert" style={{ marginBottom: "18px" }}>
                    <AlertCircle size={16} />
                    <span>{error}</span>
                </div>
            )}

            {banner && (
                <div className="profile-success-banner" role="status" style={{ marginBottom: "18px" }}>
                    <CheckCircle2 size={16} />
                    <span>{banner}</span>
                </div>
            )}

            <div className="fleet-controls-bar" style={{ marginBottom: "18px" }}>
                <div className="category-tabs">
                    <button
                        type="button"
                        className={`category-tab ${activeTab === "users" ? "active" : ""}`}
                        onClick={() => setActiveTab("users")}
                    >
                        <Users size={14} style={{ display: "inline", marginRight: "6px" }} />
                        Registered Users ({users.length})
                    </button>
                    <button
                        type="button"
                        className={`category-tab ${activeTab === "audit" ? "active" : ""}`}
                        onClick={() => setActiveTab("audit")}
                    >
                        <FileClock size={14} style={{ display: "inline", marginRight: "6px" }} />
                        Security Audit Log ({auditLogs.length})
                    </button>
                </div>
            </div>

            {activeTab === "users" ? (
                <div className="dashboard-section">
                    <div className="table-responsive">
                        <table className="alerts-table">
                            <thead>
                                <tr>
                                    <th>User</th>
                                    <th>Email</th>
                                    <th>Designation / Role</th>
                                    <th>Department</th>
                                    <th>Status</th>
                                    <th>Last Login</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {loading ? (
                                    <tr>
                                        <td colSpan="7" style={{ textAlign: "center", padding: "36px", color: "#94A3B8" }}>
                                            Loading registered platform accounts...
                                        </td>
                                    </tr>
                                ) : users.length === 0 ? (
                                    <tr>
                                        <td colSpan="7" style={{ textAlign: "center", padding: "36px", color: "#94A3B8" }}>
                                            No user accounts registered.
                                        </td>
                                    </tr>
                                ) : (
                                    users.map((u) => {
                                        const isSelf = currentUser?.id === u.id;
                                        return (
                                            <tr key={u.id}>
                                                <td>
                                                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                                        <div className="user-avatar-pill" style={{ width: "30px", height: "30px" }}>
                                                            {u.avatar}
                                                        </div>
                                                        <div>
                                                            <strong style={{ color: "#F8FAFC", display: "block" }}>
                                                                {u.full_name} {isSelf && <small style={{ color: "#00E5BF" }}>(You)</small>}
                                                            </strong>
                                                            {u.is_demo && <small style={{ color: "#F59E0B" }}>Sandbox Demo</small>}
                                                        </div>
                                                    </div>
                                                </td>
                                                <td><code className="alert-id-code">{u.email}</code></td>
                                                <td>
                                                    <span className="profile-role-badge">{u.role}</span>
                                                </td>
                                                <td>{u.department}</td>
                                                <td>
                                                    <span className={`alert-status-badge ${u.is_active ? "asb-resolved" : "asb-active"}`}>
                                                        {u.is_active ? "Active" : "Deactivated"}
                                                    </span>
                                                </td>
                                                <td style={{ fontSize: "12px", color: "#94A3B8" }}>
                                                    {u.last_login_at ? new Date(u.last_login_at).toLocaleString() : "Never"}
                                                </td>
                                                <td>
                                                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                                                        <button
                                                            type="button"
                                                            className="btn-secondary"
                                                            style={{ padding: "5px 9px", fontSize: "11.5px" }}
                                                            onClick={() => openEditModal(u)}
                                                            title="Edit user role & status"
                                                        >
                                                            <Edit3 size={13} />
                                                            <span>Edit</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn-secondary"
                                                            style={{ padding: "5px 9px", fontSize: "11.5px" }}
                                                            onClick={() => {
                                                                setResetTarget(u);
                                                                setNewUserPassword("");
                                                            }}
                                                            title="Reset password"
                                                        >
                                                            <KeyRound size={13} />
                                                            <span>Reset PW</span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn-secondary"
                                                            style={{ padding: "5px 9px", fontSize: "11.5px" }}
                                                            onClick={() => handleRevokeSessions(u)}
                                                            title="Revoke active sessions"
                                                        >
                                                            <LogOut size={13} />
                                                            <span>Revoke</span>
                                                        </button>
                                                        {!isSelf && (
                                                            <button
                                                                type="button"
                                                                className="btn-secondary"
                                                                style={{
                                                                    padding: "5px 9px",
                                                                    fontSize: "11.5px",
                                                                    borderColor: "rgba(239, 68, 68, 0.3)",
                                                                    color: "#EF4444",
                                                                }}
                                                                onClick={() => setDeleteTarget(u)}
                                                                title="Delete user account"
                                                            >
                                                                <Trash2 size={13} />
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            ) : (
                <div className="dashboard-section">
                    <div className="table-responsive">
                        <table className="alerts-table">
                            <thead>
                                <tr>
                                    <th>Timestamp</th>
                                    <th>Actor</th>
                                    <th>Action</th>
                                    <th>Target</th>
                                    <th>Result</th>
                                    <th>IP Address</th>
                                    <th>Detail</th>
                                </tr>
                            </thead>
                            <tbody>
                                {auditLogs.length === 0 ? (
                                    <tr>
                                        <td colSpan="7" style={{ textAlign: "center", padding: "36px", color: "#94A3B8" }}>
                                            No security audit entries recorded yet.
                                        </td>
                                    </tr>
                                ) : (
                                    auditLogs.map((log) => (
                                        <tr key={log.id}>
                                            <td style={{ fontSize: "12px", color: "#94A3B8" }}>
                                                {log.created_at ? new Date(log.created_at).toLocaleString() : "--"}
                                            </td>
                                            <td>{log.actor_email || "System"}</td>
                                            <td><code className="alert-id-code">{log.action}</code></td>
                                            <td>{log.target || "--"}</td>
                                            <td>
                                                <span className={`alert-status-badge ${log.status === "success" ? "asb-resolved" : "asb-active"}`}>
                                                    {log.status}
                                                </span>
                                            </td>
                                            <td style={{ fontSize: "12px", color: "#64748B" }}>{log.ip_address || "--"}</td>
                                            <td style={{ fontSize: "12px", color: "#CBD5E1" }}>{log.detail || "--"}</td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* CREATE USER MODAL */}
            {showCreateModal && (
                <div className="modal-backdrop" onClick={() => setShowCreateModal(false)}>
                    <div className="modal-card modal-large" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3>Register New Authorized Operator</h3>
                            <button type="button" className="modal-close-btn" onClick={() => setShowCreateModal(false)} aria-label="Close">
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleCreateUser} className="modal-form">
                            <div className="form-row-2">
                                <div className="form-group">
                                    <label>Full Name</label>
                                    <input
                                        type="text"
                                        value={createForm.full_name}
                                        onChange={(e) => setCreateForm({ ...createForm, full_name: e.target.value })}
                                        required
                                    />
                                </div>
                                <div className="form-group">
                                    <label>Email Address</label>
                                    <input
                                        type="email"
                                        value={createForm.email}
                                        onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                                        required
                                    />
                                </div>
                            </div>

                            <div className="form-row-2">
                                <div className="form-group">
                                    <label>Designation / Role</label>
                                    <select
                                        value={createForm.role}
                                        onChange={(e) => setCreateForm({ ...createForm, role: e.target.value })}
                                    >
                                        {ROLE_OPTIONS.map((r) => (
                                            <option key={r} value={r}>{r}</option>
                                        ))}
                                    </select>
                                </div>
                                <div className="form-group">
                                    <label>Department</label>
                                    <input
                                        type="text"
                                        value={createForm.department}
                                        onChange={(e) => setCreateForm({ ...createForm, department: e.target.value })}
                                        required
                                    />
                                </div>
                            </div>

                            <div className="form-row-2">
                                <div className="form-group">
                                    <label>Initial Password (min 8 chars, letters + numbers)</label>
                                    <input
                                        type="password"
                                        value={createForm.password}
                                        onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                                        required
                                    />
                                </div>
                                <div className="form-group">
                                    <label>Assigned Shift</label>
                                    <input
                                        type="text"
                                        value={createForm.shift}
                                        onChange={(e) => setCreateForm({ ...createForm, shift: e.target.value })}
                                    />
                                </div>
                            </div>

                            <div className="modal-actions">
                                <button type="button" className="btn-secondary" onClick={() => setShowCreateModal(false)}>
                                    Cancel
                                </button>
                                <button type="submit" className="login-submit-btn" style={{ width: "auto" }} disabled={submitting}>
                                    {submitting ? "Creating..." : "Create User Account"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* EDIT USER MODAL */}
            {editingUser && (
                <div className="modal-backdrop" onClick={() => setEditingUser(null)}>
                    <div className="modal-card modal-large" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3>Edit User: {editingUser.email}</h3>
                            <button type="button" className="modal-close-btn" onClick={() => setEditingUser(null)} aria-label="Close">
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleEditSubmit} className="modal-form">
                            <div className="form-row-2">
                                <div className="form-group">
                                    <label>Full Name</label>
                                    <input
                                        type="text"
                                        value={editForm.full_name}
                                        onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
                                        required
                                    />
                                </div>
                                <div className="form-group">
                                    <label>Department</label>
                                    <input
                                        type="text"
                                        value={editForm.department}
                                        onChange={(e) => setEditForm({ ...editForm, department: e.target.value })}
                                        required
                                    />
                                </div>
                            </div>

                            <div className="form-row-2">
                                <div className="form-group">
                                    <label>Designation / Role</label>
                                    <select
                                        value={editForm.role}
                                        onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}
                                    >
                                        {ROLE_OPTIONS.map((r) => (
                                            <option key={r} value={r}>{r}</option>
                                        ))}
                                    </select>
                                </div>
                                <div className="form-group">
                                    <label>Account Status</label>
                                    <select
                                        value={editForm.is_active ? "active" : "inactive"}
                                        onChange={(e) => setEditForm({ ...editForm, is_active: e.target.value === "active" })}
                                    >
                                        <option value="active">Active</option>
                                        <option value="inactive">Deactivated</option>
                                    </select>
                                </div>
                            </div>

                            <div className="modal-actions">
                                <button type="button" className="btn-secondary" onClick={() => setEditingUser(null)}>
                                    Cancel
                                </button>
                                <button type="submit" className="login-submit-btn" style={{ width: "auto" }} disabled={submitting}>
                                    {submitting ? "Saving..." : "Save Changes"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* RESET PASSWORD MODAL */}
            {resetTarget && (
                <div className="modal-backdrop" onClick={() => setResetTarget(null)}>
                    <div className="modal-card" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3>Reset Password for {resetTarget.full_name}</h3>
                            <button type="button" className="modal-close-btn" onClick={() => setResetTarget(null)} aria-label="Close">
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleResetPassword} className="modal-form">
                            <p style={{ fontSize: "12.5px", color: "#94A3B8", margin: 0 }}>
                                Setting a new password will immediately revoke all active sessions for <strong>{resetTarget.email}</strong>.
                            </p>
                            <div className="form-group">
                                <label>New Password (min 8 chars, letters + numbers)</label>
                                <input
                                    type="password"
                                    value={newUserPassword}
                                    onChange={(e) => setNewUserPassword(e.target.value)}
                                    required
                                />
                            </div>
                            <div className="modal-actions">
                                <button type="button" className="btn-secondary" onClick={() => setResetTarget(null)}>
                                    Cancel
                                </button>
                                <button type="submit" className="login-submit-btn" style={{ width: "auto" }} disabled={submitting}>
                                    {submitting ? "Resetting..." : "Confirm Password Reset"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* DELETE USER CONFIRM MODAL */}
            {deleteTarget && (
                <div className="modal-backdrop" onClick={() => setDeleteTarget(null)}>
                    <div className="modal-card" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h3>Delete Account</h3>
                            <button type="button" className="modal-close-btn" onClick={() => setDeleteTarget(null)} aria-label="Close">
                                <X size={18} />
                            </button>
                        </div>
                        <p style={{ fontSize: "13px", color: "#CBD5E1", lineHeight: 1.5, margin: "0 0 18px" }}>
                            Are you sure you want to permanently remove <strong>{deleteTarget.full_name}</strong> ({deleteTarget.email})?
                            All sessions for this account will be deleted.
                        </p>
                        <div className="modal-actions">
                            <button type="button" className="btn-secondary" onClick={() => setDeleteTarget(null)}>
                                Cancel
                            </button>
                            <button
                                type="button"
                                className="profile-logout-btn"
                                style={{ width: "auto", padding: "10px 18px" }}
                                onClick={handleDeleteUser}
                                disabled={submitting}
                            >
                                {submitting ? "Deleting..." : "Delete Account"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
