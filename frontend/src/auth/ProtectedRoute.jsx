import { Navigate, useLocation, Link } from "react-router-dom";
import { ShieldAlert, ArrowLeft } from "lucide-react";
import { useAuth } from "./AuthContext";

export default function ProtectedRoute({ children, requiredPermission, requireAdmin = false }) {
    const { isAuthenticated, authLoading, isAdmin, hasPermission } = useAuth();
    const location = useLocation();

    if (authLoading) {
        return (
            <div style={{
                minHeight: "100vh",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: "#0A0F14",
                color: "#00E5BF",
                fontFamily: "Inter, sans-serif"
            }}>
                <div style={{ textAlign: "center" }}>
                    <div style={{
                        width: "40px",
                        height: "40px",
                        border: "3px solid rgba(0, 229, 191, 0.2)",
                        borderTop: "3px solid #00E5BF",
                        borderRadius: "50%",
                        animation: "spin 0.8s linear infinite",
                        margin: "0 auto 16px"
                    }} />
                    <p style={{ color: "#94A3B8", fontSize: "14px", margin: 0 }}>
                        Verifying secure session...
                    </p>
                </div>
            </div>
        );
    }

    if (!isAuthenticated) {
        return <Navigate to="/login" state={{ from: location }} replace />;
    }

    if ((requireAdmin && !isAdmin) || (requiredPermission && !hasPermission(requiredPermission))) {
        return (
            <div className="dashboard-content" style={{ paddingTop: "60px" }}>
                <div className="dashboard-section" style={{ maxWidth: "560px", margin: "0 auto", textAlign: "center", padding: "40px 28px" }}>
                    <ShieldAlert size={42} color="#EF4444" style={{ marginBottom: "12px" }} />
                    <h2 style={{ margin: "0 0 8px", color: "#F8FAFC" }}>Access Restricted</h2>
                    <p style={{ color: "#94A3B8", fontSize: "14px", lineHeight: 1.6, margin: "0 0 22px" }}>
                        Your current role does not hold authorization for this industrial control view.
                        Contact an Industrial Systems Architect if elevated access is required.
                    </p>
                    <Link to="/dashboard" className="btn-secondary" style={{ display: "inline-flex" }}>
                        <ArrowLeft size={16} />
                        <span>Return to Dashboard</span>
                    </Link>
                </div>
            </div>
        );
    }

    return children;
}
