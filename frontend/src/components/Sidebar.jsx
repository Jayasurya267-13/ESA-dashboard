import { useNavigate, useLocation } from "react-router-dom";
import {
    LayoutDashboard,
    Cpu,
    Activity,
    AlertTriangle,
    Brain,
    MessageCircle,
    Settings,
    Bell,
    Wrench,
    Users,
    X,
    ChevronLeft,
    ChevronRight
} from "lucide-react";
import { useAuth } from "../auth/AuthContext";

export default function Sidebar({
    activeSection = "dashboard",
    onSelectSection,
    mobileOpen = false,
    onCloseMobile,
    collapsed = false,
    onToggleCollapse
}) {
    const navigate = useNavigate();
    const location = useLocation();
    const { isAdmin } = useAuth();

    const currentPath = location.pathname;

    const handleItemClick = (item) => {
        if (onCloseMobile) onCloseMobile();

        if (item.path === "/dashboard") {
            if (onSelectSection) onSelectSection("dashboard");
            navigate("/dashboard");
            window.scrollTo({ top: 0, behavior: "smooth" });
            return;
        }

        if (item.path) {
            navigate(item.path);
            window.scrollTo({ top: 0, behavior: "instant" });
            return;
        }

        if (item.section) {
            if (onSelectSection) onSelectSection(item.section);
            navigate(`/dashboard?section=${item.section}`);
        }
    };

    const mainNavigationItems = [
        {
            id: "dashboard",
            label: "Dashboard",
            icon: LayoutDashboard,
            path: "/dashboard"
        },
        {
            id: "machines",
            label: "Machinery Fleet",
            icon: Cpu,
            path: "/machines",
            isPathMatch: (p) => p.startsWith("/machines")
        },
        {
            id: "alerts",
            label: "Active Alarms",
            icon: Bell,
            path: "/alerts"
        },
        {
            id: "maintenance",
            label: "Maintenance Logs",
            icon: Wrench,
            path: "/maintenance"
        },
        ...(isAdmin
            ? [{
                id: "admin-users",
                label: "User Management",
                icon: Users,
                path: "/admin/users"
            }]
            : [])
    ];

    const dashboardIntelligenceItems = [
        {
            id: "sensors",
            label: "Sensor Stream",
            icon: Activity,
            section: "sensors"
        },
        {
            id: "faults",
            label: "Fault Diagnostics",
            icon: AlertTriangle,
            section: "faults"
        },
        {
            id: "predictions",
            label: "AI Prognostics",
            icon: Brain,
            section: "predictions"
        },
        {
            id: "assistant",
            label: "AI Copilot",
            icon: MessageCircle,
            section: "assistant"
        }
    ];

    const isOnDashboard = currentPath === "/dashboard" || currentPath === "/";

    const isItemActive = (item) => {
        if (item.isPathMatch) {
            return item.isPathMatch(currentPath);
        }
        if (item.path === "/dashboard") {
            return isOnDashboard && (!activeSection || activeSection === "dashboard");
        }
        if (item.path) {
            return currentPath === item.path;
        }
        if (item.section && isOnDashboard) {
            return activeSection === item.section;
        }
        return false;
    };

    const renderNavButton = (item) => {
        const Icon = item.icon;
        const active = isItemActive(item);

        return (
            <button
                key={item.id}
                type="button"
                className={`nav-item ${active ? "active" : ""}`}
                onClick={() => handleItemClick(item)}
                title={collapsed ? item.label : undefined}
                aria-current={active ? "page" : undefined}
            >
                <Icon size={18} />
                {!collapsed && <span className="nav-item-label">{item.label}</span>}
            </button>
        );
    };

    return (
        <>
            {mobileOpen && (
                <div
                    className="sidebar-mobile-backdrop"
                    onClick={onCloseMobile}
                    aria-hidden="true"
                />
            )}

            <aside
                className={`sidebar ${mobileOpen ? "mobile-open" : ""} ${collapsed ? "collapsed" : ""}`}
                aria-label="Primary Sidebar Navigation"
            >
                {/* LOGO HEADER */}
                <div className="sidebar-top-row">
                    <div
                        className="logo-section"
                        onClick={() => handleItemClick({ path: "/dashboard" })}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                handleItemClick({ path: "/dashboard" });
                            }
                        }}
                    >
                        <div className="logo-icon">
                            <Cpu size={22} />
                        </div>
                        {!collapsed && (
                            <div className="logo-text">
                                <h2>ESA</h2>
                                <span>Predictive Maintenance</span>
                            </div>
                        )}
                    </div>

                    {onToggleCollapse && (
                        <button
                            type="button"
                            className="sidebar-collapse-btn"
                            onClick={onToggleCollapse}
                            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                        >
                            {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
                        </button>
                    )}

                    {onCloseMobile && (
                        <button
                            type="button"
                            className="sidebar-mobile-close-btn"
                            onClick={onCloseMobile}
                            aria-label="Close navigation menu"
                        >
                            <X size={18} />
                        </button>
                    )}
                </div>

                {/* GROUPED NAVIGATION */}
                <nav className="sidebar-nav-groups">
                    <div className="nav-group">
                        {!collapsed && <div className="nav-group-label">MAIN NAVIGATION</div>}
                        <div className="nav-group-items">
                            {mainNavigationItems.map(renderNavButton)}
                        </div>
                    </div>

                    <div className="nav-group nav-group-intelligence">
                        {!collapsed && <div className="nav-group-label">DASHBOARD INTELLIGENCE</div>}
                        <div className="nav-group-items">
                            {dashboardIntelligenceItems.map(renderNavButton)}
                        </div>
                    </div>
                </nav>

                {/* SYSTEM GROUP */}
                <div className="sidebar-bottom">
                    {!collapsed && <div className="nav-group-label">SYSTEM</div>}
                    <div className="nav-group-items">
                        {renderNavButton({
                            id: "settings",
                            label: "Settings & Gateway",
                            icon: Settings,
                            path: "/settings"
                        })}
                    </div>
                </div>
            </aside>
        </>
    );
}
