import { Link } from "react-router-dom";
import {
    Bell,
    Cpu,
    Wifi,
    WifiOff,
    Radio,
    Menu,
    Sparkles
} from "lucide-react";

function Header({
    connectionStatus = "Connecting...",
    hardwareStatus = "Simulated Mode",
    activeMachineName = "Motor Pump 01",
    onToggleMobileMenu,
    alertCount = 0
}) {
    const isConnected = connectionStatus === "Connected";
    const isHardwareLive = hardwareStatus === "Connected";
    const isHardwareDisconnected = hardwareStatus === "Disconnected";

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
                    <h1>ESA Predictive Maintenance</h1>
                    <p>Edge AI Industrial Telemetry &amp; ESP32 Condition Monitoring</p>
                </div>
            </div>

            <div className="header-right">
                {/* ACTIVE ASSET BADGE */}
                <div className="header-machine-badge" title={`Monitoring ${activeMachineName}`}>
                    <Cpu size={14} color="#00E5BF" />
                    <span>{activeMachineName}</span>
                </div>

                {/* ESP32 EDGE HARDWARE STATE PILL */}
                <div
                    className={`header-edge-pill ${
                        isHardwareLive ? "edge-live" : isHardwareDisconnected ? "edge-offline" : "edge-sim"
                    }`}
                    title={`ESP32 Hardware Status: ${hardwareStatus}`}
                >
                    {isHardwareLive ? <Radio size={13} /> : <Sparkles size={13} />}
                    <span>{isHardwareLive ? "ESP32 Live" : isHardwareDisconnected ? "ESP32 Offline" : "Edge Sim"}</span>
                </div>

                {/* BACKEND CONNECTION PILL */}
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
                    title={`${alertCount} Active Alarms`}
                    aria-label="Active Alarms"
                >
                    <Bell size={20} color="#94A3B8" />
                    {alertCount > 0 && (
                        <span className="header-notification-badge">
                            {alertCount}
                        </span>
                    )}
                </Link>
            </div>
        </header>
    );
}

export default Header;
