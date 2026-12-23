import { useState, useCallback } from "react";
import { HashRouter, Routes, Route, Navigate, Outlet } from "react-router-dom";

import "./App.css";

import { AuthProvider } from "./auth/AuthContext";
import ProtectedRoute from "./auth/ProtectedRoute";

import Sidebar from "./components/Sidebar";
import Header from "./components/Header";

import LoginPage from "./pages/LoginPage";
import DashboardPage from "./pages/DashboardPage";
import MachinesPage from "./pages/MachinesPage";
import MachineDetailsPage from "./pages/MachineDetailsPage";
import AlertsPage from "./pages/AlertsPage";
import MaintenancePage from "./pages/MaintenancePage";
import SettingsPage from "./pages/SettingsPage";
import ProfilePage from "./pages/ProfilePage";
import AdminUsersPage from "./pages/AdminUsersPage";

/**
 * Main application layout for authenticated routes.
 * Houses the grouped Sidebar, responsive Header, and active Page View.
 */
function AppLayout() {
    const [activeSection, setActiveSection] = useState("dashboard");
    const [mobileNavOpen, setMobileNavOpen] = useState(false);
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

    const [headerMeta, setHeaderMeta] = useState({
        activeMachineName: "Motor Pump 01",
        connectionStatus: "Connecting...",
        alertCount: 0
    });

    const handleTelemetrySync = useCallback((syncData) => {
        if (!syncData) return;
        setHeaderMeta((prev) => ({
            ...prev,
            activeMachineName: syncData.machineName || prev.activeMachineName,
            connectionStatus: syncData.connectionStatus || prev.connectionStatus,
            alertCount: syncData.alertCount !== undefined ? syncData.alertCount : prev.alertCount,
        }));
    }, []);

    return (
        <div className="app">
            <Sidebar
                activeSection={activeSection}
                onSelectSection={setActiveSection}
                mobileOpen={mobileNavOpen}
                onCloseMobile={() => setMobileNavOpen(false)}
                collapsed={sidebarCollapsed}
                onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
            />
            <main className="main-content">
                <Header
                    connectionStatus={headerMeta.connectionStatus}
                    activeMachineName={headerMeta.activeMachineName}
                    alertCount={headerMeta.alertCount}
                    onToggleMobileMenu={() => setMobileNavOpen((o) => !o)}
                />
                <Outlet context={{ handleTelemetrySync, setActiveSection }} />
            </main>
        </div>
    );
}

function App() {
    return (
        <HashRouter>
            <AuthProvider>
                <Routes>
                    {/* PUBLIC ROUTE: AUTHENTICATION PORTAL */}
                    <Route path="/login" element={<LoginPage />} />

                    {/* PROTECTED ROUTES: SERVER-VERIFIED SESSION REQUIRED */}
                    <Route
                        element={
                            <ProtectedRoute>
                                <AppLayout />
                            </ProtectedRoute>
                        }
                    >
                        <Route path="/" element={<Navigate to="/dashboard" replace />} />
                        <Route
                            path="/dashboard"
                            element={
                                <ProtectedRoute requiredPermission="view_telemetry">
                                    <DashboardPage />
                                </ProtectedRoute>
                            }
                        />
                        <Route
                            path="/machines"
                            element={
                                <ProtectedRoute requiredPermission="view_machines">
                                    <MachinesPage />
                                </ProtectedRoute>
                            }
                        />
                        <Route
                            path="/machines/:machineId"
                            element={
                                <ProtectedRoute requiredPermission="view_machines">
                                    <MachineDetailsPage />
                                </ProtectedRoute>
                            }
                        />
                        <Route
                            path="/alerts"
                            element={
                                <ProtectedRoute requiredPermission="view_alerts">
                                    <AlertsPage />
                                </ProtectedRoute>
                            }
                        />
                        <Route
                            path="/maintenance"
                            element={
                                <ProtectedRoute requiredPermission="view_maintenance">
                                    <MaintenancePage />
                                </ProtectedRoute>
                            }
                        />
                        <Route path="/settings" element={<SettingsPage />} />
                        <Route path="/profile" element={<ProfilePage />} />
                        <Route
                            path="/admin/users"
                            element={
                                <ProtectedRoute requireAdmin>
                                    <AdminUsersPage />
                                </ProtectedRoute>
                            }
                        />

                        {/* CATCH-ALL REDIRECT */}
                        <Route path="*" element={<Navigate to="/dashboard" replace />} />
                    </Route>
                </Routes>
            </AuthProvider>
        </HashRouter>
    );
}

export default App;
