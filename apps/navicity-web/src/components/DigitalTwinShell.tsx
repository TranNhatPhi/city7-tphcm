"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Clock,
  Compass,
  Cpu,
  Flame,
  Layers,
  MapPin,
  Navigation,
  Pause,
  Play,
  Radio,
  Sun,
  TrafficCone,
} from "lucide-react";
import SaigonViewport3D from "./SaigonViewport3D";
import type {
  CameraFlyTarget,
  LayerVisibility,
  LandmarkDto,
  ProjectResponse,
  SaigonWebScene,
  ServerInfo,
  SignalSnapshotDto,
  TelemetryFrame,
  TrafficMetricsDto,
  VehicleAgentDto,
} from "@/types/navicity";

const API_BASE = process.env.NEXT_PUBLIC_NAVICITY_API ?? "http://127.0.0.1:3030";
const WS_URL = API_BASE.replace(/^http/, "ws") + "/ws/telemetry";

export default function DigitalTwinShell() {
  const [info, setInfo] = useState<ServerInfo | null>(null);
  const [activeArea, setActiveArea] = useState<"v1a" | "v1b">("v1a");
  const [loadingArea, setLoadingArea] = useState(false);
  const [sceneData, setSceneData] = useState<SaigonWebScene | null>(null);
  const [wsStatus, setWsStatus] = useState<"connecting" | "live" | "offline">("connecting");
  const [fps, setFps] = useState<number>(60);
  const [rushHour, setRushHour] = useState<boolean>(false);

  const [hudClock, setHudClock] = useState<{
    hhmmss: string;
    tick: number;
    dayIndex: number;
    timeScale: number;
    metrics: TrafficMetricsDto;
  }>({
    hhmmss: "07:00:00",
    tick: 0,
    dayIndex: 0,
    timeScale: 1,
    metrics: {
      active_vehicles: 0,
      motorbikes: 0,
      cars_and_buses: 0,
      stopped_at_red: 0,
      bikes_in_through_alleys: 0,
      avg_speed_kmh: 0,
      rush_hour_mode: false,
    },
  });

  const [layers, setLayers] = useState<LayerVisibility>({
    chunkGrid: true,
    roadHierarchy: true,
    buildings: true,
    traffic: true,
    signals: true,
    nature: true,
    waterways: true,
  });

  const [flyTarget, setFlyTarget] = useState<CameraFlyTarget | null>(null);
  const [selectedPt, setSelectedPt] = useState<{
    x: number;
    z: number;
    cx: number;
    cz: number;
  } | null>(null);

  const [latInput, setLatInput] = useState("10.8012");
  const [lonInput, setLonInput] = useState("106.7115");
  const [projected, setProjected] = useState<ProjectResponse | null>(null);

  const vehiclesRef = useRef<VehicleAgentDto[]>([]);
  const signalsRef = useRef<SignalSnapshotDto[]>([]);
  const secondsOfDayRef = useRef<number>(7 * 3600);

  // Load selected Saigon area (`v1a` or `v1b`) from Rust server
  const loadArea = useCallback(async (area: "v1a" | "v1b") => {
    setLoadingArea(true);
    try {
      await fetch(`${API_BASE}/api/sim/area`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ area }),
      });
      const [infoRes, sceneRes] = await Promise.all([
        fetch(`${API_BASE}/api/info`),
        fetch(`${API_BASE}/api/scene?area=${area}`),
      ]);
      if (infoRes.ok) setInfo(await infoRes.json());
      if (sceneRes.ok) {
        const data: SaigonWebScene = await sceneRes.json();
        setSceneData(data);
        setActiveArea(area);
      }
    } catch {
      setWsStatus("offline");
    } finally {
      setLoadingArea(false);
    }
  }, []);

  useEffect(() => {
    loadArea("v1a");
  }, [loadArea]);

  // Live 20 Hz WebSocket telemetry (Graph Vehicles + Live Traffic Signals + KPIs)
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let lastHudUpdate = 0;

    const connect = () => {
      setWsStatus("connecting");
      ws = new WebSocket(WS_URL);
      ws.onopen = () => setWsStatus("live");
      ws.onmessage = (ev) => {
        try {
          const frame: TelemetryFrame = JSON.parse(ev.data);
          vehiclesRef.current = frame.vehicles;
          signalsRef.current = frame.signals;
          secondsOfDayRef.current = frame.seconds_of_day;
          const now = performance.now();
          if (now - lastHudUpdate > 160) {
            lastHudUpdate = now;
            setHudClock({
              hhmmss: frame.hhmmss,
              tick: frame.tick,
              dayIndex: frame.day_index,
              timeScale: frame.time_scale,
              metrics: frame.metrics,
            });
          }
        } catch {
          // ignore malformed packet
        }
      };
      ws.onclose = () => {
        setWsStatus("offline");
        reconnectTimer = setTimeout(connect, 2000);
      };
      ws.onerror = () => ws?.close();
    };

    connect();
    return () => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, []);

  const setTimeScale = async (scale: number) => {
    await fetch(`${API_BASE}/api/sim/timescale`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ time_scale: scale }),
    }).catch(() => {});
  };

  const setTimeOfDay = async (hours: number) => {
    secondsOfDayRef.current = hours * 3600;
    await fetch(`${API_BASE}/api/sim/timeofday`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hours }),
    }).catch(() => {});
  };

  const toggleRushHour = async () => {
    const next = !rushHour;
    setRushHour(next);
    await fetch(`${API_BASE}/api/sim/rushhour`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: next }),
    }).catch(() => {});
  };

  const flyToLandmark = (lm: LandmarkDto) => {
    const dist = Math.max(210, lm.height_m * 1.45);
    setFlyTarget({
      x: lm.x - dist * 0.72,
      y: Math.max(105, lm.height_m * 0.92),
      z: lm.z + dist * 0.85,
      lookX: lm.x,
      lookY: Math.min(80, lm.height_m * 0.35),
      lookZ: lm.z,
      nonce: Date.now(),
    });
  };

  const handleProjectCoord = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch(
        `${API_BASE}/api/project?lat=${encodeURIComponent(latInput)}&lon=${encodeURIComponent(lonInput)}`
      );
      if (res.ok) {
        const data: ProjectResponse = await res.json();
        setProjected(data);
        setFlyTarget({
          x: data.world.x - 190,
          y: 170,
          z: data.world.z + 220,
          lookX: data.world.x,
          lookY: 12,
          lookZ: data.world.z,
          nonce: Date.now(),
        });
      }
    } catch {
      // ignore offline
    }
  };

  const handleFps = useCallback((val: number) => setFps(val), []);
  const handleSelectPoint = useCallback(
    (pt: { x: number; z: number; cx: number; cz: number }) => setSelectedPt(pt),
    []
  );

  const hasV1b = info?.available_areas?.includes("v1b") ?? false;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-950 text-slate-100 select-none">
      {/* Full-Viewport Three.js 3D Saigon Canvas */}
      <SaigonViewport3D
        sceneData={sceneData}
        vehiclesRef={vehiclesRef}
        signalsRef={signalsRef}
        secondsOfDayRef={secondsOfDayRef}
        layers={layers}
        flyTarget={flyTarget}
        onFpsSample={handleFps}
        onSelectPoint={handleSelectPoint}
      />

      {/* Top Glassmorphic Telemetry Header */}
      <header className="pointer-events-none absolute top-3 right-3 left-3 z-20 flex flex-wrap items-center justify-between gap-2.5">
        <div className="pointer-events-auto flex items-center gap-3 rounded-xl border border-slate-700/60 bg-slate-900/85 px-4 py-2 shadow-xl backdrop-blur-md">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/20 text-sky-400">
            <Compass className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-sm font-bold tracking-wide text-white">
                NAVICITY <span className="font-normal text-sky-400">TP.HCM DIGITAL TWIN</span>
              </h1>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  wsStatus === "live"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-amber-500/20 text-amber-300"
                }`}
              >
                <Radio className="h-2.5 w-2.5" />
                {wsStatus === "live" ? "Rust WS Live" : wsStatus}
              </span>

              {/* V1a <-> V1b Map Scope Switcher */}
              <div className="ml-1 inline-flex rounded-lg border border-slate-700 bg-slate-950/70 p-0.5 text-[10px]">
                <button
                  onClick={() => loadArea("v1a")}
                  disabled={loadingArea}
                  className={`rounded-md px-2 py-0.5 font-semibold transition ${
                    activeArea === "v1a"
                      ? "bg-sky-500 text-slate-950"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  V1a · Quận 1 (6.25 km²)
                </button>
                <button
                  onClick={() => loadArea("v1b")}
                  disabled={!hasV1b || loadingArea}
                  className={`rounded-md px-2 py-0.5 font-semibold transition ${
                    activeArea === "v1b"
                      ? "bg-emerald-400 text-slate-950"
                      : hasV1b
                        ? "text-slate-300 hover:text-white"
                        : "cursor-not-allowed text-slate-600"
                  }`}
                >
                  V1b · Q1+Q3+Bình Thạnh (28 km²)
                </button>
              </div>
            </div>
            <p className="text-[11px] text-slate-400">
              {sceneData?.is_real_osm
                ? `${sceneData.report.buildings_extracted.toLocaleString()} nhà thật · ${sceneData.report.road_polylines.toLocaleString()} đường/hẻm (${sceneData.report.through_alley_segments.toLocaleString()} hẻm thông) · ${sceneData.report.tropical_trees.toLocaleString()} cây xanh · ${sceneData.report.traffic_signals} đèn đỏ`
                : "Đang tải dữ liệu địa lý UTM Zone 48N..."}
            </p>
          </div>
        </div>

        {/* Live Traffic + Workstation Telemetry Pill */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-700/60 bg-slate-900/85 px-3.5 py-2 text-xs shadow-xl backdrop-blur-md">
          <div className="flex items-center gap-1.5 border-r border-slate-700/70 pr-2.5">
            <Activity className="h-3.5 w-3.5 text-emerald-400" />
            <span className="font-mono font-semibold text-emerald-300">{fps.toFixed(0)} FPS</span>
          </div>
          <div className="flex items-center gap-1.5 border-r border-slate-700/70 pr-2.5">
            <Clock className="h-3.5 w-3.5 text-amber-400" />
            <span className="font-mono font-semibold text-amber-200">{hudClock.hhmmss}</span>
          </div>
          <div className="flex items-center gap-1.5 border-r border-slate-700/70 pr-2.5">
            <Navigation className="h-3.5 w-3.5 text-sky-400" />
            <span className="font-mono text-slate-200">
              {hudClock.metrics.active_vehicles.toLocaleString()} xe ·{" "}
              {hudClock.metrics.avg_speed_kmh.toFixed(0)} km/h
            </span>
          </div>
          <div className="flex items-center gap-1.5 border-r border-slate-700/70 pr-2.5">
            <TrafficCone className="h-3.5 w-3.5 text-rose-400" />
            <span className="font-mono text-rose-200">
              Đèn đỏ: {hudClock.metrics.stopped_at_red}
            </span>
            <span className="font-mono text-amber-300">
              · Hẻm thông: {hudClock.metrics.bikes_in_through_alleys}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Cpu className="h-3.5 w-3.5 text-violet-400" />
            <span className="font-mono text-slate-300">
              {info ? `${info.hardware.logical_cpus} CPUs` : "..."}
            </span>
          </div>
        </div>
      </header>

      {/* Left Control Sidebar */}
      <aside className="absolute top-20 bottom-4 left-3 z-20 flex w-72 flex-col gap-2.5 overflow-y-auto pr-1">
        {/* Saigon Landmarks Quick-Fly */}
        <section className="rounded-xl border border-slate-700/60 bg-slate-900/82 p-3 shadow-xl backdrop-blur-md">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold tracking-wider text-slate-300 uppercase">
            <MapPin className="h-3.5 w-3.5 text-sky-400" />
            Địa danh Sài Gòn ({activeArea.toUpperCase()})
          </div>
          <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto pr-0.5">
            {sceneData?.landmarks.map((lm) => (
              <button
                key={lm.id}
                onClick={() => flyToLandmark(lm)}
                className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-left transition hover:border-sky-500/60 hover:bg-sky-950/40"
              >
                <div>
                  <div className="text-xs font-medium text-slate-100">{lm.name}</div>
                  <div className="text-[10px] text-slate-400">
                    {lm.district} · H={lm.height_m}m
                  </div>
                </div>
                <span className="font-mono text-[10px] text-sky-400">
                  ({Math.round(lm.x)}, {Math.round(lm.z)})
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* Saigon 24h Tropical Time & Rush Hour Simulator */}
        <section className="rounded-xl border border-slate-700/60 bg-slate-900/82 p-3 shadow-xl backdrop-blur-md">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold tracking-wider text-slate-300 uppercase">
            <span className="flex items-center gap-1.5">
              <Sun className="h-3.5 w-3.5 text-amber-400" />
              Thời gian &amp; Cao điểm
            </span>
            <button
              onClick={toggleRushHour}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                rushHour
                  ? "bg-rose-500 text-white"
                  : "border border-slate-700 bg-slate-800 text-slate-300 hover:border-rose-400"
              }`}
            >
              <Flame className="h-3 w-3" />
              {rushHour ? "CAO ĐIỂM ON" : "Giờ Cao Điểm"}
            </button>
          </div>
          <div className="mb-1.5 grid grid-cols-4 gap-1">
            {[
              { label: "06:00", h: 6 },
              { label: "12:00", h: 12 },
              { label: "17:30", h: 17.5 },
              { label: "21:00", h: 21 },
            ].map((preset) => (
              <button
                key={preset.label}
                onClick={() => setTimeOfDay(preset.h)}
                className="rounded-md border border-slate-700/80 bg-slate-800/70 py-1 font-mono text-[11px] text-slate-200 hover:border-amber-400/60 hover:text-amber-300"
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-4 gap-1">
            {[
              { label: "0x", val: 0, icon: Pause },
              { label: "1x", val: 1, icon: Play },
              { label: "60x", val: 60, icon: Play },
              { label: "600x", val: 600, icon: Play },
            ].map((s) => (
              <button
                key={s.label}
                onClick={() => setTimeScale(s.val)}
                className={`flex items-center justify-center gap-1 rounded-md border py-1 font-mono text-[11px] transition ${
                  hudClock.timeScale === s.val
                    ? "border-sky-400 bg-sky-500/20 text-sky-200"
                    : "border-slate-700/80 bg-slate-800/60 text-slate-300 hover:border-slate-500"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </section>

        {/* Layer Controls */}
        <section className="rounded-xl border border-slate-700/60 bg-slate-900/82 p-3 shadow-xl backdrop-blur-md">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold tracking-wider text-slate-300 uppercase">
            <Layers className="h-3.5 w-3.5 text-emerald-400" />
            Lớp Bản đồ Đô thị
          </div>
          <div className="space-y-1.5 text-xs">
            {(
              [
                ["buildings", "Kiến trúc, Cửa sổ đêm & Mái nhà"],
                ["nature", "Công viên & Cây xanh Nhiệt đới"],
                ["roadHierarchy", "Đường & Hẻm 5 cấp (C0–C4)"],
                ["signals", "Đèn giao thông OSM (Xanh/Đỏ)"],
                ["traffic", "Dòng xe máy & ô tô (SaigonGraph)"],
                ["waterways", "Sông Sài Gòn & Kênh rạch"],
                ["chunkGrid", "Lưới Chunk UTM (256m)"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex cursor-pointer items-center justify-between">
                <span className="text-slate-300">{label}</span>
                <input
                  type="checkbox"
                  checked={layers[key]}
                  onChange={() => setLayers((prev) => ({ ...prev, [key]: !prev[key] }))}
                  className="h-3.5 w-3.5 accent-sky-400"
                />
              </label>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-1 border-t border-slate-800 pt-2 text-[10px] text-slate-300">
            <span className="rounded bg-slate-700 px-1.5 py-0.5">C0/C1 Đường</span>
            <span className="rounded bg-sky-500/30 px-1.5 py-0.5 text-sky-200">C2 Hẻm xe hơi</span>
            <span className="rounded bg-amber-500/30 px-1.5 py-0.5 text-amber-200">
              C3 Hẻm thông
            </span>
            <span className="rounded bg-emerald-600/30 px-1.5 py-0.5 text-emerald-200">
              Công viên
            </span>
          </div>
        </section>

        {/* Live WGS84 -> UTM 48N Rust Geo-Projector */}
        <section className="rounded-xl border border-slate-700/60 bg-slate-900/82 p-3 shadow-xl backdrop-blur-md">
          <div className="mb-1.5 text-xs font-semibold tracking-wider text-slate-300 uppercase">
            Tra cứu GPS → UTM 48N (Rust)
          </div>
          <form onSubmit={handleProjectCoord} className="space-y-1.5">
            <div className="grid grid-cols-2 gap-1.5">
              <input
                value={latInput}
                onChange={(e) => setLatInput(e.target.value)}
                placeholder="Lat"
                className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 outline-none focus:border-sky-400"
              />
              <input
                value={lonInput}
                onChange={(e) => setLonInput(e.target.value)}
                placeholder="Lon"
                className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-100 outline-none focus:border-sky-400"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-md bg-sky-600 py-1 text-xs font-semibold text-white transition hover:bg-sky-500"
            >
              Chiếu &amp; Bay tới Tọa độ
            </button>
          </form>
          {projected && (
            <div className="mt-1.5 rounded bg-slate-950/70 p-2 font-mono text-[10px] text-slate-300">
              <div>
                UTM: E={projected.utm_easting.toFixed(1)} N={projected.utm_northing.toFixed(1)}
              </div>
              <div>
                World: ({projected.world.x.toFixed(1)}m, {projected.world.z.toFixed(1)}m) · Chunk (
                {projected.chunk_cx}, {projected.chunk_cz})
              </div>
            </div>
          )}
        </section>
      </aside>

      {/* Loading banner when switching V1a <-> V1b */}
      {loadingArea && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs">
          <div className="rounded-xl border border-sky-500/40 bg-slate-900/95 px-6 py-4 text-center shadow-2xl">
            <div className="text-sm font-semibold text-sky-300">
              Đang nạp bản đồ OpenStreetMap TP.HCM...
            </div>
            <div className="mt-1 text-xs text-slate-400">
              Dựng lưới Float32Array cho hàng chục nghìn công trình &amp; cây xanh
            </div>
          </div>
        </div>
      )}

      {/* Bottom-Right Coordinate Readout & Camera Controls Hint */}
      <footer className="pointer-events-none absolute right-3 bottom-3 z-20 flex flex-col items-end gap-1.5">
        {selectedPt && (
          <div className="rounded-lg border border-cyan-500/40 bg-slate-900/85 px-3 py-1.5 font-mono text-xs text-cyan-200 shadow-lg backdrop-blur-md">
            WorldPos: X={selectedPt.x.toFixed(1)}m E, Z={selectedPt.z.toFixed(1)}m S | Chunk (
            {selectedPt.cx}, {selectedPt.cz})
          </div>
        )}
        <div className="rounded-lg border border-slate-700/60 bg-slate-900/75 px-3 py-1.5 text-[11px] text-slate-300 backdrop-blur-md">
          <b>Chuột trái</b> Xoay · <b>Chuột phải</b> Kéo · <b>Cuộn</b> Zoom · <b>WASD / Q / E</b>{" "}
          Bay tự do · Bấm <b>21:00</b> xem cửa sổ Sài Gòn phát sáng về đêm!
        </div>
      </footer>
    </div>
  );
}
