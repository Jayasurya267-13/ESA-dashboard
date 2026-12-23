import { useState } from "react";
import { Settings, Sliders, Cpu, Activity, Check } from "lucide-react";
import { API_BASE_URL } from "../config/api";

function SettingsSection({
    activeMachineId,
    onFaultSimulate,
    currentSimulationMode = "normal",
    canSimulate = true
}) {
    const [simLoading, setSimLoading] = useState(false);
    const [statusMsg, setStatusMsg] = useState("");
    const [errorMsg, setErrorMsg] = useState("");

    const handleFaultSelect = async (mode) => {
        if (!canSimulate) return;
        setSimLoading(true);
        setStatusMsg("");
        setErrorMsg("");
        try {
            await onFaultSimulate(mode);
            setStatusMsg(`Simulated mode active: ${mode.replace(/_/g, " ")}`);
            setTimeout(() => setStatusMsg(""), 4000);
        } catch (err) {
            setErrorMsg(err.message || "Error updating simulation mode");
        } finally {
            setSimLoading(false);
        }
    };

    const thresholds = [
        { parameter: "Temperature", unit: "°C", normal: "< 40.0 (Demo) / < 70.0 (Fleet)", warning: "40.0–49.9 / 70.0–79.9", critical: ">= 50.0 / >= 80.0" },
        { parameter: "Vibration Deviation", unit: "m/s²", normal: "< 2.0", warning: "2.0 – 3.99", critical: ">= 4.0" },
        { parameter: "Motor Current", unit: "A", normal: "< 5.0", warning: "5.0 – 9.99", critical: ">= 10.0" },
        { parameter: "Relative Humidity", unit: "%", normal: "30.0 – 79.9", warning: "80.0 – 89.9", critical: ">= 90.0" },
        { parameter: "Motor Speed", unit: "RPM", normal: "600 – 3200", warning: "< 500 or > 3500", critical: "> 4200" }
    ];

    return (
        <section id="settings" className="dashboard-section">
            <div className="section-header">
                <div>
                    <div className="section-kicker">
                        <Settings size={13} /> CONFIGURATION & HARDWARE
                    </div>
                    <h2>System Settings & Edge AI Gateway</h2>
                    <p>Sensor threshold parameters, physical hardware ingestion gateway, and live demo fault injection controls.</p>
                </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "20px" }}>
                {/* CARD 1: CENTRALIZED THRESHOLDS */}
                <div className="panel" style={{ padding: "24px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "16px" }}>
                        <Sliders size={20} color="#00E5BF" />
                        <h3 style={{ margin: 0, fontSize: "16px", color: "#F8FAFC" }}>Sensor Safety Threshold Matrix</h3>
                    </div>

                    <div style={{ overflowX: "auto" }}>
                        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px", textAlign: "left" }}>
                            <thead>
                                <tr style={{ borderBottom: "1px solid rgba(0, 229, 191, 0.2)", color: "#94A3B8" }}>
                                    <th style={{ padding: "8px" }}>Parameter</th>
                                    <th style={{ padding: "8px" }}>Normal</th>
                                    <th style={{ padding: "8px", color: "#F59E0B" }}>Warning</th>
                                    <th style={{ padding: "8px", color: "#EF4444" }}>Critical</th>
                                </tr>
                            </thead>
                            <tbody>
                                {thresholds.map((t, i) => (
                                    <tr key={i} style={{ borderBottom: "1px solid rgba(148, 163, 184, 0.08)" }}>
                                        <td style={{ padding: "10px 8px", fontWeight: "600", color: "#F8FAFC" }}>
                                            {t.parameter} ({t.unit})
                                        </td>
                                        <td style={{ padding: "10px 8px", color: "#10B981" }}>{t.normal}</td>
                                        <td style={{ padding: "10px 8px", color: "#F59E0B" }}>{t.warning}</td>
                                        <td style={{ padding: "10px 8px", color: "#EF4444" }}>{t.critical}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* CARD 2: FAULT SIMULATION / DEMO MODE */}
                <div className="panel" style={{ padding: "24px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px" }}>
                        <Activity size={20} color="#8B5CF6" />
                        <h3 style={{ margin: 0, fontSize: "16px", color: "#F8FAFC" }}>
                            Interactive Demo & Fault Injection ({activeMachineId})
                        </h3>
                    </div>
                    <p style={{ fontSize: "12px", color: "#94A3B8", margin: "0 0 16px" }}>
                        Test and showcase how the dashboard, diagnostics engine, and AI assistant react to real-time anomalies.
                    </p>

                    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "8px" }}>
                        {[
                            { mode: "normal", label: "Normal Operation", color: "#00E5BF" },
                            { mode: "high_temperature", label: "Simulate High Temp", color: "#EF4444" },
                            { mode: "excessive_vibration", label: "Simulate Critical Vib", color: "#8B5CF6" },
                            { mode: "over_current", label: "Simulate Overcurrent", color: "#F59E0B" },
                            { mode: "multiple", label: "Simulate Multi-Fault", color: "#EF4444" }
                        ].map((btn) => (
                            <button
                                key={btn.mode}
                                type="button"
                                onClick={() => handleFaultSelect(btn.mode)}
                                disabled={simLoading || !canSimulate}
                                style={{
                                    background: currentSimulationMode === btn.mode ? "rgba(0, 229, 191, 0.16)" : "#16222E",
                                    color: currentSimulationMode === btn.mode ? "#00E5BF" : "#E2E8F0",
                                    border: `1px solid ${currentSimulationMode === btn.mode ? "#00E5BF" : "rgba(148, 163, 184, 0.15)"}`,
                                    borderRadius: "8px",
                                    padding: "8px 12px",
                                    fontSize: "12px",
                                    fontWeight: "600",
                                    cursor: canSimulate ? "pointer" : "not-allowed",
                                    opacity: canSimulate ? 1 : 0.55,
                                    textAlign: "left",
                                    transition: "all 0.15s ease"
                                }}
                            >
                                {btn.label}
                            </button>
                        ))}
                    </div>

                    {!canSimulate && (
                        <div style={{ marginTop: "10px", fontSize: "11.5px", color: "#94A3B8" }}>
                            Fault injection controls require Senior Maintenance Engineer or Administrator role.
                        </div>
                    )}

                    {statusMsg && (
                        <div style={{ marginTop: "12px", fontSize: "12px", color: "#00E5BF", display: "flex", alignItems: "center", gap: "6px" }}>
                            <Check size={14} /> {statusMsg}
                        </div>
                    )}

                    {errorMsg && (
                        <div style={{ marginTop: "12px", fontSize: "12px", color: "#EF4444" }}>
                            {errorMsg}
                        </div>
                    )}
                </div>

                {/* CARD 3: HARDWARE INTEGRATION GATEWAY */}
                <div className="panel" style={{ padding: "24px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "12px" }}>
                        <Cpu size={20} color="#00E5BF" />
                        <h3 style={{ margin: 0, fontSize: "16px", color: "#F8FAFC" }}>ESP32 Physical Hardware Gateway</h3>
                    </div>
                    <p style={{ fontSize: "12px", color: "#94A3B8", margin: "0 0 12px", lineHeight: 1.5 }}>
                        Transmit telemetry from ESP32 DevKit V1 (DHT11, ADXL345, SW-420, ACS712 20A, A3144 Hall) via HTTP POST.
                    </p>

                    <div style={{
                        background: "#0E1620",
                        border: "1px solid rgba(0, 229, 191, 0.22)",
                        borderRadius: "8px",
                        padding: "10px 14px",
                        fontSize: "11px",
                        fontFamily: "monospace",
                        color: "#00E5BF",
                        wordBreak: "break-all"
                    }}>
                        POST {API_BASE_URL}/api/telemetry
                    </div>

                    <div style={{
                        marginTop: "10px",
                        padding: "10px",
                        background: "#16222E",
                        borderRadius: "6px",
                        fontSize: "11px",
                        fontFamily: "monospace",
                        color: "#94A3B8",
                        lineHeight: 1.5
                    }}>
                        {`{
  "machine_id": "${activeMachineId}",
  "temperature": 32.5,
  "humidity": 62.0,
  "current": 4.2,
  "rpm": 1450,
  "accel_x": 0.05,
  "accel_y": 0.02,
  "accel_z": 9.81,
  "accel_magnitude": 9.81,
  "vibration": 0.08,
  "vibration_digital": 0,
  "machine_status": "Normal"
}`}
                    </div>
                </div>
            </div>
        </section>
    );
}

export default SettingsSection;
