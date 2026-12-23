import { useState, useRef, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import {
    Bell,
    Cpu,
    Wifi,
    WifiOff,
    LogOut,
    User,
    Shield,
    ChevronDown,
    Menu,
    Users
} from "lucide-react";

function Header({
    connectionStatus = "Connected",
    activeMachineName = "Motor Pump 01",
    onToggleMobileMenu,
    alertCount = 0
}) {
    const { user, logout, isAdmin } = useAuth();
    const navigate = useNavigate();
    const [dropdownOpen, setDropdownOpen] = useState(false);
    const [signingOut, setSigningOut] = useState(false);
    const dropdownRef = useRef(null);

    const isConnected = connectionStatus === "Connected";

    // Close dropdown on outside click or Escape key
    useEffect(() => {
        function handleClickOutside(event) {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
                setDropdownOpen(false);
            }
        }
        function handleKeyDown(event) {
            if (event.key === "Escape") {
                setDropdownOpen(false);
            }
        }
        document.addEventListener("mousedown", handleClickOutside);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, []);

    const handleLogout = async () => {
        setSigningOut(true);
        setDropdownOpen(false);
        await logout();
        setSigningOut(false);
        navigate("/login", { replace: true });
    };

    return (
        <header className="header">
            <div style={{ display: "flex", alignItems: "center", gap: "14px", minWidth: 0 }}>
                {onToggleMobileMenu && (
                    <button
                        type="button"
                        className="mobile-menu-btn"
                        onClick={onToggleMobileMenu}
                        aria-label="Toggle navigation menu"
                    >
                        <Menu size={20} />
                    </button>
                )}

                <div className="header-title-block">
                    <h1>Machine Monitoring Dashboard</h1>
                    <p>Edge AI Based Predictive Maintenance System</p>
                </div>
            </div>

            <div className="header-right">
                {/* ACTIVE ASSET BADGE */}
                <div className="header-machine-badge">
                    <Cpu size={14} color="#00E5BF" />
                    <span>{activeMachineName}</span>
                </div>

                {/* CONNECTION PILL */}
                <div className={`system-status ${isConnected ? "normal" : "critical"}`}>
                    <span
                        className={`status-dot ${isConnected ? "online" : "offline"}`}
                    ></span>
                    <span>{connectionStatus}</span>
                    {isConnected ? <Wifi size={13} style={{ marginLeft: 3 }} /> : <WifiOff size={13} style={{ marginLeft: 3 }} />}
                </div>

                {/* NOTIFICATIONS BELL */}
                <Link
                    to="/alerts"
                    className="header-icon-btn"
                    title={`${alertCount} Active Alerts`}
                    aria-label="Active Alerts"
                >
                    <Bell size={20} color="#94A3B8" />
                    {alertCount > 0 && (
                        <span className="header-notification-badge">
                            {alertCount}
                        </span>
                    )}
                </Link>

                {/* USER PROFILE DROPDOWN */}
                <div className="user-profile-wrapper" ref={dropdownRef}>
                    <button
                        type="button"
                        className="user-profile-trigger"
                        onClick={() => setDropdownOpen(!dropdownOpen)}
                        aria-expanded={dropdownOpen}
                        aria-haspopup="true"
                    >
                        <div className="user-avatar-pill">
                            {user?.avatar || "OP"}
                        </div>
                        <div className="user-text-meta">
                            <span className="user-display-name">
                                {user?.name || "Authenticated Operator"}
                                {user?.is_demo && <span className="demo-tag-inline">DEMO</span>}
                            </span>
                            <span className="user-display-role">{user?.role || "Authorized User"}</span>
                        </div>
                        <ChevronDown size={14} color="#94A3B8" />
                    </button>

                    {dropdownOpen && (
                        <div className="user-profile-menu" role="menu">
                            <div className="profile-menu-header">
                                <div className="profile-menu-avatar">{user?.avatar || "OP"}</div>
                                <div style={{ minWidth: 0 }}>
                                    <h4>{user?.name || "Authenticated Operator"}</h4>
                                    <span className="profile-role-badge">{user?.role}</span>
                                    <p className="profile-email-sub">{user?.email}</p>
                                </div>
                            </div>

                            <div className="profile-menu-divider" />

                            <div className="profile-menu-body">
                                <Link
                                    to="/profile"
                                    className="profile-menu-item"
                                    onClick={() => setDropdownOpen(false)}
                                    role="menuitem"
                                >
                                    <User size={15} color="#00E5BF" />
                                    <span>Account &amp; Credentials</span>
                                </Link>

                                {isAdmin && (
                                    <Link
                                        to="/admin/users"
                                        className="profile-menu-item"
                                        onClick={() => setDropdownOpen(false)}
                                        role="menuitem"
                                    >
                                        <Users size={15} color="#8B5CF6" />
                                        <span>Admin User Management</span>
                                    </Link>
                                )}

                                <div className="profile-menu-item-static">
                                    <Shield size={14} color="#8B5CF6" />
                                    <span>Dept: {user?.department || "Operations"}</span>
                                </div>
                            </div>

                            <div className="profile-menu-divider" />

                            <button
                                type="button"
                                className="profile-menu-signout"
                                onClick={handleLogout}
                                disabled={signingOut}
                                role="menuitem"
                            >
                                <LogOut size={15} />
                                <span>{signingOut ? "Signing Out..." : "Sign Out"}</span>
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </header>
    );
}

export default Header;
