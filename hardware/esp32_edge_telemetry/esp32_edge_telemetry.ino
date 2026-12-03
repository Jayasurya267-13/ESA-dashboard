/**
 * ======================================================================================
 * ESA DASHBOARD - EDGE AI PREDICTIVE MAINTENANCE SYSTEM
 * PHYSICAL ESP32 EDGE SENSOR NODE FIRMWARE
 * ======================================================================================
 * 
 * Target Machine Asset : MTR-001 (Industrial Motor Pump 01 - IoT Rig)
 * Edge Controller      : ESP32 DevKit V1 (38-pin / 30-pin)
 * Transmit Frequency   : Every 2.0 seconds (Non-blocking millis timer)
 * Ingestion Endpoint   : POST /api/telemetry
 * 
 * CONNECTED HARDWARE SENSORS:
 * 1. DHT11             : Temperature (°C) & Relative Humidity (%)
 * 2. ADXL345 (I2C)     : Triaxial Accelerometer (X, Y, Z m/s²), Magnitude & Vibration
 * 3. SW-420            : Digital Vibration Shock / Impact Sensor
 * 4. ACS712 20A        : Motor Electrical Current (A) via ADC
 * 5. A3144 Hall Effect : Motor Shaft RPM via Hardware Interrupt
 * 6. 16x2 I2C LCD      : Real-time on-site telemetry display
 * 7. Status LEDs       : Green (Normal), Yellow (Warning), Red (Critical)
 * 8. Piezo Buzzer      : Audible alarm on Critical machine threshold
 * 
 * ======================================================================================
 * PIN ASSIGNMENTS:
 * ======================================================================================
 * SDA                  : GPIO 21  (Shared I2C: ADXL345 + 16x2 LCD)
 * SCL                  : GPIO 22  (Shared I2C: ADXL345 + 16x2 LCD)
 * DHT11 Data           : GPIO 4   (Requires 4.7kΩ - 10kΩ pull-up to 3.3V)
 * SW-420 Digital Out   : GPIO 27  (Digital Input)
 * A3144 Hall Effect    : GPIO 26  (Hardware Interrupt, 10kΩ pull-up to 3.3V)
 * ACS712 Analog Out    : GPIO 34  (ADC1 Input - Note Voltage Divider Caution!)
 * Green Status LED     : GPIO 16  (Normal condition)
 * Yellow Status LED    : GPIO 17  (Warning condition)
 * Red Status LED       : GPIO 18  (Critical condition)
 * Piezo Buzzer         : GPIO 19  (Audible alert)
 * ======================================================================================
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <Adafruit_Sensor.h>
#include <Adafruit_ADXL345_U.h>
#include <DHT.h>
#include <LiquidCrystal_I2C.h>
#include <ArduinoJson.h>
#include "secrets.h"

// ======================================================================================
// CONFIGURATION: NETWORK & ENDPOINT
// ======================================================================================
// Wi-Fi Credentials (2.4 GHz network only)
const char* WIFI_SSID     = ESA_WIFI_SSID;
const char* WIFI_PASSWORD = ESA_WIFI_PASSWORD;

// Target FastAPI Telemetry Endpoint
// Local development on private LAN (Change to your computer's LAN IP):
const char* API_ENDPOINT  = "http://10.40.8.246:8000/api/telemetry";
// For Public HTTPS Deployment (e.g. ngrok, Render, Railway):
// const char* API_ENDPOINT = "https://your-backend.railway.app/api/telemetry";

// Asset Identification
const char* MACHINE_ID    = "MTR-001";

// ======================================================================================
// PIN DEFINITIONS
// ======================================================================================
#define PIN_SDA           21
#define PIN_SCL           22
#define PIN_DHT           4
#define PIN_SW420         27
#define PIN_HALL          26
#define PIN_ACS712        34
#define PIN_LED_GREEN     16
#define PIN_LED_YELLOW    17
#define PIN_LED_RED       18
#define PIN_BUZZER        19

// ======================================================================================
// DEMONSTRATION SAFETY THRESHOLDS (MTR-001 Edge Rig)
// ======================================================================================
const float THRESHOLD_TEMP_WARN    = 40.0; // °C
const float THRESHOLD_TEMP_CRIT    = 50.0; // °C
const float THRESHOLD_CURR_WARN    = 5.0;  // Amperes
const float THRESHOLD_CURR_CRIT    = 10.0; // Amperes
const float THRESHOLD_VIB_WARN     = 2.0;  // m/s² deviation from gravity
const float THRESHOLD_VIB_CRIT     = 4.0;  // m/s² deviation from gravity

// ======================================================================================
// SENSOR INSTANCES & STATE VARIABLES
// ======================================================================================
#define DHTTYPE DHT11
DHT dht(PIN_DHT, DHTTYPE);

// DHT11 sampling: minimum interval is approximately 2 seconds
const unsigned long DHT_READ_INTERVAL_MS = 2000;
unsigned long lastDHTReadTime = 0;

// Cached last valid readings
float currentTemp = 0.0f;
float currentHumidity = 0.0f;

bool dhtHasValidReading = false;
bool dhtReadingValid = false;

Adafruit_ADXL345_Unified accel = Adafruit_ADXL345_Unified(12345);
bool adxlFound = false;

// 16x2 I2C LCD (Typical I2C addresses are 0x27 or 0x3F)
LiquidCrystal_I2C lcd(0x27, 16, 2);
bool lcdFound = false;

// Hall Effect Tachometer (Interrupt-driven)
volatile unsigned long hallPulseCounter = 0;
unsigned long lastRpmCalcTime = 0;
float currentRpm = 0.0;
const int MAGNETS_ON_SHAFT = 1;

// ACS712 20A Current Sensor Calibration
// Sensitivity for ACS712-20A = 100 mV/A (0.100 V/A)
const float ACS712_SENSITIVITY = 0.100;
float zeroCurrentADC = 1860.0; // Calibrated dynamically during boot

// Non-blocking Telemetry Timing
const unsigned long TRANSMIT_INTERVAL_MS = 2000; // 2 seconds
unsigned long lastTransmitTime = 0;

// LCD Display Rotation
unsigned long lastLcdUpdateTime = 0;
int lcdPage = 0;

// Hardware Status String
String machineStatus = "Normal";

// ======================================================================================
// INTERRUPT SERVICE ROUTINE FOR HALL EFFECT RPM
// ======================================================================================
void IRAM_ATTR onHallPulse() {
    hallPulseCounter++;
}

// ======================================================================================
// SETUP
// ======================================================================================
void setup() {
    Serial.begin(115200);
    delay(500);
    Serial.println();
    Serial.println("==================================================");
    Serial.println("ESA PREDICTIVE MAINTENANCE - ESP32 EDGE NODE");
    Serial.println("Machine ID: " + String(MACHINE_ID));
    Serial.println("==================================================");

    // 1. Initialize Indicator GPIOs
    pinMode(PIN_LED_GREEN, OUTPUT);
    pinMode(PIN_LED_YELLOW, OUTPUT);
    pinMode(PIN_LED_RED, OUTPUT);
    pinMode(PIN_BUZZER, OUTPUT);

    digitalWrite(PIN_LED_GREEN, LOW);
    digitalWrite(PIN_LED_YELLOW, LOW);
    digitalWrite(PIN_LED_RED, LOW);
    digitalWrite(PIN_BUZZER, LOW);

    // 2. Initialize Digital Inputs
    pinMode(PIN_SW420, INPUT);
    pinMode(PIN_HALL, INPUT_PULLUP);
    attachInterrupt(digitalPinToInterrupt(PIN_HALL), onHallPulse, FALLING);

    // 3. Initialize I2C Bus
    Wire.begin(PIN_SDA, PIN_SCL);

    // 4. Initialize LCD
    Wire.beginTransmission(0x27);
    if (Wire.endTransmission() == 0) {
        lcdFound = true;
        lcd.init();
        lcd.backlight();
        lcd.setCursor(0, 0);
        lcd.print("ESA Edge Node");
        lcd.setCursor(0, 1);
        lcd.print("Booting Rig...");
    } else {
        Serial.println("[WARN] 16x2 LCD not detected at 0x27.");
    }

    // 5. Initialize DHT11
    dht.begin();
    lastDHTReadTime = millis() - DHT_READ_INTERVAL_MS;

    Serial.println("[INIT] DHT11 initialized.");
    Serial.println("[INFO] DHT11 sampling interval: 2000 ms.");

    // 6. Initialize ADXL345 Accelerometer
    if (accel.begin()) {
        adxlFound = true;
        accel.setRange(ADXL345_RANGE_16_G);
        Serial.println("[INIT] ADXL345 Triaxial Accelerometer online (Range: +/-16G).");
    } else {
        Serial.println("[ERROR] ADXL345 not detected! Check SDA (21) / SCL (22).");
    }

    // 7. Calibrate ACS712 Zero-Current Baseline (at 0A motor load)
    Serial.print("[INIT] Calibrating ACS712 current baseline");
    long adcSum = 0;
    for (int i = 0; i < 100; i++) {
        adcSum += analogRead(PIN_ACS712);
        delay(10);
        if (i % 20 == 0) Serial.print(".");
    }
    zeroCurrentADC = adcSum / 100.0;
    Serial.printf("\n[INIT] ACS712 Zero Baseline: %.1f ADC counts (~%.2f V)\n",
                  zeroCurrentADC, (zeroCurrentADC * 3.3 / 4095.0));

    // 8. Connect to Wi-Fi Network
    connectWiFi();

    // Visual confirmation
    digitalWrite(PIN_LED_GREEN, HIGH);
    delay(200);
    digitalWrite(PIN_LED_GREEN, LOW);

    Serial.println("[READY] ESP32 Edge Node initialization complete.");
}

// ======================================================================================
// WI-FI CONNECTION & AUTO-RECONNECTION
// ======================================================================================
void connectWiFi() {
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    Serial.printf("[WiFi] Connecting to SSID '%s'", WIFI_SSID);

    unsigned long startAttempt = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - startAttempt < 10000) {
        delay(400);
        Serial.print(".");
    }

    if (WiFi.status() == WL_CONNECTED) {
        Serial.println();
        Serial.println("[WiFi] Connected successfully!");
        Serial.printf("[WiFi] IP Address: %s | RSSI: %d dBm\n",
                      WiFi.localIP().toString().c_str(), WiFi.RSSI());
        if (lcdFound) {
            lcd.clear();
            lcd.setCursor(0, 0);
            lcd.print("WiFi Connected!");
            lcd.setCursor(0, 1);
            lcd.print(WiFi.localIP().toString());
            delay(1200);
        }
    } else {
        Serial.println();
        Serial.println("[WiFi] Connection timed out. Node will retry in background.");
    }
}

void handleWiFiReconnect() {
    if (WiFi.status() != WL_CONNECTED) {
        static unsigned long lastReconnectAttempt = 0;
        if (millis() - lastReconnectAttempt >= 5000) {
            lastReconnectAttempt = millis();
            Serial.println("[WiFi] Connection lost. Attempting reconnection...");
            WiFi.disconnect();
            WiFi.reconnect();
        }
    }
}

// ======================================================================================
// SENSOR READING FUNCTIONS
// ======================================================================================

// Read DHT11 Temperature & Humidity
// Read DHT11 only once every 2 seconds
void updateDHT() {
    unsigned long now = millis();

    if (now - lastDHTReadTime < DHT_READ_INTERVAL_MS) {
        return;
    }

    lastDHTReadTime = now;

    float temperature = dht.readTemperature();
    float humidity = dht.readHumidity();

    if (isnan(temperature) || isnan(humidity)) {
        dhtReadingValid = false;

        Serial.println("[DHT11 ERROR] Reading failed.");
        Serial.println("[DHT11] Keeping previous valid readings.");
        return;
    }

    // Accept only valid readings
    currentTemp = temperature;
    currentHumidity = humidity;

    dhtHasValidReading = true;
    dhtReadingValid = true;

    Serial.printf(
        "[DHT11 OK] Temperature: %.1f C | Humidity: %.1f%%\n",
        currentTemp,
        currentHumidity
    );
}
// Read ADXL345 Acceleration, Magnitude & Vibration Deviation

// Read ADXL345 Acceleration, Magnitude & Vibration Deviation
void readADXL345(float &ax, float &ay, float &az,
                 float &magnitude, float &vibration) {

    if (!adxlFound) {
        ax = 0.0f;
        ay = 0.0f;
        az = 9.80665f;
        magnitude = 9.80665f;
        vibration = 0.0f;

        Serial.println("[ERROR] ADXL345 not detected!");
        return;
    }

    sensors_event_t event;
    accel.getEvent(&event);

    // Adafruit ADXL345 already provides m/s²
    ax = event.acceleration.x;
    ay = event.acceleration.y;
    az = event.acceleration.z;

    // Calculate total acceleration magnitude
    magnitude = sqrtf(ax * ax + ay * ay + az * az);

    // Approximate deviation from static gravity
    vibration = fabsf(magnitude - 9.80665f);
}

// Read ACS712 Motor Current RMS
float readCurrentRMS() {
    long sumSq = 0;
    int samples = 150;
    for (int i = 0; i < samples; i++) {
        int raw = analogRead(PIN_ACS712);
        long diff = raw - zeroCurrentADC;
        sumSq += (diff * diff);
        delayMicroseconds(200);
    }
    float rmsADC = sqrt(sumSq / (float)samples);
    float voltageRMS = (rmsADC * 3.3) / 4095.0;
    float currentAmps = voltageRMS / ACS712_SENSITIVITY;

    // Filter out residual ADC noise floor below 0.15A
    if (currentAmps < 0.15) currentAmps = 0.0;
    return currentAmps;
}

// Calculate Motor RPM from A3144 Hall Effect Pulse Interrupts
float calculateRPM() {
    unsigned long now = millis();
    unsigned long timeDelta = now - lastRpmCalcTime;
    if (timeDelta < 100) return currentRpm; // avoid divide by zero

    noInterrupts();
    unsigned long pulses = hallPulseCounter;
    hallPulseCounter = 0;
    interrupts();

    lastRpmCalcTime = now;
    // RPM = (pulses / magnets) * (60,000 / timeDeltaMs)
    float rpm = ((float)pulses / (float)MAGNETS_ON_SHAFT) * (60000.0 / (float)timeDelta);
    currentRpm = round(rpm);
    return currentRpm;
}

// Read SW-420 Digital Shock Sensor (1 = Shock/Vibration detected, 0 = Normal)
int readSW420() {
    return digitalRead(PIN_SW420);
}

// ======================================================================================
// MACHINE STATE CLASSIFICATION & LOCAL INDICATORS
// ======================================================================================
void updateMachineStateAndIndicators(
    float temp,
    float vib,
    float current,
    int shock
) {
    bool temperatureCritical =
        dhtHasValidReading && temp >= THRESHOLD_TEMP_CRIT;

    bool temperatureWarning =
        dhtHasValidReading && temp >= THRESHOLD_TEMP_WARN;

    if (temperatureCritical ||
        current >= THRESHOLD_CURR_CRIT ||
        vib >= THRESHOLD_VIB_CRIT) {

        machineStatus = "Critical";

        digitalWrite(PIN_LED_GREEN, LOW);
        digitalWrite(PIN_LED_YELLOW, LOW);
        digitalWrite(PIN_LED_RED, HIGH);

        digitalWrite(
            PIN_BUZZER,
            (millis() / 250) % 2 == 0 ? HIGH : LOW
        );
    }
    else if (
        temperatureWarning ||
        current >= THRESHOLD_CURR_WARN ||
        vib >= THRESHOLD_VIB_WARN ||
        shock == 1
    ) {
        machineStatus = "Warning";

        digitalWrite(PIN_LED_GREEN, LOW);
        digitalWrite(PIN_LED_YELLOW, HIGH);
        digitalWrite(PIN_LED_RED, LOW);
        digitalWrite(PIN_BUZZER, LOW);
    }
    else {
        machineStatus = "Normal";

        digitalWrite(PIN_LED_GREEN, HIGH);
        digitalWrite(PIN_LED_YELLOW, LOW);
        digitalWrite(PIN_LED_RED, LOW);
        digitalWrite(PIN_BUZZER, LOW);
    }
}

// ======================================================================================
// 16x2 I2C LCD DISPLAY UPDATE
// ======================================================================================
void updateLCD(
    float temp,
    float hum,
    float vib,
    float curr,
    float rpm,
    int shock
) {
    if (!lcdFound) return;

    if (millis() - lastLcdUpdateTime >= 2000) {
        lastLcdUpdateTime = millis();

        lcdPage = (lcdPage + 1) % 2;
        lcd.clear();

        if (lcdPage == 0) {
            lcd.setCursor(0, 0);

            if (dhtReadingValid) {
                lcd.printf("T:%.1fC H:%.0f%%", temp, hum);
            } else {
                lcd.print("T:--.-C H:--%");
            }

            lcd.setCursor(0, 1);
            lcd.printf("ST:%s", machineStatus.c_str());

            if (WiFi.status() == WL_CONNECTED) {
                lcd.setCursor(14, 1);
                lcd.print("WF");
            }
        }
        else {
            lcd.setCursor(0, 0);
            lcd.printf("I:%.1fA V:%.1f", curr, vib);

            lcd.setCursor(0, 1);
            lcd.printf("RPM:%.0f Shk:%d", rpm, shock);
        }
    }
}
// ======================================================================================
// TELEMETRY UPLOAD TO FASTAPI BACKEND (POST /api/telemetry)
// ======================================================================================
void uploadTelemetry(
    float temp, float hum,
    float ax, float ay, float az,
    float mag, float vib,
    float curr, float rpm,
    int shock
) {
    if (WiFi.status() != WL_CONNECTED) {
        Serial.println("[HTTP] Upload skipped: Wi-Fi not connected.");
        return;
    }

    HTTPClient http;
    http.begin(API_ENDPOINT);
    http.addHeader("Content-Type", "application/json");
    http.setTimeout(4000);

    StaticJsonDocument<512> doc;

    doc["machine_id"] = MACHINE_ID;

    // Send actual DHT11 values only when the latest reading is valid.
    if (dhtReadingValid) {
        doc["temperature"] = roundf(temp * 10.0f) / 10.0f;
        doc["humidity"] = roundf(hum * 10.0f) / 10.0f;
    } else {
        doc["temperature"] = nullptr;
        doc["humidity"] = nullptr;
    }

    doc["dht_valid"] = dhtReadingValid;

    doc["current"] = roundf(curr * 100.0f) / 100.0f;
    doc["rpm"] = roundf(rpm);

    doc["accel_x"] = roundf(ax * 1000.0f) / 1000.0f;
    doc["accel_y"] = roundf(ay * 1000.0f) / 1000.0f;
    doc["accel_z"] = roundf(az * 1000.0f) / 1000.0f;

    doc["accel_magnitude"] = roundf(mag * 1000.0f) / 1000.0f;
    doc["vibration"] = roundf(vib * 100.0f) / 100.0f;
    doc["vibration_digital"] = shock;

    doc["machine_status"] = machineStatus;
    doc["device_timestamp"] = millis();

    String payload;
    serializeJson(doc, payload);

    Serial.println("\n[HTTP] Transmitting telemetry packet");
    Serial.println("[HTTP] Payload: " + payload);

    int httpResponseCode = http.POST(payload);

    if (httpResponseCode > 0) {
        String response = http.getString();

        Serial.printf(
            "[HTTP] Success! Status Code: %d\n",
            httpResponseCode
        );

        Serial.println("[HTTP] Server Response: " + response);
    } else {
        Serial.printf(
            "[HTTP] POST Failed! Error: %s (Code: %d)\n",
            http.errorToString(httpResponseCode).c_str(),
            httpResponseCode
        );
    }

    http.end();
}
// ======================================================================================
// MAIN LOOP
// ======================================================================================
void loop() {
    // 1. Maintain Wi-Fi connectivity
    handleWiFiReconnect();

    // 2. Update DHT11 only when its 2-second interval is reached
    updateDHT();

    float temp = currentTemp;
    float hum = currentHumidity;

    // 3. Read accelerometer
    float ax, ay, az, mag, vib;

    readADXL345(ax, ay, az, mag, vib);

    // 4. Read other sensors
    float curr = readCurrentRMS();
    float rpm = calculateRPM();
    int shock = readSW420();

    // 5. Update machine state and indicators
    updateMachineStateAndIndicators(
        temp, vib, curr, shock
    );

    // 6. Update LCD
    updateLCD(
        temp, hum, vib, curr, rpm, shock
    );

    // 7. Upload telemetry every 2 seconds
    unsigned long now = millis();

    if (now - lastTransmitTime >= TRANSMIT_INTERVAL_MS) {
        lastTransmitTime = now;

        if (dhtReadingValid) {
            Serial.printf(
                "\n[SENSORS] T:%.1f C | H:%.1f%%",
                temp, hum
            );
        } else {
            Serial.print("\n[SENSORS] DHT11: INVALID");
        }

        Serial.printf(
            " | I:%.2fA | RPM:%.0f | Vib:%.2fm/s2"
            " | Shock:%d | State:%s\n",
            curr,
            rpm,
            vib,
            shock,
            machineStatus.c_str()
        );

        uploadTelemetry(
            temp, hum,
            ax, ay, az,
            mag, vib,
            curr, rpm,
            shock
        );
    }

    delay(20);
}