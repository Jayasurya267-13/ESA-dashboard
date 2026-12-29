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

/**
 * Main application layout for authenticated routes.
 * Houses the grouped Sidebar, responsive Top Header, and active Page View.
 */
function AppLayout() {
    const [activeSection, setActiveSection] = useState("dashboard");
    const [mobileNavOpen, setMobileNavOpen] = useState(false);
    const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

    const [headerMeta, setHeaderMeta] = useState({
        activeMachineName: "Motor Pump 01",
        connectionStatus: "Connecting...",
        hardwareStatus: "Simulated Mode",
        alertCount: 0
    });

    const handleTelemetrySync = useCallback((syncData) => {
        if (!syncData) return;
        setHeaderMeta((prev) => ({
            ...prev,
            activeMachineName: syncData.machineName || prev.activeMachineName,
            connectionStatus: syncData.connectionStatus || prev.connectionStatus,
            hardwareStatus: syncData.hardwareStatus || prev.hardwareStatus,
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
                    hardwareStatus={headerMeta.hardwareStatus}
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
                    {/* PUBLIC ROUTE: BASIC SPLIT-SCREEN AUTHENTICATION */}
                    <Route path="/login" element={<LoginPage />} />

                    {/* PROTECTED ROUTES: REQUIRING ACTIVE OPERATOR SESSION */}
                    <Route
                        element={
                            <ProtectedRoute>
                                <AppLayout />
                            </ProtectedRoute>
                        }
                    >
                        <Route path="/" element={<Navigate to="/dashboard" replace />} />
                        <Route path="/dashboard" element={<DashboardPage />} />
                        <Route path="/machines" element={<MachinesPage />} />
                        <Route path="/machines/:machineId" element={<MachineDetailsPage />} />
                        <Route path="/alerts" element={<AlertsPage />} />
                        <Route path="/maintenance" element={<MaintenancePage />} />
                        <Route path="/settings" element={<SettingsPage />} />
                        <Route path="/profile" element={<ProfilePage />} />

                        {/* CATCH-ALL REDIRECT */}
                        <Route path="*" element={<Navigate to="/dashboard" replace />} />
                    </Route>
                </Routes>
            </AuthProvider>
        </HashRouter>
    );
}

export default App;
