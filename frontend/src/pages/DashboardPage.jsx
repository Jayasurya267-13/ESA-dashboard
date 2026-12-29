import { useEffect, useState, useCallback, useRef } from "react";
import {
    Thermometer,
    Activity,
    Zap,
    HeartPulse,
    Sparkles,
    Wifi,
    WifiOff,
    Gauge,
    Cpu,
    Layers,
    ArrowRight,
    Radio,
    Droplets,
    RotateCw,
    ShieldAlert,
    AlertTriangle,
    Compass,
    RefreshCw
} from "lucide-react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";

import MetricCard from "../components/MetricCard";
import SensorChart from "../components/SensorChart";
import FaultDetection from "../components/FaultDetection";
import AIPrediction from "../components/AIPrediction";
import Chatbot from "../components/Chatbot";
import SettingsSection from "../components/SettingsSection";
import { API_BASE_URL } from "../config/api";

const DEFAULT_MACHINES = [
    { id: "MTR-001", name: "Motor Pump 01 (ESP32 Hardware Rig)", type: "Industrial Motor Pump", location: "Production Floor A (IoT Bench)" },
    { id: "MTR-002", name: "Motor Pump 02", type: "Industrial Motor Pump", location: "Production Floor B" },
    { id: "MTR-003", name: "Cooling Fan 01", type: "Cooling Air System", location: "Production Floor C" },
    { id: "CNC-001", name: "CNC Milling Machine 01", type: "5-Axis CNC Milling Center", location: "High-Precision Bay A" },
    { id: "CNC-002", name: "CNC Turning Machine 01", type: "CNC Horizontal Turning Lathe", location: "Machining Bay B" },
    { id: "CNC-003", name: "CNC Vertical Machining Center 01", type: "Vertical Machining Center", location: "Machining Bay C" },
    { id: "CNC-004", name: "CNC Lathe Machine 01", type: "Heavy-Duty CNC Lathe", location: "Heavy Machining Floor" },
    { id: "CNC-005", name: "CNC Milling Machine 02", type: "High-Speed Gantry Mill", location: "Tooling Workshop D" }
];

export default function DashboardPage() {
    const outletContext = useOutletContext() || {};
    const { handleTelemetrySync, setActiveSection } = outletContext;
    const [searchParams] = useSearchParams();
    const hasResetInitialScroll = useRef(false);

    /* =========================================================
       MACHINE MANAGEMENT
    ========================================================= */
    const [machines, setMachines] = useState(DEFAULT_MACHINES);
    const [selectedMachine, setSelectedMachine] = useState("MTR-001");

    /* =========================================================
       TELEMETRY & SENSOR DATA
    ========================================================= */
    const [temperature, setTemperature] = useState(null);
    const [vibration, setVibration] = useState(null);
    const [current, setCurrent] = useState(null);
    const [humidity, setHumidity] = useState(null);
    const [rpm, setRpm] = useState(null);
    const [accelX, setAccelX] = useState(null);
    const [accelY, setAccelY] = useState(null);
    const [accelZ, setAccelZ] = useState(null);
    const [accelMagnitude, setAccelMagnitude] = useState(null);
    const [vibrationDigital, setVibrationDigital] = useState(0);
    const [health, setHealth] = useState(null);
    const [sensorHistory, setSensorHistory] = useState([]);
    const [cncMetrics, setCncMetrics] = useState(null);

    /* =========================================================
       HARDWARE CONNECTION & STALENESS
    ========================================================= */
    const [hardwareStatus, setHardwareStatus] = useState("Waiting for device");
    const [isStale, setIsStale] = useState(false);
    const [secondsSinceTelemetry, setSecondsSinceTelemetry] = useState(null);
    const [dataSource, setDataSource] = useState("simulated");
    const [simulationMode, setSimulationMode] = useState("normal");
    const [isInitialLoading, setIsInitialLoading] = useState(true);

    /* =========================================================
       DIAGNOSTICS & FAULT DATA
    ========================================================= */
    const [machineStatus, setMachineStatus] = useState("Normal");
    const [faultMessage, setFaultMessage] = useState("No fault detected");
    const [faultExplanation, setFaultExplanation] = useState("");
    const [recommendedAction, setRecommendedAction] = useState("");
    const [warnings, setWarnings] = useState([]);
    const [faults, setFaults] = useState([]);

    /* =========================================================
       AI PREDICTION STATE
    ========================================================= */
    const [aiPrediction, setAiPrediction] = useState({
        health: 100,
        status: "Healthy",
        risk: "Low",
        recommendation: "Machine condition is currently stable. Operational parameters within normal tolerances.",
        anomaly_score: 0.02,
        estimated_rul_hours: 1000,
        model_version: "ESA-EdgeAI-v1.2",
        ai_model_status: "AI Model Not Available – Using Sensor-Based Fault Detection"
    });

    /* =========================================================
       SYSTEM & CONNECTION STATUS
    ========================================================= */
    const [connectionStatus, setConnectionStatus] = useState("Connecting...");
    const [lastUpdated, setLastUpdated] = useState("--");

    /* =========================================================
       CHATBOT STATE
    ========================================================= */
    const [isChatLoading, setIsChatLoading] = useState(false);
    const [chatMessages, setChatMessages] = useState([
        {
            sender: "bot",
            text: "Hello! I am your Edge AI maintenance assistant. You can ask me about live machine condition, thermal status, vibration abnormalities, spindle speed, tool wear, or safety guidelines."
        }
    ]);

    /* =========================================================
       SECTION NAVIGATION & TOP SCROLL DISCIPLINE
    ========================================================= */
    useEffect(() => {
        const targetSection = searchParams.get("section");
        if (targetSection) {
            if (setActiveSection) setActiveSection(targetSection);
            requestAnimationFrame(() => {
                const el = document.getElementById(targetSection);
                if (el) {
                    el.scrollIntoView({ behavior: "smooth", block: "start" });
                }
            });
            hasResetInitialScroll.current = true;
        } else if (!hasResetInitialScroll.current) {
            window.scrollTo({ top: 0, behavior: "instant" });
            if (setActiveSection) setActiveSection("dashboard");
            hasResetInitialScroll.current = true;
        }
    }, [searchParams, setActiveSection]);

    // Track visible section in Dashboard for active sidebar highlighting
    useEffect(() => {
        const sectionIds = ["dashboard", "sensors", "faults", "predictions", "assistant"];
        const elements = sectionIds.map((id) => document.getElementById(id)).filter(Boolean);
        if (!elements.length || typeof IntersectionObserver === "undefined") return;

        const observer = new IntersectionObserver(
            (entries) => {
                const visible = entries
                    .filter((entry) => entry.isIntersecting)
                    .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
                if (visible.length > 0 && setActiveSection) {
                    setActiveSection(visible[0].target.id);
                }
            },
            { rootMargin: "-20% 0px -55% 0px", threshold: [0.1, 0.35] }
        );

        elements.forEach((el) => observer.observe(el));
        return () => observer.disconnect();
    }, [setActiveSection]);

    /* =========================================================
       FETCH TELEMETRY CYCLE (2000ms Interval)
    ========================================================= */
    const fetchTelemetry = useCallback(async () => {
        try {
            const res = await fetch(`${API_BASE_URL}/api/sensor-data?machine_id=${selectedMachine}`);
            if (!res.ok) {
                throw new Error(`HTTP error ${res.status}`);
            }
            const data = await res.json();

            setConnectionStatus("Connected");
            const timeStr = new Date().toLocaleTimeString();
            setLastUpdated(timeStr);

            // Core Telemetry
            setTemperature(data.temperature);
            setVibration(data.vibration);
            setCurrent(data.current);
            setHealth(data.health);
            setMachineStatus(data.status);
            setFaultMessage(data.fault);
            setFaultExplanation(data.fault_explanation);
            setRecommendedAction(data.recommended_action);
            setWarnings(data.warnings || []);
            setFaults(data.faults || []);

            // Extended ESP32 Hardware Telemetry
            setHumidity(data.humidity !== undefined ? data.humidity : 55.0);
            setRpm(data.rpm !== undefined ? data.rpm : 1450.0);
            setAccelX(data.accel_x !== undefined ? data.accel_x : 0.0);
            setAccelY(data.accel_y !== undefined ? data.accel_y : 0.0);
            setAccelZ(data.accel_z !== undefined ? data.accel_z : 9.81);
            setAccelMagnitude(data.accel_magnitude !== undefined ? data.accel_magnitude : 9.81);
            setVibrationDigital(data.vibration_digital !== undefined ? data.vibration_digital : 0);

            // Hardware Connection & Staleness
            setDataSource(data.source || "simulated");
            setSimulationMode(data.simulation_mode || "normal");
            setHardwareStatus(data.hardware_connection_status || "Waiting for device");
            setIsStale(Boolean(data.is_stale));
            setSecondsSinceTelemetry(data.seconds_since_telemetry);
            setCncMetrics(data.cnc_metrics || null);

            if (handleTelemetrySync) {
                handleTelemetrySync({
                    machineId: selectedMachine,
                    machineName: data.name,
                    status: data.status,
                    connectionStatus: "Connected",
                    hardwareStatus: data.hardware_connection_status,
                    isStale: data.is_stale
                });
            }

            // Sensor History
            if (data.history && data.history.length > 0) {
                setSensorHistory(data.history);
            } else {
                setSensorHistory((prev) => {
                    const sample = {
                        time: timeStr,
                        temperature: data.temperature,
                        vibration: data.vibration,
                        current: data.current,
                        humidity: data.humidity || 55.0,
                        rpm: data.rpm || 1450.0,
                    };
                    return [...prev, sample].slice(-20);
                });
            }

            // Sync AI prediction if present
            if (data.ai_prediction) {
                setAiPrediction(data.ai_prediction);
            }

        } catch (error) {
            console.error("Telemetry fetch error:", error);
            setConnectionStatus("Disconnected");
            if (handleTelemetrySync) {
                handleTelemetrySync({
                    machineId: selectedMachine,
                    connectionStatus: "Disconnected"
                });
            }
        } finally {
            setIsInitialLoading(false);
        }
    }, [selectedMachine, handleTelemetrySync]);

    // Initial machine roster & active alert count load
    useEffect(() => {
        const fetchFleetMetadata = async () => {
            try {
                const [machinesRes, alertsRes] = await Promise.all([
                    fetch(`${API_BASE_URL}/api/machines`),
                    fetch(`${API_BASE_URL}/api/alerts`)
                ]);
                if (machinesRes.ok) {
                    const list = await machinesRes.json();
                    if (Array.isArray(list) && list.length > 0) {
                        setMachines(list);
                    }
                }
                if (alertsRes.ok && handleTelemetrySync) {
                    const alertsList = await alertsRes.json();
                    if (Array.isArray(alertsList)) {
                        const activeCount = alertsList.filter((a) => a.status?.toLowerCase() === "active").length;
                        handleTelemetrySync({ alertCount: activeCount });
                    }
                }
            } catch {
                // Keep default machine roster if offline
            }
        };
        fetchFleetMetadata();
    }, [handleTelemetrySync]);

    // Active polling interval (2000ms matching ESP32 transmit interval)
    useEffect(() => {
        fetchTelemetry();
        const interval = setInterval(fetchTelemetry, 2000);
        return () => clearInterval(interval);
    }, [fetchTelemetry]);

    /* =========================================================
       CHATBOT INTERACTION
    ========================================================= */
    const handleSendMessage = async (queryText) => {
        if (!queryText || !queryText.trim()) return;

        setChatMessages((prev) => [
            ...prev,
            { sender: "user", text: queryText }
        ]);

        setIsChatLoading(true);

        try {
            const res = await fetch(`${API_BASE_URL}/api/chat`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    question: queryText,
                    machine_id: selectedMachine
                })
            });

            if (!res.ok) {
                throw new Error(`Chat API error: ${res.status}`);
            }

            const data = await res.json();
            setChatMessages((prev) => [
                ...prev,
                { sender: "bot", text: data.answer }
            ]);

        } catch (err) {
            console.error("Chatbot request failed:", err);
            setChatMessages((prev) => [
                ...prev,
                {
                    sender: "bot",
                    text: `⚠️ Unable to connect to the AI diagnostic backend at ${API_BASE_URL}. Please verify that the FastAPI backend server is running.`
                }
            ]);
        } finally {
            setIsChatLoading(false);
        }
    };

    /* =========================================================
       SIMULATION / DEMO FAULT TOGGLE
    ========================================================= */
    const handleFaultSimulate = async (mode) => {
        try {
            const res = await fetch(`${API_BASE_URL}/api/machines/${selectedMachine}/simulate-fault`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ mode })
            });
            if (res.ok) {
                setSimulationMode(mode);
                await fetchTelemetry();
            }
        } catch (err) {
            console.error("Simulation mode toggle failed:", err);
            throw err;
        }
    };

    /* =========================================================
       HELPERS & THRESHOLD RATINGS
    ========================================================= */
    const getStatusClass = (status) => {
        if (!status) return "normal";
        if (status.includes("Disconnected")) return "critical";
        return status.toLowerCase().replace(/\s+/g, "-");
    };

    const activeMachineObj = machines.find((m) => m.id === selectedMachine) || machines[0];
    const isHardwareActive = dataSource === "hardware" || (selectedMachine === "MTR-001" && hardwareStatus === "Connected");

    // Dynamic thresholds (Hardware demo limits for ESP32 vs standard fleet limits)
    const getTempStatus = (val) => {
        if (isHardwareActive) return val >= 50 ? "Critical" : val >= 40 ? "Warning" : "Normal";
        return val >= 80 ? "Critical" : val >= 70 ? "Warning" : "Normal";
    };
    const getVibStatus = (val) => {
        if (isHardwareActive) return val >= 4.0 ? "Critical" : val >= 2.0 ? "Warning" : "Normal";
        return val >= 8 ? "Critical" : val >= 5 ? "Warning" : "Normal";
    };
    const getCurrStatus = (val) => {
        if (isHardwareActive) return val >= 10.0 ? "Critical" : val >= 5.0 ? "Warning" : "Normal";
        return val >= 12 ? "Critical" : val >= 10 ? "Warning" : "Normal";
    };

    return (
        <div className="dashboard-content">
            {/* =========================================================
                SEPARATE BLOCK 1: DASHBOARD OVERVIEW BLOCK
                ========================================================= */}
            <section id="dashboard" className="dashboard-section overview-section-block">
                <div className="section-header">
                    <div>
                        <div className="section-kicker">
                            <Sparkles size={13} /> SYSTEM OVERVIEW
                        </div>
                        <h2>Dashboard Overview</h2>
                        <p>Operational health monitoring, backend connectivity, and live industrial fleet telemetry.</p>
                    </div>

                    <div className="status-row-integrated">
                        <div className={`system-status ${getStatusClass(machineStatus)}`}>
                            <span className="status-dot"></span>
                            <span>System: {machineStatus}</span>
                        </div>

                        <div className={`connection-status ${getStatusClass(connectionStatus)}`}>
                            <span className="status-dot"></span>
                            <span>Backend: {connectionStatus}</span>
                        </div>
                    </div>
                </div>

                {/* BACKEND CONNECTION / LOADING BANNERS */}
                {isInitialLoading ? (
                    <div className="backend-status-banner banner-connecting" role="status">
                        <RefreshCw size={18} className="spin-icon" color="#00E5BF" />
                        <span>Connecting to ESA FastAPI telemetry service...</span>
                    </div>
                ) : connectionStatus === "Disconnected" ? (
                    <div className="backend-status-banner banner-disconnected" role="alert">
                        <WifiOff size={20} color="#EF4444" style={{ flexShrink: 0 }} />
                        <div style={{ flex: 1 }}>
                            <strong>Backend Connection Unavailable</strong>
                            <span>
                                Unable to reach {API_BASE_URL}. Dashboard remains usable with cached telemetry from {lastUpdated}.
                            </span>
                        </div>
                        <button type="button" className="retry-conn-btn" onClick={fetchTelemetry}>
                            <RefreshCw size={14} />
                            <span>Retry</span>
                        </button>
                    </div>
                ) : null}

                {/* HARDWARE CONNECTION NOTIFICATION BANNER */}
                {isStale ? (
                    <div style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "12px",
                        background: "rgba(239, 68, 68, 0.15)",
                        border: "1px solid rgba(239, 68, 68, 0.4)",
                        borderRadius: "10px",
                        padding: "12px 18px",
                        marginBottom: "16px",
                        color: "#FCA5A5"
                    }}>
                        <AlertTriangle size={22} color="#EF4444" style={{ flexShrink: 0 }} />
                        <div style={{ flex: 1 }}>
                            <strong style={{ display: "block", fontSize: "14px", color: "#F87171" }}>
                                Hardware Disconnected – Waiting for ESP32 Data
                            </strong>
                            <span style={{ fontSize: "12px", color: "#CBD5E1" }}>
                                {secondsSinceTelemetry !== null
                                    ? `No telemetry packets received for ${Math.round(secondsSinceTelemetry)}s (timeout: 10s). `
                                    : "No telemetry packets received. "}
                                Last known sensor readings are retained below as frozen historical data.
                            </span>
                        </div>
                        <span style={{
                            fontSize: "11px",
                            fontWeight: "700",
                            padding: "3px 8px",
                            borderRadius: "4px",
                            background: "rgba(239, 68, 68, 0.25)",
                            border: "1px solid rgba(239, 68, 68, 0.5)",
                            color: "#EF4444"
                        }}>
                            STALE DATA
                        </span>
                    </div>
                ) : dataSource === "hardware" ? (
                    <div style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "12px",
                        background: "rgba(0, 229, 191, 0.12)",
                        border: "1px solid rgba(0, 229, 191, 0.35)",
                        borderRadius: "10px",
                        padding: "12px 18px",
                        marginBottom: "16px",
                        color: "#00E5BF"
                    }}>
                        <Radio size={20} color="#00E5BF" style={{ flexShrink: 0 }} />
                        <div style={{ flex: 1 }}>
                            <strong style={{ display: "block", fontSize: "13.5px", color: "#F8FAFC" }}>
                                ESP32 Physical Hardware Node Connected ({selectedMachine})
                            </strong>
                            <span style={{ fontSize: "12px", color: "#94A3B8" }}>
                                Ingesting physical sensor telemetry (DHT11, ADXL345, SW-420, ACS712 20A, A3144 Hall Effect) refreshed every 2 seconds.
                            </span>
                        </div>
                        <span style={{
                            fontSize: "11px",
                            fontWeight: "700",
                            padding: "3px 10px",
                            borderRadius: "20px",
                            background: "rgba(0, 229, 191, 0.2)",
                            border: "1px solid #00E5BF",
                            color: "#00E5BF"
                        }}>
                            ● LIVE EDGE HARDWARE
                        </span>
                    </div>
                ) : null}

                {/* HERO BANNER CARD */}
                <div className="dashboard-hero">
                    <div className="hero-background"></div>
                    <div className="hero-overlay"></div>

                    <div className="hero-content">
                        <div className="hero-main">
                            <div className="hero-badge">
                                <Sparkles size={15} />
                                <span>EDGE AI MONITORING PLATFORM</span>
                            </div>

                            <h1>ESA Maintenance Dashboard</h1>
                            <p>
                                Continuous real-time multi-sensor telemetry, Edge AI degradation forecasting,
                                and automated failure prevention for industrial rotating and CNC machinery.
                            </p>

                            <div className="hero-stats">
                                <div className="hero-mini-card">
                                    <div className="hero-mini-icon">
                                        <HeartPulse size={18} />
                                    </div>
                                    <div>
                                        <span>Machine Condition</span>
                                        <strong className={`status-${getStatusClass(machineStatus)}`}>
                                            {machineStatus.toUpperCase()}
                                        </strong>
                                    </div>
                                </div>

                                <div className="hero-mini-card">
                                    <div className="hero-mini-icon">
                                        {hardwareStatus === "Connected" ? (
                                            <Radio size={18} color="#00E5BF" />
                                        ) : isStale ? (
                                            <WifiOff size={18} color="#EF4444" />
                                        ) : (
                                            <Wifi size={18} color="#94A3B8" />
                                        )}
                                    </div>
                                    <div>
                                        <span>ESP32 Hardware</span>
                                        <strong style={{
                                            color: hardwareStatus === "Connected" ? "#00E5BF" : isStale ? "#EF4444" : "#94A3B8"
                                        }}>
                                            {hardwareStatus.toUpperCase()}
                                        </strong>
                                    </div>
                                </div>

                                <div className="hero-mini-card">
                                    <div className="hero-mini-icon">
                                        <Cpu size={18} />
                                    </div>
                                    <div>
                                        <span>Telemetry Source</span>
                                        <strong style={{ color: dataSource === "hardware" ? "#00E5BF" : "#8B5CF6" }}>
                                            {dataSource.toUpperCase()} {isStale ? "(STALE)" : ""}
                                        </strong>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="hero-visual">
                            <div className={`hero-visual-glow glow-${getStatusClass(machineStatus)}`}>
                                <Gauge size={88} strokeWidth={1.3} />
                            </div>
                            <div className="hero-visual-text">
                                <span>OVERALL HEALTH</span>
                                <strong>{health !== null ? `${health}%` : "--"}</strong>
                            </div>
                        </div>
                    </div>
                </div>

                {/* STATUS FOOTER BAR */}
                <div className="status-row">
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <Cpu size={16} color="#00E5BF" />
                        <span style={{ fontSize: "13px", color: "#F8FAFC" }}>
                            Active Asset: <strong style={{ color: "#00E5BF" }}>{activeMachineObj.name}</strong> ({activeMachineObj.id})
                        </span>
                    </div>

                    <div className="last-updated">
                        Last Telemetry Sync: <strong>{lastUpdated}</strong>
                        {isStale && <span style={{ color: "#EF4444", marginLeft: "6px" }}>(FROZEN)</span>}
                    </div>
                </div>
            </section>

            {/* =========================================================
                SEPARATE BLOCK 2: MACHINE FLEET MANAGEMENT
                ========================================================= */}
            <section id="machines" className="dashboard-section">
                <div className="section-header">
                    <div>
                        <div className="section-kicker">
                            <Layers size={13} /> FLEET ASSETS
                        </div>
                        <h2>Machine Overview & Selection</h2>
                        <p>Select monitored industrial machinery to inspect active telemetry streams and health metrics.</p>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                        <Link to="/machines" className="view-fleet-btn">
                            <span>Browse All 8 Assets</span>
                            <ArrowRight size={14} />
                        </Link>
                        <select
                            className="machine-selector"
                            value={selectedMachine}
                            onChange={(e) => setSelectedMachine(e.target.value)}
                            aria-label="Select Monitored Machine"
                        >
                            {machines.map((m) => (
                                <option key={m.id} value={m.id}>
                                    {m.id} — {m.name} ({m.category || m.type})
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                <div className="machine-management-card">
                    <div className="machine-information">
                        <div className="machine-info-item">
                            <span>Asset ID</span>
                            <strong>{activeMachineObj.id}</strong>
                        </div>
                        <div className="machine-info-item">
                            <span>Equipment Type</span>
                            <strong>{activeMachineObj.type}</strong>
                        </div>
                        <div className="machine-info-item">
                            <span>Plant Location</span>
                            <strong>{activeMachineObj.location}</strong>
                        </div>
                        <div className="machine-info-item">
                            <span>Operational State</span>
                            <strong className={`machine-status-text ${getStatusClass(machineStatus)}`}>
                                {machineStatus}
                            </strong>
                        </div>
                    </div>
                </div>

                {/* PRIMARY METRICS GRID */}
                <div className="metrics-grid">
                    <MetricCard
                        title="Temperature"
                        value={temperature}
                        unit="°C"
                        icon={<Thermometer size={26} />}
                        status={getTempStatus(temperature)}
                        thresholdInfo={isHardwareActive ? "Demo: Warn >= 40 | Crit >= 50" : "Fleet: Warn >= 70 | Crit >= 80"}
                    />

                    <MetricCard
                        title="Vibration"
                        value={vibration}
                        unit={isHardwareActive ? "m/s²" : "mm/s"}
                        icon={<Activity size={26} />}
                        status={getVibStatus(vibration)}
                        thresholdInfo={isHardwareActive ? "Demo: Warn >= 2.0 | Crit >= 4.0" : "Fleet: Warn >= 5.0 | Crit >= 8.0"}
                    />

                    <MetricCard
                        title="Motor Current"
                        value={current}
                        unit="A"
                        icon={<Zap size={26} />}
                        status={getCurrStatus(current)}
                        thresholdInfo={isHardwareActive ? "Demo: Warn >= 5.0 | Crit >= 10.0" : "Fleet: Warn >= 10.0 | Crit >= 12.0"}
                    />

                    <MetricCard
                        title="Machine Health"
                        value={health}
                        unit="%"
                        icon={<HeartPulse size={26} />}
                        status={machineStatus}
                        thresholdInfo="Norm: 80-100 | Warn: 60-79"
                    />
                </div>

                {/* ESP32 PHYSICAL SENSORS EXTENSION BAR */}
                <div style={{
                    marginTop: "16px",
                    background: "#121A22",
                    border: "1px solid rgba(0, 229, 191, 0.2)",
                    borderRadius: "14px",
                    padding: "16px 20px"
                }}>
                    <div style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        marginBottom: "12px",
                        flexWrap: "wrap",
                        gap: "8px"
                    }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <Radio size={16} color="#00E5BF" />
                            <strong style={{ fontSize: "13px", color: "#F8FAFC", letterSpacing: "0.5px" }}>
                                ESP32 PHYSICAL SENSOR TELEMETRY RIG (MTR-001)
                            </strong>
                        </div>
                        <span style={{ fontSize: "11px", color: "#64748B" }}>
                            Sensors: DHT11 • ADXL345 • SW-420 • ACS712 20A • A3144 Hall Effect
                        </span>
                    </div>

                    <div style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                        gap: "12px"
                    }}>
                        <div style={{ background: "#16222E", padding: "12px 14px", borderRadius: "10px", border: "1px solid rgba(148,163,184,0.12)" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px", color: "#38BDF8", fontSize: "11px", fontWeight: "600" }}>
                                <Droplets size={14} /> RELATIVE HUMIDITY (DHT11)
                            </div>
                            <div style={{ fontSize: "20px", fontWeight: "800", color: "#F8FAFC", marginTop: "4px" }}>
                                {humidity !== undefined && humidity !== null ? humidity : "--"} <span style={{ fontSize: "13px", fontWeight: "600", color: "#94A3B8" }}>%</span>
                            </div>
                            <div style={{ fontSize: "10px", color: "#64748B", marginTop: "2px" }}>Normal: 30–80%</div>
                        </div>

                        <div style={{ background: "#16222E", padding: "12px 14px", borderRadius: "10px", border: "1px solid rgba(148,163,184,0.12)" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px", color: "#F59E0B", fontSize: "11px", fontWeight: "600" }}>
                                <RotateCw size={14} /> MOTOR SHAFT SPEED (A3144)
                            </div>
                            <div style={{ fontSize: "20px", fontWeight: "800", color: "#F8FAFC", marginTop: "4px" }}>
                                {rpm !== undefined && rpm !== null ? rpm : "--"} <span style={{ fontSize: "13px", fontWeight: "600", color: "#94A3B8" }}>RPM</span>
                            </div>
                            <div style={{ fontSize: "10px", color: "#64748B", marginTop: "2px" }}>Hall Interrupt Tachometer</div>
                        </div>

                        <div style={{ background: "#16222E", padding: "12px 14px", borderRadius: "10px", border: "1px solid rgba(148,163,184,0.12)" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px", color: vibrationDigital === 1 ? "#EF4444" : "#00E5BF", fontSize: "11px", fontWeight: "600" }}>
                                <ShieldAlert size={14} /> DIGITAL SHOCK (SW-420)
                            </div>
                            <div style={{
                                fontSize: "16px",
                                fontWeight: "800",
                                color: vibrationDigital === 1 ? "#EF4444" : "#00E5BF",
                                marginTop: "6px"
                            }}>
                                {vibrationDigital === 1 ? "SHOCK DETECTED" : "NORMAL (STABLE)"}
                            </div>
                            <div style={{ fontSize: "10px", color: "#64748B", marginTop: "4px" }}>Spring-Type Digital Sensor</div>
                        </div>

                        <div style={{ background: "#16222E", padding: "12px 14px", borderRadius: "10px", border: "1px solid rgba(148,163,184,0.12)" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "6px", color: "#8B5CF6", fontSize: "11px", fontWeight: "600" }}>
                                <Compass size={14} /> TRIAXIAL ACCEL (ADXL345)
                            </div>
                            <div style={{ fontSize: "12.5px", fontWeight: "700", color: "#F8FAFC", marginTop: "4px" }}>
                                X: {accelX ?? "--"} | Y: {accelY ?? "--"} | Z: {accelZ ?? "--"}
                            </div>
                            <div style={{ fontSize: "10px", color: "#94A3B8", marginTop: "2px" }}>
                                Vector Mag: <strong style={{ color: "#00E5BF" }}>{accelMagnitude ?? "--"} m/s²</strong>
                            </div>
                        </div>
                    </div>
                </div>

                {/* CNC SPECIFIC METRICS CHIP (IF APPLICABLE) */}
                {cncMetrics && (
                    <div className="cnc-metrics-strip" style={{ marginTop: "16px" }}>
                        <div className="cnc-strip-item">
                            <span>Spindle Speed</span>
                            <strong>{cncMetrics.spindle_speed} RPM</strong>
                        </div>
                        <div className="cnc-strip-item">
                            <span>Spindle Load</span>
                            <strong>{cncMetrics.spindle_load}%</strong>
                        </div>
                        <div className="cnc-strip-item">
                            <span>Coolant Temp</span>
                            <strong>{cncMetrics.coolant_temp} °C</strong>
                        </div>
                        <div className="cnc-strip-item">
                            <span>Coolant Level</span>
                            <strong>{cncMetrics.coolant_level}%</strong>
                        </div>
                        <div className="cnc-strip-item">
                            <span>Tool Wear</span>
                            <strong style={{ color: cncMetrics.tool_wear >= 70 ? "#EF4444" : cncMetrics.tool_wear >= 50 ? "#F59E0B" : "#00E5BF" }}>
                                {cncMetrics.tool_wear}%
                            </strong>
                        </div>
                        <Link to={`/machines/${selectedMachine}`} className="cnc-inspect-link">
                            Detailed CNC Diagnostics →
                        </Link>
                    </div>
                )}
            </section>

            {/* =========================================================
                SEPARATE BLOCK 3: LIVE SENSOR MONITORING
                ========================================================= */}
            <section id="sensors" className="dashboard-section">
                <div className="section-header">
                    <div>
                        <div className="section-kicker">
                            <Activity size={13} /> CONTINUOUS TELEMETRY
                        </div>
                        <h2>Live Sensor Monitoring & History</h2>
                        <p>Dynamic multi-sensor time-series stream across thermal, vibration velocity, and electrical load.</p>
                    </div>

                    <div className="section-live-status">
                        <span className="status-dot"></span>
                        {isStale ? "FROZEN (STALE)" : "LIVE STREAM (2s)"}
                    </div>
                </div>

                <div className="sensor-chart-panel">
                    <SensorChart data={sensorHistory} />
                </div>

                <div className="trend-placeholder">
                    <div className="trend-line">
                        <div>
                            <span>Thermal Sensor Stream</span>
                            <small>DHT11 Temperature (°C)</small>
                        </div>
                        <strong style={{ color: getTempStatus(temperature) === "Critical" ? "#EF4444" : getTempStatus(temperature) === "Warning" ? "#F59E0B" : "#F8FAFC" }}>
                            {temperature !== null ? `${temperature} °C` : "--"}
                        </strong>
                    </div>

                    <div className="trend-line">
                        <div>
                            <span>Relative Humidity Stream</span>
                            <small>DHT11 Capacitive Humidity (%)</small>
                        </div>
                        <strong style={{ color: "#38BDF8" }}>
                            {humidity !== null ? `${humidity} %` : "--"}
                        </strong>
                    </div>

                    <div className="trend-line">
                        <div>
                            <span>Vibration &amp; Accelerometer</span>
                            <small>ADXL345 Triaxial Deviation (m/s²)</small>
                        </div>
                        <strong style={{ color: getVibStatus(vibration) === "Critical" ? "#EF4444" : getVibStatus(vibration) === "Warning" ? "#F59E0B" : "#8B5CF6" }}>
                            {vibration !== null ? `${vibration} m/s²` : "--"}
                        </strong>
                    </div>

                    <div className="trend-line">
                        <div>
                            <span>Electrical Current Stream</span>
                            <small>ACS712 20A Hall Effect (A)</small>
                        </div>
                        <strong style={{ color: getCurrStatus(current) === "Critical" ? "#EF4444" : getCurrStatus(current) === "Warning" ? "#F59E0B" : "#00E5BF" }}>
                            {current !== null ? `${current} A` : "--"}
                        </strong>
                    </div>

                    <div className="trend-line">
                        <div>
                            <span>Motor Shaft Speed</span>
                            <small>A3144 Hall Effect Sensor (RPM)</small>
                        </div>
                        <strong style={{ color: "#F59E0B" }}>
                            {rpm !== null ? `${rpm} RPM` : "--"}
                        </strong>
                    </div>
                </div>
            </section>

            {/* =========================================================
                SEPARATE BLOCK 4: FAULT DETECTION & DIAGNOSTICS
                ========================================================= */}
            <FaultDetection
                machineStatus={machineStatus}
                faultMessage={faultMessage}
                faultExplanation={faultExplanation}
                recommendedAction={recommendedAction}
                warnings={warnings}
                faults={faults}
            />

            {/* =========================================================
                SEPARATE BLOCK 5: AI PREDICTION
                ========================================================= */}
            <AIPrediction
                aiPrediction={aiPrediction}
            />

            {/* =========================================================
                SEPARATE BLOCK 6: MAINTENANCE ASSISTANT (CHATBOT)
                ========================================================= */}
            <Chatbot
                messages={chatMessages}
                onSendMessage={handleSendMessage}
                isLoading={isChatLoading}
                activeMachineId={selectedMachine}
            />

            {/* =========================================================
                SEPARATE BLOCK 7: SETTINGS & HARDWARE GATEWAY
                ========================================================= */}
            <SettingsSection
                activeMachineId={selectedMachine}
                onFaultSimulate={handleFaultSimulate}
                currentSimulationMode={simulationMode}
            />
        </div>
    );
}
