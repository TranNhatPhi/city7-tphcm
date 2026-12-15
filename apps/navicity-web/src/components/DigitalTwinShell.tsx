"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { resolveApiBase, telemetryWsUrl } from "@/lib/apiEndpoints";
import {
  Activity,
  Award,
  Backpack,
  Ban,
  Bike,
  Car,
  CheckCircle2,
  Clock,
  CloudRain,
  Coffee,
  Compass,
  Cpu,
  Download,
  Eye,
  Flag,
  Flame,
  Footprints,
  Layers,
  MapPin,
  MessageCircle,
  Navigation,
  Radio,
  RotateCcw,
  Save,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sun,
  TrafficCone,
  Upload,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import SaigonViewport3D from "./SaigonViewport3D";
import SaigonMinimap from "./SaigonMinimap";
import { SaigonAudioEngine } from "./SaigonAudioEngine";
import { SAIGON_CHARACTERS, type CharacterId } from "./SaigonCharacterRig";
import { SAIGON_VEHICLE_SPECS } from "./SaigonVehicleGarage";
import {
  buildSaigonMissions,
  buildSaigonNpcDialogue,
  NPC_ARCHETYPE_NAMES,
  SAIGON_STREET_FOOD_MENU,
  type MissionProgress,
  type SaigonMission,
  type SaigonShopItem,
} from "./SaigonGameplayData";
import type {
  CameraFlyTarget,
  CongestionSegmentDto,
  ControlMode,
  LayerVisibility,
  LandmarkDto,
  NearbyInteractable,
  PedestrianSnapshotDto,
  PlayerHudTelemetry,
  PlayerSaveStateDto,
  ProjectResponse,
  RoadClosureZoneDto,
  SaigonRouteDto,
  SaigonWebScene,
  ServerInfo,
  SidewalkStallDto,
  SignalSnapshotDto,
  TelemetryFrame,
  TrafficMetricsDto,
  TrafficViolationEvent,
  UrbanLifeMetricsDto,
  VehicleAgentDto,
  VehicleId,
  WeatherMode,
  WeatherStateDto,
} from "@/types/navicity";

const API_BASE = resolveApiBase(process.env.NEXT_PUBLIC_NAVICITY_API);

/** Mirrors Rust `navicity_urban::classify_saigon_pop_zone` for live GTA V PopZone HUD readout. */
function classifySaigonPopZoneLabel(x: number, z: number): string {
  if (x < -1100) return "Chợ Lớn Q.5 · Q.10";
  if (x > 1050 && z > -1400) return "Bờ sông Thủ Thiêm";
  if (z < -1350) return "Bình Thạnh · Hàng Xanh";
  if (x > 220 && z > -1150 && z < 350) return "Q.1 Tài chính · Nguyễn Huệ";
  return "Chợ Bến Thành · Trung tâm";
}

export default function DigitalTwinShell() {
  const [info, setInfo] = useState<ServerInfo | null>(null);
  const [sceneData, setSceneData] = useState<SaigonWebScene | null>(null);
  const [wsStatus, setWsStatus] = useState<"connecting" | "live" | "offline">("connecting");
  const [fps, setFps] = useState<number>(60);

  // Interactive modes (Phase 5 Weather, Phase 6 Player, GTA Character & Supercar Garage, Phase 9 Planner)
  const [controlMode, setControlMode] = useState<ControlMode>("observer");
  const [characterId, setCharacterId] = useState<CharacterId>("minh");
  const [customGlbUrl, setCustomGlbUrl] = useState<string | null>(null);
  const glbInputRef = useRef<HTMLInputElement | null>(null);
  const [vehicleId, setVehicleId] = useState<VehicleId>("supercar");
  const [closureToolActive, setClosureToolActive] = useState(false);
  const [rushHour, setRushHour] = useState(false);
  const [signalCycle, setSignalCycle] = useState(60);
  const [playerHud, setPlayerHud] = useState<PlayerHudTelemetry>({
    speedKmh: 0,
    x: 42,
    z: -48,
    headingDeg: 41,
    nitroPct: 100,
    nitroActive: false,
    gear: 1,
    rpm: 0.16,
    isDrifting: false,
    driftIntensity: 0,
  });

  const [hud, setHud] = useState<{
    hhmmss: string;
    timeScale: number;
    weather: WeatherStateDto;
    metrics: TrafficMetricsDto;
    urban: UrbanLifeMetricsDto;
  }>({
    hhmmss: "07:00:00",
    timeScale: 1,
    weather: {
      mode: "auto",
      rain_intensity: 0,
      road_wetness: 0,
      temperature_c: 31.5,
      humidity_pct: 74,
    },
    metrics: {
      active_vehicles: 0,
      motorbikes: 0,
      cars_and_buses: 0,
      stopped_at_red: 0,
      bikes_in_through_alleys: 0,
      avg_speed_kmh: 0,
      rush_hour_mode: false,
      signal_cycle_sec: 60,
      active_closures: 0,
    },
    urban: {
      total_macro_citizens: 9_500_000,
      at_home: 0,
      commuting: 0,
      at_work_school: 0,
      sidewalk_dining: 0,
      park_leisure: 0,
      open_sidewalk_stalls: 0,
      active_pedestrians: 0,
      sheltering_npcs: 0,
      seated_scenario_npcs: 0,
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
    npcsAndStalls: true,
    congestionHeatmap: false,
    hdrBloom: true,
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

  // High-frequency refs shared with Three.js loop (zero React render jitter!)
  const vehiclesRef = useRef<VehicleAgentDto[]>([]);
  const signalsRef = useRef<SignalSnapshotDto[]>([]);
  const pedestriansRef = useRef<PedestrianSnapshotDto[]>([]);
  const stallsRef = useRef<SidewalkStallDto[]>([]);
  const heatmapRef = useRef<CongestionSegmentDto[]>([]);
  const closuresRef = useRef<RoadClosureZoneDto[]>([]);
  const weatherRef = useRef<WeatherStateDto>(hud.weather);
  const secondsOfDayRef = useRef<number>(7 * 3600);

  // Phase 10: Saigon Gameplay State (Wallet VNĐ, Missions, Sidewalk Shop, NPC Dialogue, Inventory, Save/Load)
  const [moneyVnd, setMoneyVnd] = useState<number>(1_500_000);
  const [inventory, setInventory] = useState<Record<string, number>>({ ca_phe_sua_da: 1 });
  const [completedMissions, setCompletedMissions] = useState<string[]>([]);
  const [activeMission, setActiveMission] = useState<MissionProgress | null>(null);
  const [nearbyItem, setNearbyItem] = useState<NearbyInteractable | null>(null);
  const [showMissionModal, setShowMissionModal] = useState<boolean>(false);
  const [showInventoryModal, setShowInventoryModal] = useState<boolean>(false);
  const [showShopModal, setShowShopModal] = useState<boolean>(false);
  const [activeDialogue, setActiveDialogue] = useState<{
    speaker: string;
    lines: string[];
    tip: string;
  } | null>(null);
  const [gameplayToast, setGameplayToast] = useState<{ title: string; subtitle: string } | null>(
    null
  );
  const [playerTeleport, setPlayerTeleport] = useState<{
    x: number;
    z: number;
    yaw: number;
    nonce: number;
  } | null>(null);
  const [nitroRefillNonce, setNitroRefillNonce] = useState<number>(0);
  const [audioEnabled, setAudioEnabled] = useState<boolean>(false);
  const [streamStats, setStreamStats] = useState<{ loaded: number; total: number }>({
    loaded: 0,
    total: 0,
  });
  const [gpsRoute, setGpsRoute] = useState<SaigonRouteDto | null>(null);
  const lastRouteQueryRef = useRef<{
    x: number;
    z: number;
    gx: number;
    gz: number;
    vehicle: VehicleId;
  } | null>(null);
  const audioRef = useRef<SaigonAudioEngine | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nearbyRef = useRef<NearbyInteractable | null>(null);
  nearbyRef.current = nearbyItem;

  useEffect(() => {
    const engine = new SaigonAudioEngine();
    audioRef.current = engine;
    return () => {
      engine.dispose();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    audioRef.current?.update(
      controlMode,
      vehicleId,
      playerHud.speedKmh,
      playerHud.nitroActive,
      hud.weather.rain_intensity,
      playerHud.rpm,
      playerHud.driftIntensity
    );
  }, [
    controlMode,
    vehicleId,
    playerHud.speedKmh,
    playerHud.nitroActive,
    playerHud.rpm,
    playerHud.driftIntensity,
    hud.weather.rain_intensity,
  ]);

  const showToast = useCallback((title: string, subtitle: string) => {
    setGameplayToast({ title, subtitle });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setGameplayToast(null), 4500);
  }, []);

  const missions = useMemo(
    () => buildSaigonMissions(sceneData?.landmarks ?? []),
    [sceneData?.landmarks]
  );
  const currentMissionObj: SaigonMission | null = useMemo(() => {
    if (!activeMission) return null;
    return missions.find((m) => m.id === activeMission.missionId) ?? null;
  }, [activeMission, missions]);
  const currentMissionStep =
    currentMissionObj && activeMission
      ? currentMissionObj.steps[activeMission.stepIndex] ?? null
      : null;

  // GTA V Real A* Turn-by-Turn GPS Route Query (re-routes on target/vehicle change or >75m movement)
  useEffect(() => {
    if (!currentMissionStep) {
      setGpsRoute(null);
      lastRouteQueryRef.current = null;
      return;
    }
    const prev = lastRouteQueryRef.current;
    const movedM = prev ? Math.hypot(playerHud.x - prev.x, playerHud.z - prev.z) : Infinity;
    const targetChanged =
      !prev ||
      prev.gx !== currentMissionStep.x ||
      prev.gz !== currentMissionStep.z ||
      prev.vehicle !== vehicleId;

    if (!targetChanged && movedM < 75) return;

    lastRouteQueryRef.current = {
      x: playerHud.x,
      z: playerHud.z,
      gx: currentMissionStep.x,
      gz: currentMissionStep.z,
      vehicle: vehicleId,
    };

    const controller = new AbortController();
    const url = `${API_BASE}/api/route?x0=${playerHud.x.toFixed(1)}&z0=${playerHud.z.toFixed(1)}&x1=${currentMissionStep.x.toFixed(1)}&z1=${currentMissionStep.z.toFixed(1)}&vehicle=${vehicleId}`;
    fetch(url, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: SaigonRouteDto | null) => {
        if (data && data.points_xz.length >= 2) {
          setGpsRoute(data);
        }
      })
      .catch(() => {
        // Ignore transient aborts while moving
      });

    return () => controller.abort();
  }, [currentMissionStep, playerHud.x, playerHud.z, vehicleId]);

  // GTA 5 hotkeys: ESC closes modals / exits to Observer, F enters/exits vehicle, V cycles Garage, E interacts!
  useEffect(() => {
    const vehicleOrder: VehicleId[] = ["motorbike", "supercar", "sedan", "police"];
    const onHotkey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "Escape") {
        setShowLegalModal(false);
        setShowMissionModal(false);
        setShowInventoryModal(false);
        setShowShopModal(false);
        setActiveDialogue(null);
        setControlMode("observer");
        setClosureToolActive(false);
      } else if (e.code === "KeyF") {
        setClosureToolActive(false);
        setControlMode((prev) => (prev === "vehicle" ? "walk" : "vehicle"));
      } else if (e.code === "KeyV") {
        setClosureToolActive(false);
        setControlMode("vehicle");
        setVehicleId((prev) => vehicleOrder[(vehicleOrder.indexOf(prev) + 1) % vehicleOrder.length]);
      } else if (e.code === "KeyH" && !e.repeat) {
        audioRef.current?.playHorn(vehicleId);
      } else if (e.code === "KeyE" && !e.repeat) {
        const nb = nearbyRef.current;
        if (!nb) return;
        if (nb.kind === "stall") {
          setShowShopModal(true);
        } else if (nb.kind === "npc") {
          setActiveDialogue(
            buildSaigonNpcDialogue(
              nb.archetype ?? 0,
              characterId,
              weatherRef.current,
              secondsOfDayRef.current
            )
          );
        }
      }
    };
    window.addEventListener("keydown", onHotkey);
    return () => window.removeEventListener("keydown", onHotkey);
  }, [characterId, vehicleId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [infoRes, sceneRes] = await Promise.all([
          fetch(`${API_BASE}/api/info`),
          fetch(`${API_BASE}/api/scene`),
        ]);
        if (cancelled) return;
        if (infoRes.ok) setInfo(await infoRes.json());
        if (sceneRes.ok) {
          const data: SaigonWebScene = await sceneRes.json();
          setSceneData(data);
        }
      } catch {
        if (!cancelled) setWsStatus("offline");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let lastHudUpdate = 0;

    const connect = () => {
      setWsStatus("connecting");
      ws = new WebSocket(telemetryWsUrl(API_BASE, window.location));
      ws.onopen = () => setWsStatus("live");
      ws.onmessage = (ev) => {
        try {
          const frame: TelemetryFrame = JSON.parse(ev.data);
          vehiclesRef.current = frame.vehicles;
          signalsRef.current = frame.signals;
          pedestriansRef.current = frame.pedestrians;
          stallsRef.current = frame.open_stalls;
          heatmapRef.current = frame.congestion_heatmap;
          closuresRef.current = frame.road_closures;
          weatherRef.current = frame.weather;
          secondsOfDayRef.current = frame.seconds_of_day;

          const now = performance.now();
          if (now - lastHudUpdate > 180) {
            lastHudUpdate = now;
            setHud({
              hhmmss: frame.hhmmss,
              timeScale: frame.time_scale,
              weather: frame.weather,
              metrics: frame.metrics,
              urban: frame.urban,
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

  const setWeatherMode = async (mode: WeatherMode) => {
    await fetch(`${API_BASE}/api/sim/weather`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode }),
    }).catch(() => {});
  };

  const updateSignalCycle = async (val: number) => {
    setSignalCycle(val);
    await fetch(`${API_BASE}/api/sim/signal_cycle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cycle_sec: val }),
    }).catch(() => {});
  };

  const handlePlaceRoadClosure = useCallback(async (x: number, z: number) => {
    await fetch(`${API_BASE}/api/sim/road_closure`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ x, z, radius_m: 75 }),
    }).catch(() => {});
  }, []);

  const clearRoadClosures = async () => {
    await fetch(`${API_BASE}/api/sim/road_closure`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clear_all: true }),
    }).catch(() => {});
  };

  const flyToLandmark = (lm: LandmarkDto) => {
    setControlMode("observer");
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
        setControlMode("observer");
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

  // Vietnam Legal Compliance State (NĐ 147/2024/NĐ-CP & Luật TTATGTĐB 2024 / NĐ 168/2024/NĐ-CP)
  const [licensePoints, setLicensePoints] = useState<number>(12);
  const [totalFineVnd, setTotalFineVnd] = useState<number>(0);
  const [speedLimiterVn, setSpeedLimiterVn] = useState<boolean>(false);
  const [activeViolation, setActiveViolation] = useState<TrafficViolationEvent | null>(null);
  const [showLegalModal, setShowLegalModal] = useState<boolean>(false);
  const [sessionMinutes, setSessionMinutes] = useState<number>(0);
  const [healthReminderBanner, setHealthReminderBanner] = useState<boolean>(false);
  const violationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // NĐ 147/2024/NĐ-CP: Track daily session duration & show health notice every 30 minutes
  useEffect(() => {
    const startMs = Date.now();
    const id = setInterval(() => {
      const mins = Math.floor((Date.now() - startMs) / 60_000);
      setSessionMinutes(mins);
      if (mins > 0 && mins % 30 === 0) {
        setHealthReminderBanner(true);
      }
    }, 30_000);
    return () => clearInterval(id);
  }, []);

  const handleTrafficViolation = useCallback((ev: TrafficViolationEvent) => {
    audioRef.current?.playChime("alert");
    setLicensePoints((prev) => Math.max(0, prev - ev.pointsDeducted));
    setTotalFineVnd((prev) => prev + ev.fineVnd);
    setActiveViolation(ev);
    if (violationTimerRef.current) clearTimeout(violationTimerRef.current);
    violationTimerRef.current = setTimeout(() => setActiveViolation(null), 5000);
  }, []);

  const restoreLicensePoints = () => {
    setLicensePoints(12);
    setTotalFineVnd(0);
    setActiveViolation(null);
  };

  const startMission = (m: SaigonMission) => {
    setCharacterId(m.recommendedCharacter);
    setVehicleId(m.recommendedVehicle);
    setControlMode("vehicle");
    setActiveMission({
      missionId: m.id,
      stepIndex: 0,
      startedLicensePoints: licensePoints,
    });
    setShowMissionModal(false);
    showToast(`Bắt đầu: ${m.title}`, `Đi theo cột sáng GPS tới: ${m.steps[0].label}`);
  };

  const handleReachWaypoint = useCallback(() => {
    if (!activeMission || !currentMissionObj) return;
    const nextIdx = activeMission.stepIndex + 1;
    if (nextIdx < currentMissionObj.steps.length) {
      audioRef.current?.playChime("success");
      setActiveMission({ ...activeMission, stepIndex: nextIdx });
      showToast(
        `Đã hoàn thành chặng ${nextIdx}/${currentMissionObj.steps.length}!`,
        `Điểm tiếp theo: ${currentMissionObj.steps[nextIdx].label}`
      );
    } else {
      const safeBonus =
        licensePoints >= activeMission.startedLicensePoints
          ? currentMissionObj.safeDrivingBonusVnd
          : 0;
      const totalEarned = currentMissionObj.rewardVnd + safeBonus;
      audioRef.current?.playChime("success");
      setMoneyVnd((prev) => prev + totalEarned);
      setCompletedMissions((prev) =>
        prev.includes(currentMissionObj.id) ? prev : [...prev, currentMissionObj.id]
      );
      setActiveMission(null);
      showToast(
        `HOÀN THÀNH NHIỆM VỤ! +${totalEarned.toLocaleString("vi-VN")} đ`,
        safeBonus > 0
          ? `Gồm +${safeBonus.toLocaleString("vi-VN")} đ Thưởng An toàn Giao thông (Không mất điểm GPLX)!`
          : currentMissionObj.title
      );
    }
  }, [activeMission, currentMissionObj, licensePoints, showToast]);

  const buyShopItem = (item: SaigonShopItem) => {
    if (moneyVnd < item.priceVnd) {
      showToast("Không đủ số dư VNĐ", "Hãy hoàn thành nhiệm vụ Sài Gòn để kiếm thêm thu nhập.");
      return;
    }
    setMoneyVnd((prev) => prev - item.priceVnd);
    setInventory((prev) => ({ ...prev, [item.id]: (prev[item.id] ?? 0) + 1 }));
    showToast(
      `Đã mua ${item.emoji} ${item.name}`,
      `-${item.priceVnd.toLocaleString("vi-VN")} đ · Đã cất vào Túi đồ`
    );
  };

  const useInventoryItem = (item: SaigonShopItem) => {
    const count = inventory[item.id] ?? 0;
    if (count <= 0) return;
    setInventory((prev) => ({ ...prev, [item.id]: Math.max(0, (prev[item.id] ?? 1) - 1) }));
    setNitroRefillNonce((n) => n + 1);
    showToast(`Đã dùng ${item.emoji} ${item.name}`, "Năng lượng & bình Nitro (NOS) đã đầy 100%!");
  };

  const handleSaveGame = async () => {
    const payload: PlayerSaveStateDto = {
      character_id: characterId,
      vehicle_id: vehicleId,
      x: playerHud.x,
      z: playerHud.z,
      yaw: (playerHud.headingDeg * Math.PI) / 180,
      money_vnd: moneyVnd,
      license_points: licensePoints,
      total_fine_vnd: totalFineVnd,
      completed_missions: completedMissions,
      inventory,
      saved_at_iso: new Date().toISOString(),
    };
    try {
      localStorage.setItem("navicity_saigon_save", JSON.stringify(payload));
      const res = await fetch(`${API_BASE}/api/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        showToast(
          "Đã lưu tiến trình thành phố!",
          "Ghi vào Rust data/saves/saigon_profile.json & bộ nhớ trình duyệt."
        );
      } else {
        showToast("Đã lưu tạm trên trình duyệt", "Không kết nối được API lưu của Rust.");
      }
    } catch {
      showToast("Đã lưu tạm trên trình duyệt", "Lưu cục bộ qua localStorage.");
    }
  };

  const handleLoadGame = async () => {
    let loaded: PlayerSaveStateDto | null = null;
    try {
      const res = await fetch(`${API_BASE}/api/save`);
      if (res.ok) {
        const json = await res.json();
        if (json.exists && json.save) loaded = json.save as PlayerSaveStateDto;
      }
    } catch {
      // fallback to localStorage
    }
    if (!loaded) {
      const raw = localStorage.getItem("navicity_saigon_save");
      if (raw) {
        try {
          loaded = JSON.parse(raw) as PlayerSaveStateDto;
        } catch {
          loaded = null;
        }
      }
    }
    if (!loaded) {
      showToast("Chưa có dữ liệu đã lưu", "Hãy bấm nút Lưu trước để lưu vị trí, tiền VNĐ & túi đồ.");
      return;
    }
    if (loaded.character_id === "minh" || loaded.character_id === "khang" || loaded.character_id === "long") {
      setCharacterId(loaded.character_id);
    }
    // Older saves stored the sedan under its legacy id "vinfast".
    const savedVehicleId = loaded.vehicle_id === "vinfast" ? "sedan" : loaded.vehicle_id;
    if (
      savedVehicleId === "motorbike" ||
      savedVehicleId === "supercar" ||
      savedVehicleId === "sedan" ||
      savedVehicleId === "police"
    ) {
      setVehicleId(savedVehicleId);
    }
    setMoneyVnd(loaded.money_vnd);
    setLicensePoints(loaded.license_points);
    setTotalFineVnd(loaded.total_fine_vnd);
    setCompletedMissions(loaded.completed_missions ?? []);
    setInventory(loaded.inventory ?? {});
    setPlayerTeleport({ x: loaded.x, z: loaded.z, yaw: loaded.yaw, nonce: Date.now() });
    setControlMode("vehicle");
    showToast(
      "Đã khôi phục dữ liệu thành phố!",
      `Ví: ${loaded.money_vnd.toLocaleString("vi-VN")} đ · GPLX: ${loaded.license_points}/12đ`
    );
  };

  const handleNearby = useCallback((item: NearbyInteractable | null) => setNearbyItem(item), []);
  const handleStreamStats = useCallback(
    (s: { loaded: number; total: number }) => setStreamStats(s),
    []
  );
  const handleFps = useCallback((val: number) => setFps(val), []);
  const handlePlayerHud = useCallback((t: PlayerHudTelemetry) => setPlayerHud(t), []);
  const handleSelectPoint = useCallback(
    (pt: { x: number; z: number; cx: number; cz: number }) => setSelectedPt(pt),
    []
  );

  const fmtM = (n: number) => `${(n / 1_000_000).toFixed(2)}M`;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-950 text-slate-100 select-none">
      {/* Full-Viewport Three.js 3D Saigon Canvas */}
      <SaigonViewport3D
        apiBase={API_BASE}
        sceneData={sceneData}
        vehiclesRef={vehiclesRef}
        signalsRef={signalsRef}
        pedestriansRef={pedestriansRef}
        stallsRef={stallsRef}
        heatmapRef={heatmapRef}
        closuresRef={closuresRef}
        weatherRef={weatherRef}
        secondsOfDayRef={secondsOfDayRef}
        layers={layers}
        controlMode={controlMode}
        characterId={characterId}
        customGlbUrl={customGlbUrl}
        vehicleId={vehicleId}
        speedLimiterVn={speedLimiterVn}
        closureToolActive={closureToolActive}
        flyTarget={flyTarget}
        missionWaypoint={
          currentMissionStep && currentMissionObj
            ? {
                x: currentMissionStep.x,
                z: currentMissionStep.z,
                color: currentMissionObj.accentHex,
              }
            : null
        }
        gpsRoutePoints={gpsRoute?.points_xz ?? null}
        playerTeleport={playerTeleport}
        nitroRefillNonce={nitroRefillNonce}
        onFpsSample={handleFps}
        onPlayerTelemetry={handlePlayerHud}
        onTrafficViolation={handleTrafficViolation}
        onReachWaypoint={handleReachWaypoint}
        onNearbyInteractable={handleNearby}
        onStreamStats={handleStreamStats}
        onSelectPoint={handleSelectPoint}
        onPlaceRoadClosure={handlePlaceRoadClosure}
      />

      {/* Top Glassmorphic Telemetry Header */}
      <header className="pointer-events-none absolute top-3 right-3 left-3 z-20 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-3 rounded-xl border border-slate-700/60 bg-slate-900/85 px-3.5 py-2 shadow-xl backdrop-blur-md">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/20 text-sky-400">
            <Compass className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-sm font-bold tracking-wide text-white">
                NAVICITY <span className="font-normal text-sky-400">TP.HCM</span>
              </h1>
              {/* NĐ 147/2024/NĐ-CP Continuous Age Classification Badge */}
              <span
                title="Phân loại độ tuổi 12+ theo Nghị định 147/2024/NĐ-CP — Nội dung mô phỏng đô thị lành mạnh, không bạo lực"
                className="inline-flex items-center rounded border border-amber-400/70 bg-amber-400 px-1.5 py-0.5 font-mono text-[10px] font-black text-slate-950"
              >
                12+
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  wsStatus === "live"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-amber-500/20 text-amber-300"
                }`}
              >
                <Radio className="h-2.5 w-2.5" />
                {wsStatus === "live" ? "WS Live" : wsStatus}
              </span>

              {/* Unified Largest TP.HCM City Scope Badge (V2 8 Districts ~93 km²) */}
              <span className="inline-flex items-center rounded-md border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                TP.HCM · 8 Quận Trung Tâm (~93 km²)
              </span>

              {/* Procedural WebAudio Saigon Sound Toggle */}
              <button
                onClick={(e) => {
                  e.currentTarget.blur();
                  if (audioRef.current) setAudioEnabled(audioRef.current.toggle());
                }}
                title="Bật/tắt âm thanh Sài Gòn (Động cơ, Mưa nhiệt đới, Còi xe phím H)"
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition ${
                  audioEnabled
                    ? "border-sky-400 bg-sky-500/20 text-sky-200"
                    : "border-slate-700 bg-slate-950/70 text-slate-400 hover:text-white"
                }`}
              >
                {audioEnabled ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
                {audioEnabled ? "Âm thanh: BẬT" : "Âm thanh"}
              </button>

              {/* Vietnam Legal Compliance Policy Modal Trigger */}
              <button
                onClick={(e) => {
                  e.currentTarget.blur();
                  setShowLegalModal(true);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200 transition hover:bg-amber-500/25"
              >
                <Scale className="h-3 w-3" /> Pháp lý VN
              </button>

              {/* Phase 6: GTA 5 Camera / Walk / Saigon Garage Switcher */}
              <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-slate-700 bg-slate-950/75 p-0.5 text-[10px]">
                <button
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setControlMode("observer");
                  }}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold transition ${
                    controlMode === "observer"
                      ? "bg-slate-200 text-slate-950"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  <Eye className="h-3 w-3" /> Bay
                </button>
                <button
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setClosureToolActive(false);
                    setControlMode("walk");
                  }}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold transition ${
                    controlMode === "walk"
                      ? "bg-emerald-500 text-slate-950"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  <Footprints className="h-3 w-3" /> Đi Bộ
                </button>
                <button
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setClosureToolActive(false);
                    setVehicleId("motorbike");
                    setControlMode("vehicle");
                  }}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold transition ${
                    controlMode === "vehicle" && vehicleId === "motorbike"
                      ? "bg-rose-500 text-white"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  <Bike className="h-3 w-3" /> Xe Máy
                </button>
                <button
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setClosureToolActive(false);
                    setVehicleId("supercar");
                    setControlMode("vehicle");
                  }}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold transition ${
                    controlMode === "vehicle" && vehicleId === "supercar"
                      ? "bg-indigo-500 text-white shadow-sm shadow-indigo-500/40"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  <Zap className="h-3 w-3" /> Siêu Xe
                </button>
                <button
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setClosureToolActive(false);
                    setVehicleId("sedan");
                    setControlMode("vehicle");
                  }}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold transition ${
                    controlMode === "vehicle" && vehicleId === "sedan"
                      ? "bg-red-600 text-white"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  <Car className="h-3 w-3" /> Saigon GT
                </button>
                <button
                  onClick={(e) => {
                    e.currentTarget.blur();
                    setClosureToolActive(false);
                    setVehicleId("police");
                    setControlMode("vehicle");
                  }}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold transition ${
                    controlMode === "vehicle" && vehicleId === "police"
                      ? "bg-sky-500 text-slate-950"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  <ShieldAlert className="h-3 w-3" /> Tuần Tra
                </button>
              </div>
            </div>
            <p className="text-[10px] text-slate-400">
              {sceneData?.is_real_osm
                ? `${sceneData.report.buildings_extracted.toLocaleString()} nhà · ${sceneData.report.road_polylines.toLocaleString()} đường/hẻm · ${sceneData.report.tropical_trees.toLocaleString()} cây · ${sceneData.report.traffic_signals.toLocaleString()} đèn đỏ${
                    streamStats.total > 0
                      ? ` · Streaming ${streamStats.loaded}/${streamStats.total} chunks`
                      : ""
                  }`
                : "Đang nạp dữ liệu UTM 48N..."}
            </p>
          </div>
        </div>

        {/* Live Telemetry + Phase 10 Wallet / Missions / Inventory / Save-Load Bar */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-xl border border-slate-700/60 bg-slate-900/85 px-3 py-2 text-xs shadow-xl backdrop-blur-md">
          <div className="flex items-center gap-1 border-r border-slate-700/70 pr-2">
            <Wallet className="h-3.5 w-3.5 text-amber-400" />
            <span className="font-mono font-bold text-amber-300">
              {moneyVnd.toLocaleString("vi-VN")} đ
            </span>
          </div>
          <button
            onClick={(e) => {
              e.currentTarget.blur();
              setShowMissionModal(true);
            }}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
              activeMission
                ? "bg-amber-400 text-slate-950"
                : "border border-slate-700 bg-slate-950/70 text-slate-200 hover:border-amber-400"
            }`}
          >
            <Flag className="h-3 w-3" />
            Nhiệm vụ ({completedMissions.length}/{missions.length})
          </button>
          <button
            onClick={(e) => {
              e.currentTarget.blur();
              setShowInventoryModal(true);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950/70 px-2 py-0.5 text-[10px] font-semibold text-slate-200 transition hover:border-sky-400"
          >
            <Backpack className="h-3 w-3 text-sky-400" />
            Túi đồ ({Object.values(inventory).reduce((a, b) => a + b, 0)})
          </button>
          <div className="inline-flex items-center gap-0.5 border-r border-slate-700/70 pr-2">
            <button
              onClick={(e) => {
                e.currentTarget.blur();
                handleSaveGame();
              }}
              title="Lưu trạng thái (Vị trí, Tiền VNĐ, Túi đồ, Nhiệm vụ, Điểm GPLX)"
              className="inline-flex items-center gap-1 rounded-l-md border border-slate-700 bg-slate-950/70 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
            >
              <Save className="h-3 w-3" /> Lưu
            </button>
            <button
              onClick={(e) => {
                e.currentTarget.blur();
                handleLoadGame();
              }}
              title="Nạp lại tiến trình đã lưu"
              className="inline-flex items-center gap-1 rounded-r-md border border-l-0 border-slate-700 bg-slate-950/70 px-2 py-0.5 text-[10px] font-semibold text-sky-300 transition hover:bg-sky-500/20"
            >
              <Download className="h-3 w-3" /> Nạp
            </button>
          </div>
          <div className="flex items-center gap-1 border-r border-slate-700/70 pr-2">
            <Activity className="h-3.5 w-3.5 text-emerald-400" />
            <span className="font-mono font-semibold text-emerald-300">{fps.toFixed(0)} FPS</span>
          </div>
          <div className="flex items-center gap-1 border-r border-slate-700/70 pr-2">
            <Clock className="h-3.5 w-3.5 text-amber-400" />
            <span className="font-mono font-semibold text-amber-200">{hud.hhmmss}</span>
          </div>
          <div className="flex items-center gap-1 border-r border-slate-700/70 pr-2">
            <CloudRain className="h-3.5 w-3.5 text-sky-400" />
            <span className="font-mono text-sky-200">
              {hud.weather.temperature_c.toFixed(1)}°C
              {hud.weather.road_wetness > 0.1
                ? ` · Ướt ${Math.round(hud.weather.road_wetness * 100)}%`
                : ""}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <Navigation className="h-3.5 w-3.5 text-sky-400" />
            <span className="font-mono text-slate-200">
              {hud.metrics.active_vehicles.toLocaleString()} xe
            </span>
          </div>
          <div className="hidden items-center gap-1 xl:flex">
            <Cpu className="h-3.5 w-3.5 text-violet-400" />
            <span className="font-mono text-slate-300">
              {info ? `${info.hardware.logical_cpus} CPUs` : "..."}
            </span>
          </div>
        </div>
      </header>

      {/* Left Sidebar: Landmarks, Weather & Time, Layers (Leaves dedicated bottom-left slot for GTA Minimap!) */}
      <aside
        className={`absolute top-20 left-3 z-20 flex w-72 flex-col gap-2.5 overflow-y-auto pr-1 ${
          controlMode !== "observer" ? "bottom-48" : "bottom-7"
        }`}
      >
        {/* Saigon Landmarks */}
        <section className="rounded-xl border border-slate-700/60 bg-slate-900/82 p-3 shadow-xl backdrop-blur-md">
          <div className="mb-1.5 flex items-center gap-2 text-xs font-semibold tracking-wider text-slate-300 uppercase">
            <MapPin className="h-3.5 w-3.5 text-sky-400" />
            Địa danh TP.HCM
          </div>
          <div className="grid max-h-44 grid-cols-1 gap-1 overflow-y-auto pr-0.5">
            {sceneData?.landmarks.map((lm) => (
              <button
                key={lm.id}
                onClick={() => flyToLandmark(lm)}
                className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1 text-left transition hover:border-sky-500/60 hover:bg-sky-950/40"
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

        {/* Phase 5: Saigon 24h Time & Tropical Weather Control */}
        <section className="rounded-xl border border-slate-700/60 bg-slate-900/82 p-3 shadow-xl backdrop-blur-md">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold tracking-wider text-slate-300 uppercase">
            <span className="flex items-center gap-1.5">
              <Sun className="h-3.5 w-3.5 text-amber-400" />
              Thời gian &amp; Mưa Nhiệt đới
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
              {rushHour ? "CAO ĐIỂM" : "Cao Điểm"}
            </button>
          </div>
          <div className="mb-1.5 grid grid-cols-4 gap-1">
            {[
              { label: "06:00", h: 6 },
              { label: "12:00", h: 12 },
              { label: "15:45", h: 15.75 },
              { label: "21:00", h: 21 },
            ].map((p) => (
              <button
                key={p.label}
                onClick={() => setTimeOfDay(p.h)}
                className="rounded-md border border-slate-700/80 bg-slate-800/70 py-1 font-mono text-[11px] text-slate-200 hover:border-amber-400/60 hover:text-amber-300"
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="mb-2 grid grid-cols-4 gap-1">
            {[0, 1, 30, 300].map((val) => (
              <button
                key={val}
                onClick={() => setTimeScale(val)}
                className={`rounded-md border py-0.5 font-mono text-[10px] transition ${
                  hud.timeScale === val
                    ? "border-sky-400 bg-sky-500/20 text-sky-200"
                    : "border-slate-700/80 bg-slate-800/60 text-slate-300"
                }`}
              >
                {val}x
              </button>
            ))}
          </div>
          <div className="grid grid-cols-4 gap-1">
            {(
              [
                ["auto", "Tự động"],
                ["clear", "Nắng"],
                ["rain", "Mưa rào"],
                ["monsoon", "Mưa lớn"],
              ] as const
            ).map(([m, lbl]) => (
              <button
                key={m}
                onClick={() => setWeatherMode(m)}
                className={`rounded-md border py-1 text-[10px] font-semibold transition ${
                  hud.weather.mode === m
                    ? "border-sky-400 bg-sky-500/25 text-sky-100"
                    : "border-slate-700/80 bg-slate-800/60 text-slate-300 hover:border-sky-500/50"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </section>

        {/* Layer Controls */}
        <section className="rounded-xl border border-slate-700/60 bg-slate-900/82 p-3 shadow-xl backdrop-blur-md">
          <div className="mb-1.5 flex items-center gap-2 text-xs font-semibold tracking-wider text-slate-300 uppercase">
            <Layers className="h-3.5 w-3.5 text-emerald-400" />
            Lớp Bản đồ Đô thị
          </div>
          <div className="space-y-1 text-xs">
            {(
              [
                ["buildings", "Kiến trúc, Cửa sổ đêm & Mái nhà"],
                ["nature", "Công viên & 10k Cây xanh"],
                ["roadHierarchy", "Đường & Hẻm 5 cấp (C0–C4)"],
                ["signals", "Đèn giao thông OSM (Xanh/Đỏ)"],
                ["traffic", "Dòng xe máy & ô tô (SaigonGraph)"],
                ["npcsAndStalls", "NPC Đi bộ & Quán Vỉa hè 24h"],
                ["hdrBloom", "Đồ họa Đêm HDR Bloom (RAGE)"],
                ["congestionHeatmap", "Heatmap Kẹt xe Quy hoạch"],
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
        </section>
      </aside>

      {/* Right Sidebar: Phase 7 & 9 Urban Life Dashboard + Digital Twin Planning Tools */}
      <aside className="absolute top-20 right-3 z-20 flex w-68 flex-col gap-2.5">
        {/* 9.5M Digital Twin Population & 24h Sidewalk Economy */}
        <section className="rounded-xl border border-slate-700/60 bg-slate-900/82 p-3 shadow-xl backdrop-blur-md">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold tracking-wider text-slate-300 uppercase">
            <span className="flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-emerald-400" />
              Đời sống TP.HCM ({fmtM(hud.urban.total_macro_citizens)})
            </span>
          </div>
          <div className="space-y-1 text-[11px]">
            <div className="flex justify-between text-slate-300">
              <span>Ở nhà / Dân cư</span>
              <span className="font-mono text-slate-100">{fmtM(hud.urban.at_home)}</span>
            </div>
            <div className="flex justify-between text-slate-300">
              <span>Đang đi làm / học</span>
              <span className="font-mono text-sky-300">{fmtM(hud.urban.at_work_school)}</span>
            </div>
            <div className="flex justify-between text-slate-300">
              <span>Đang lưu thông</span>
              <span className="font-mono text-amber-300">{fmtM(hud.urban.commuting)}</span>
            </div>
            <div className="flex justify-between text-slate-300">
              <span>Kinh tế vỉa hè / Ăn uống</span>
              <span className="font-mono text-orange-300">{fmtM(hud.urban.sidewalk_dining)}</span>
            </div>
            <div className="mt-1.5 flex justify-between border-t border-slate-800 pt-1.5 text-[10px]">
              <span className="text-orange-200">
                Quán vỉa hè: <b>{hud.urban.open_sidewalk_stalls}</b> · Ngồi ghế:{" "}
                <b>{hud.urban.seated_scenario_npcs ?? 0}</b>
              </span>
              <span className="text-sky-300">
                Trú mưa: <b>{hud.urban.sheltering_npcs}</b>
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between rounded-md bg-slate-950/75 px-2 py-1 text-[10px]">
              <span className="text-slate-400">PopZone:</span>
              <span className="font-semibold text-emerald-300">
                {classifySaigonPopZoneLabel(playerHud.x, playerHud.z)}
              </span>
            </div>
          </div>
        </section>

        {/* Urban Planning Simulation Controls (Signal Timing + Road Closure) */}
        <section className="rounded-xl border border-slate-700/60 bg-slate-900/82 p-3 shadow-xl backdrop-blur-md">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-300 uppercase">
            <Ban className="h-3.5 w-3.5 text-rose-400" />
            Quy hoạch &amp; Mô phỏng Giao thông
          </div>
          <div className="mb-2.5">
            <div className="mb-1 flex justify-between text-[11px] text-slate-300">
              <span>Chu kỳ Đèn đỏ/Xanh</span>
              <span className="font-mono text-amber-300">{signalCycle}s</span>
            </div>
            <input
              type="range"
              min={20}
              max={120}
              step={5}
              value={signalCycle}
              onChange={(e) => updateSignalCycle(Number(e.target.value))}
              className="w-full accent-amber-400"
            />
          </div>
          <div className="flex gap-1.5">
            <button
              onClick={() => {
                setControlMode("observer");
                setClosureToolActive((v) => !v);
                setLayers((prev) => ({ ...prev, congestionHeatmap: true }));
              }}
              className={`flex-1 rounded-md py-1.5 text-[11px] font-semibold transition ${
                closureToolActive
                  ? "bg-rose-500 text-white shadow-lg shadow-rose-500/30"
                  : "border border-rose-500/50 bg-rose-950/50 text-rose-200 hover:bg-rose-900/60"
              }`}
            >
              {closureToolActive ? "Click lên đường để Đóng!" : "Đóng đường (Click bản đồ)"}
            </button>
            {hud.metrics.active_closures > 0 && (
              <button
                onClick={clearRoadClosures}
                className="rounded-md border border-slate-600 bg-slate-800 px-2 text-[11px] text-slate-200 hover:bg-slate-700"
              >
                Mở ({hud.metrics.active_closures})
              </button>
            )}
          </div>
        </section>

        {/* Live WGS84 -> UTM 48N Rust Geo-Projector */}
        <section className="rounded-xl border border-slate-700/60 bg-slate-900/82 p-3 shadow-xl backdrop-blur-md">
          <div className="mb-1.5 text-xs font-semibold tracking-wider text-slate-300 uppercase">
            Tra cứu GPS → UTM 48N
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

      {/* Phase 10: Active Mission Objective Tracker Banner (Top-Center) */}
      {currentMissionObj && currentMissionStep && activeMission && (
        <div className="pointer-events-auto absolute top-[4.5rem] left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-amber-400/60 bg-slate-900/92 px-4 py-2 shadow-2xl backdrop-blur-md">
          <Flag className="h-4 w-4 shrink-0" style={{ color: currentMissionObj.accentHex }} />
          <div>
            <div className="flex items-center gap-2 text-[11px] font-bold text-white">
              <span>
                Chặng {activeMission.stepIndex + 1}/{currentMissionObj.steps.length}:{" "}
                {currentMissionStep.label}
              </span>
              <span className="rounded bg-fuchsia-500/20 px-1.5 py-0.5 font-mono text-[10px] text-fuchsia-300">
                GPS{" "}
                {Math.round(
                  gpsRoute?.total_distance_m ??
                    Math.hypot(
                      currentMissionStep.x - playerHud.x,
                      currentMissionStep.z - playerHud.z
                    )
                )}
                m
                {gpsRoute ? ` · ~${Math.max(1, Math.round(gpsRoute.estimated_sec))}s` : ""}
                {gpsRoute && vehicleId === "motorbike" ? " (Hẻm thông)" : ""}
              </span>
            </div>
            <div className="text-[10px] text-slate-400">
              Thưởng: +{currentMissionObj.rewardVnd.toLocaleString("vi-VN")} đ · An toàn GT: +
              {currentMissionObj.safeDrivingBonusVnd.toLocaleString("vi-VN")} đ
            </div>
          </div>
          <button
            onClick={() => setActiveMission(null)}
            title="Hủy nhiệm vụ hiện tại"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Phase 10: Gameplay Reward / Save-Load Toast */}
      {gameplayToast && (
        <div className="pointer-events-none absolute top-32 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2.5 rounded-xl border border-emerald-400/60 bg-emerald-950/92 px-4 py-2 shadow-2xl backdrop-blur-md">
          <Award className="h-5 w-5 shrink-0 text-emerald-300" />
          <div>
            <div className="text-xs font-extrabold text-emerald-100">{gameplayToast.title}</div>
            <div className="text-[10px] text-emerald-300">{gameplayToast.subtitle}</div>
          </div>
        </div>
      )}

      {/* Phase 10: GTA 5 Bottom-Left Live GPS Minimap Radar */}
      {controlMode !== "observer" && (
        <div className="pointer-events-auto absolute bottom-8 left-3 z-30">
          <SaigonMinimap
            sceneData={sceneData}
            playerHud={playerHud}
            vehiclesRef={vehiclesRef}
            stallsRef={stallsRef}
            routePoints={gpsRoute?.points_xz ?? null}
            routeDistanceM={gpsRoute?.total_distance_m ?? null}
            waypoint={
              currentMissionStep && currentMissionObj
                ? {
                    x: currentMissionStep.x,
                    z: currentMissionStep.z,
                    label: currentMissionStep.label,
                    color: currentMissionObj.accentHex,
                  }
                : null
            }
          />
        </div>
      )}

      {/* Phase 10: Contextual [E] Interaction Prompt (Nearest Sidewalk Stall or Vietnamese NPC) */}
      {nearbyItem && controlMode !== "observer" && !showShopModal && !activeDialogue && (
        <button
          onClick={(e) => {
            e.currentTarget.blur();
            if (nearbyItem.kind === "stall") {
              setShowShopModal(true);
            } else {
              setActiveDialogue(
                buildSaigonNpcDialogue(
                  nearbyItem.archetype ?? 0,
                  characterId,
                  hud.weather,
                  secondsOfDayRef.current
                )
              );
            }
          }}
          className="pointer-events-auto absolute bottom-32 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-amber-400/80 bg-slate-900/95 px-4 py-1.5 text-xs font-bold text-amber-200 shadow-2xl backdrop-blur-md transition hover:scale-105"
        >
          <span className="rounded bg-amber-400 px-1.5 py-0.5 font-mono text-[10px] font-black text-slate-950">
            E
          </span>
          {nearbyItem.kind === "stall" ? (
            <>
              <Coffee className="h-3.5 w-3.5 text-amber-400" />
              Ghé Quán vỉa hè Sài Gòn ({nearbyItem.distM.toFixed(0)}m)
            </>
          ) : (
            <>
              <MessageCircle className="h-3.5 w-3.5 text-sky-400" />
              Trò chuyện với {NPC_ARCHETYPE_NAMES[nearbyItem.archetype ?? 0] ?? "Người dân"} (
              {nearbyItem.distM.toFixed(0)}m)
            </>
          )}
        </button>
      )}

      {/* Phase 10: Mission Board Modal */}
      {showMissionModal && (
        <div className="pointer-events-auto absolute inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-amber-400/40 bg-slate-900 p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-slate-700 pb-3">
              <div className="flex items-center gap-2.5">
                <Flag className="h-5 w-5 text-amber-400" />
                <div>
                  <h2 className="text-sm font-bold text-white">
                    Nhiệm Vụ Đô Thị TP.HCM (12+ Lành Mạnh)
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    Lái xe tuân thủ Luật GTĐB 2024 để nhận thêm Thưởng An toàn Giao thông!
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowMissionModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3">
              {missions.map((m) => {
                const done = completedMissions.includes(m.id);
                const isRunning = activeMission?.missionId === m.id;
                return (
                  <div
                    key={m.id}
                    className="flex flex-col justify-between gap-2 rounded-xl border border-slate-700/80 bg-slate-950/70 p-3.5 sm:flex-row sm:items-center"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: m.accentHex }}
                        />
                        <span className="text-xs font-bold text-white">{m.title}</span>
                        {done && (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" /> Đã xong
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400">{m.subtitle}</p>
                      <div className="flex flex-wrap gap-2 text-[10px]">
                        <span className="font-mono font-bold text-amber-300">
                          Thưởng: +{m.rewardVnd.toLocaleString("vi-VN")} đ
                        </span>
                        <span className="font-mono text-emerald-300">
                          + Thưởng An toàn GT: {m.safeDrivingBonusVnd.toLocaleString("vi-VN")} đ
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => startMission(m)}
                      className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                        isRunning
                          ? "bg-amber-400 text-slate-950"
                          : "bg-sky-600 text-white hover:bg-sky-500"
                      }`}
                    >
                      {isRunning ? "Đang chạy" : done ? "Chơi lại" : "Nhận nhiệm vụ"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Phase 10: Saigon Sidewalk Street-Food Shop Modal */}
      {showShopModal && (
        <div className="pointer-events-auto absolute inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-amber-400/40 bg-slate-900 p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-slate-700 pb-3">
              <div className="flex items-center gap-2">
                <Coffee className="h-5 w-5 text-amber-400" />
                <div>
                  <h2 className="text-sm font-bold text-white">Quán Vỉa Hè Sài Gòn</h2>
                  <p className="text-[11px] text-amber-300">
                    Ví của bạn: {moneyVnd.toLocaleString("vi-VN")} đ
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowShopModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-2">
              {SAIGON_STREET_FOOD_MENU.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-700/70 bg-slate-950/70 p-2.5"
                >
                  <div>
                    <div className="text-xs font-bold text-white">
                      {item.emoji} {item.name}
                    </div>
                    <div className="text-[10px] text-slate-400">{item.description}</div>
                  </div>
                  <button
                    onClick={() => buyShopItem(item)}
                    className="shrink-0 rounded-lg bg-amber-400 px-3 py-1.5 font-mono text-[11px] font-extrabold text-slate-950 transition hover:bg-amber-300"
                  >
                    {item.priceVnd.toLocaleString("vi-VN")} đ
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Phase 10: Player Inventory Drawer Modal */}
      {showInventoryModal && (
        <div className="pointer-events-auto absolute inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-sky-400/40 bg-slate-900 p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-slate-700 pb-3">
              <div className="flex items-center gap-2">
                <Backpack className="h-5 w-5 text-sky-400" />
                <div>
                  <h2 className="text-sm font-bold text-white">
                    Túi Đồ — {SAIGON_CHARACTERS[characterId].fullName}
                  </h2>
                  <p className="text-[11px] text-amber-300">
                    Số dư: {moneyVnd.toLocaleString("vi-VN")} đ · GPLX: {licensePoints}/12đ
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowInventoryModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-2">
              {SAIGON_STREET_FOOD_MENU.map((item) => {
                const qty = inventory[item.id] ?? 0;
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-700/70 bg-slate-950/70 p-2.5"
                  >
                    <div>
                      <div className="text-xs font-bold text-white">
                        {item.emoji} {item.name}{" "}
                        <span className="font-mono text-sky-300">×{qty}</span>
                      </div>
                      <div className="text-[10px] text-slate-400">{item.description}</div>
                    </div>
                    <button
                      disabled={qty <= 0}
                      onClick={() => useInventoryItem(item)}
                      className={`shrink-0 rounded-lg px-3 py-1.5 text-[11px] font-bold transition ${
                        qty > 0
                          ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                          : "cursor-not-allowed bg-slate-800 text-slate-500"
                      }`}
                    >
                      Dùng ngay
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Phase 10: Contextual Vietnamese NPC Dialogue Box */}
      {activeDialogue && (
        <div className="pointer-events-auto absolute bottom-36 left-1/2 z-40 w-[92%] max-w-lg -translate-x-1/2 rounded-2xl border border-sky-400/60 bg-slate-900/95 p-4 shadow-2xl backdrop-blur-md">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-sky-300">
              <MessageCircle className="h-4 w-4" />
              {activeDialogue.speaker}
            </div>
            <button
              onClick={() => setActiveDialogue(null)}
              className="rounded p-0.5 text-slate-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-1.5 text-xs leading-relaxed text-slate-100">
            {activeDialogue.lines.map((line, idx) => (
              <p key={idx}>“{line}”</p>
            ))}
          </div>
          <div className="mt-2.5 rounded-lg bg-slate-950/80 px-2.5 py-1.5 text-[10px] text-amber-300">
            {activeDialogue.tip}
          </div>
        </div>
      )}

      {/* Live Vietnam Traffic Law Educational Violation Alert (NĐ 168/2024/NĐ-CP) */}
      {activeViolation && (
        <div className="pointer-events-none absolute top-20 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-rose-400/70 bg-rose-950/92 px-4 py-2.5 shadow-2xl backdrop-blur-md">
          <ShieldAlert className="h-5 w-5 shrink-0 text-rose-400" />
          <div>
            <div className="text-xs font-bold text-rose-100">{activeViolation.title}</div>
            <div className="text-[10px] text-rose-300">{activeViolation.legalRef}</div>
          </div>
        </div>
      )}

      {/* NĐ 147/2024/NĐ-CP Periodic 30-Minute Health Reminder Toast */}
      {healthReminderBanner && (
        <div className="pointer-events-auto absolute top-20 right-4 z-40 flex items-center gap-3 rounded-xl border border-amber-400/70 bg-slate-900/95 px-4 py-2.5 shadow-2xl backdrop-blur-md">
          <Scale className="h-4 w-4 shrink-0 text-amber-400" />
          <div className="text-[11px] text-amber-100">
            <b>Khuyến cáo NĐ 147/2024/NĐ-CP:</b> Chơi quá 180 phút một ngày sẽ ảnh hưởng xấu đến
            sức khỏe (Phiên hiện tại: {sessionMinutes} phút).
          </div>
          <button
            onClick={() => setHealthReminderBanner(false)}
            className="rounded p-0.5 text-slate-400 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Phase 6: GTA 5 Saigon Character + Supercar Speedometer, Nitro & Vietnam Traffic Law HUD */}
      {controlMode !== "observer" && (
        <div className="pointer-events-auto absolute bottom-9 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3.5 rounded-2xl border border-sky-400/50 bg-slate-900/92 px-4 py-2.5 shadow-2xl backdrop-blur-md">
          <img
            src={SAIGON_CHARACTERS[characterId].portraitUrl}
            alt={SAIGON_CHARACTERS[characterId].name}
            className="h-14 w-14 rounded-xl border-2 object-cover shadow-lg"
            style={{ borderColor: SAIGON_CHARACTERS[characterId].accentHex }}
          />
          {controlMode === "vehicle" && (
            <div
              title="Giới hạn tốc độ tối đa khu vực đông dân cư TP.HCM: 60 km/h (Luật TTATGTĐB 2024)"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-4 border-red-600 bg-white font-mono text-base font-black text-slate-950 shadow-md"
            >
              60
            </div>
          )}
          <div className="min-w-[270px] text-left">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className="text-xs font-extrabold tracking-widest uppercase"
                  style={{ color: SAIGON_CHARACTERS[characterId].accentHex }}
                >
                  {SAIGON_CHARACTERS[characterId].name}
                </span>
                <span className="text-[10px] font-semibold text-slate-200">
                  {controlMode === "vehicle"
                    ? SAIGON_VEHICLE_SPECS[vehicleId].name
                    : "Đi Bộ Khám Phá"}
                </span>
              </div>
              {controlMode === "vehicle" && (
                <span className="rounded border border-slate-600 bg-slate-950 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-300">
                  {SAIGON_VEHICLE_SPECS[vehicleId].plate}
                </span>
              )}
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-1.5">
                <span
                  className={`font-mono text-3xl font-extrabold ${
                    playerHud.nitroActive ? "text-cyan-300" : "text-white"
                  }`}
                >
                  {playerHud.speedKmh.toFixed(0)}
                </span>
                <span className="text-xs font-semibold text-slate-400">km/h</span>
                {controlMode === "vehicle" && (
                  <span className="ml-1 rounded border border-slate-600 bg-slate-950 px-1.5 py-0.5 font-mono text-xs font-black text-sky-300">
                    {playerHud.gear === 0 ? "R" : `G${playerHud.gear}`}
                  </span>
                )}
                {controlMode === "vehicle" && playerHud.isDrifting && (
                  <span className="animate-pulse rounded bg-amber-400 px-1.5 py-0.5 font-mono text-[10px] font-black text-slate-950">
                    DRIFT!
                  </span>
                )}
              </div>
              {controlMode === "vehicle" && (
                <div className="flex flex-1 flex-col gap-1">
                  <div className="flex items-center justify-between text-[9px] font-bold tracking-wider uppercase">
                    <span
                      className={
                        licensePoints <= 4
                          ? "text-rose-400"
                          : licensePoints <= 8
                            ? "text-amber-300"
                            : "text-emerald-300"
                      }
                    >
                      GPLX: {licensePoints}/12đ
                      {totalFineVnd > 0 ? ` · ${(totalFineVnd / 1_000_000).toFixed(0)}tr đ` : ""}
                    </span>
                    <span className="font-mono text-cyan-300">NOS {playerHud.nitroPct}%</span>
                  </div>
                  {/* Live RAGE Engine RPM Tachometer Bar */}
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full transition-all duration-75 ${
                        playerHud.rpm > 0.85
                          ? "bg-gradient-to-r from-amber-400 to-rose-500"
                          : "bg-gradient-to-r from-emerald-400 via-sky-400 to-amber-300"
                      }`}
                      style={{ width: `${Math.round(playerHud.rpm * 100)}%` }}
                    />
                  </div>
                  {/* Nitro Gauge */}
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full transition-all ${
                        playerHud.nitroActive
                          ? "bg-gradient-to-r from-cyan-400 to-sky-200"
                          : "bg-gradient-to-r from-indigo-500 to-cyan-400"
                      }`}
                      style={{ width: `${playerHud.nitroPct}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300">
              <span>
                <b>Space</b> Phanh/Drift · <b>Shift</b> Nitro · <b>Kéo chuột</b> 360° · <b>H</b>{" "}
                Còi · <b>V</b> Đổi xe · <b>F</b> Lên/Xuống
              </span>
              {controlMode === "vehicle" && (
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={(e) => {
                      e.currentTarget.blur();
                      setSpeedLimiterVn((v) => !v);
                    }}
                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-bold transition ${
                      speedLimiterVn
                        ? "bg-emerald-500 text-slate-950"
                        : "border border-slate-600 bg-slate-800 text-slate-300 hover:border-emerald-400"
                    }`}
                  >
                    <ShieldCheck className="h-2.5 w-2.5" />
                    {speedLimiterVn ? "Khóa 60km/h: BẬT" : "Khóa 60km/h"}
                  </button>
                  {licensePoints < 12 && (
                    <button
                      onClick={(e) => {
                        e.currentTarget.blur();
                        restoreLicensePoints();
                      }}
                      className="inline-flex items-center gap-1 rounded bg-amber-400 px-1.5 py-0.5 text-[9px] font-bold text-slate-950 hover:bg-amber-300"
                    >
                      <RotateCcw className="h-2.5 w-2.5" /> Phục hồi 12đ
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mandatory NĐ 147/2024/NĐ-CP Health Notice & OpenStreetMap ODbL Footer Ribbon */}
      <div className="pointer-events-none absolute bottom-1 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full border border-slate-700/60 bg-slate-950/85 px-3 py-0.5 text-[10px] text-slate-300 backdrop-blur-sm">
        <span className="font-bold text-amber-300">12+</span> · Chơi quá 180 phút một ngày sẽ ảnh
        hưởng xấu đến sức khỏe <span className="text-slate-500">(NĐ 147/2024/NĐ-CP)</span> · Phiên:{" "}
        <span className="font-mono text-sky-300">{sessionMinutes}/180p</span> ·{" "}
        <span className="text-slate-400">© OpenStreetMap (ODbL)</span>
      </div>

      {/* Vietnam Legal Compliance Policy Modal */}
      {showLegalModal && (
        <div className="pointer-events-auto absolute inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-amber-400/40 bg-slate-900 p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-slate-700 pb-3">
              <div className="flex items-center gap-2.5">
                <Scale className="h-5 w-5 text-amber-400" />
                <div>
                  <h2 className="text-sm font-bold text-white">
                    Tuân thủ Pháp luật Việt Nam — NaviCity TP.HCM
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    Tiêu chuẩn nội dung &amp; vận hành an toàn theo quy định hiện hành (2025–2026)
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowLegalModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs leading-relaxed text-slate-200">
              <div className="rounded-xl border border-slate-700/70 bg-slate-950/60 p-3">
                <div className="mb-1 font-bold text-amber-300">
                  1. Nghị định 147/2024/NĐ-CP (Quản lý Trò chơi điện tử trên mạng)
                </div>
                <ul className="list-disc space-y-1 pl-4 text-slate-300">
                  <li>
                    Phân loại độ tuổi <b>12+</b> hiển thị liên tục; nội dung mô phỏng đô thị lành
                    mạnh — <b>tuyệt đối không</b> vũ khí, bạo lực, máu me, cờ bạc đổi thưởng hay
                    xuyên tạc lịch sử/văn hóa.
                  </li>
                  <li>
                    Hiển thị khuyến cáo sức khỏe <i>“Chơi quá 180 phút một ngày sẽ ảnh hưởng xấu
                    đến sức khỏe”</i> kèm nhắc định kỳ 30 phút/lần.
                  </li>
                  <li>
                    Khi mở rộng phát hành trực tuyến công khai: bắt buộc hoàn tất thủ tục cấp phép /
                    thông báo G1–G4, xác thực SĐT Việt Nam và giới hạn 60p/game · 180p/ngày cho
                    người dưới 18 tuổi.
                  </li>
                </ul>
              </div>

              <div className="rounded-xl border border-slate-700/70 bg-slate-950/60 p-3">
                <div className="mb-1 font-bold text-emerald-300">
                  2. Luật TTATGTĐB 2024 &amp; Nghị định 168/2024/NĐ-CP (Trong Gameplay)
                </div>
                <ul className="list-disc space-y-1 pl-4 text-slate-300">
                  <li>
                    <b>Bắt buộc đội Mũ bảo hiểm:</b> Nhân vật tự động đội mũ bảo hiểm đạt chuẩn khi
                    điều khiển xe máy.
                  </li>
                  <li>
                    <b>Hệ thống 12 điểm GPLX:</b> Vượt đèn đỏ tại các giao lộ đèn tín hiệu OSM bị
                    trừ <b>4 điểm</b> (phạt mô phỏng 5tr xe máy / 19tr ô tô theo NĐ 168/2024).
                  </li>
                  <li>
                    Hỗ trợ nút <b>Khóa 60 km/h</b> để lái xe đúng luật giao thông nội đô TP.HCM.
                  </li>
                </ul>
              </div>

              <div className="rounded-xl border border-slate-700/70 bg-slate-950/60 p-3">
                <div className="mb-1 font-bold text-sky-300">
                  3. Sở hữu trí tuệ, Biển số mô phỏng &amp; Luật Đo đạc Bản đồ 2018
                </div>
                <ul className="list-disc space-y-1 pl-4 text-slate-300">
                  <li>
                    Không sử dụng nhãn hiệu thương mại thật chưa cấp phép, không dùng Quốc huy/phù
                    hiệu công vụ thật; toàn bộ biển số mang tiền tố mô phỏng <b>NV-</b>.
                  </li>
                  <li>
                    Tôn trọng toàn vẹn chủ quyền lãnh thổ Việt Nam (Hoàng Sa, Trường Sa); không mô
                    hình hóa công trình quân sự/an ninh mật; ghi công đầy đủ{" "}
                    <b>© OpenStreetMap contributors (ODbL)</b>.
                  </li>
                  <li>
                    Chế độ Local không thu thập dữ liệu cá nhân (tuân thủ Luật An ninh mạng 2018 &amp;
                    NĐ 13/2023/NĐ-CP).
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* GTA 5 Style Trio Character Wheel (Bottom-Right) */}
      <div className="pointer-events-auto absolute right-3 bottom-3 z-30 flex flex-col items-end gap-2">
        {selectedPt && (
          <div className="rounded-lg border border-cyan-500/40 bg-slate-900/85 px-3 py-1 font-mono text-[11px] text-cyan-200 shadow-lg backdrop-blur-md">
            WorldPos: X={selectedPt.x.toFixed(1)}m E, Z={selectedPt.z.toFixed(1)}m S | Chunk (
            {selectedPt.cx}, {selectedPt.cz})
          </div>
        )}
        <div className="flex items-center gap-2 rounded-2xl border border-slate-700/70 bg-slate-900/88 p-2 shadow-2xl backdrop-blur-md">
          <input
            ref={glbInputRef}
            type="file"
            accept=".glb,.gltf"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (customGlbUrl) URL.revokeObjectURL(customGlbUrl);
              setCustomGlbUrl(URL.createObjectURL(file));
              if (controlMode === "observer") setControlMode("walk");
              e.target.value = "";
            }}
          />
          <button
            onClick={(e) => {
              e.currentTarget.blur();
              if (customGlbUrl) {
                URL.revokeObjectURL(customGlbUrl);
                setCustomGlbUrl(null);
              } else {
                glbInputRef.current?.click();
              }
            }}
            title={
              customGlbUrl
                ? "Quay về mô hình giải phẫu 3D mặc định"
                : "Nạp nhân vật người thật 3D (.glb) từ Blender / Mixamo / Ready Player Me"
            }
            className={`flex flex-col items-center justify-center rounded-xl border px-2.5 py-2 text-[9px] font-bold transition ${
              customGlbUrl
                ? "border-emerald-400 bg-emerald-500/20 text-emerald-300"
                : "border-slate-700/80 bg-slate-950/70 text-slate-300 hover:border-sky-400 hover:text-white"
            }`}
          >
            <Upload className="mb-0.5 h-3.5 w-3.5" />
            {customGlbUrl ? "Bỏ .GLB" : "Nạp .GLB"}
          </button>
          {(["minh", "khang", "long"] as const).map((cid) => {
            const ch = SAIGON_CHARACTERS[cid];
            const active = characterId === cid;
            return (
              <button
                key={cid}
                onClick={(e) => {
                  e.currentTarget.blur();
                  setCharacterId(cid);
                  if (controlMode === "observer") setControlMode("vehicle");
                }}
                title={`${ch.name} — ${ch.title} (${ch.district})`}
                className={`group flex items-center gap-2 rounded-xl border p-1.5 pr-2.5 text-left transition ${
                  active
                    ? "border-amber-400 bg-slate-800/95 shadow-lg"
                    : "border-slate-700/70 bg-slate-950/60 opacity-80 hover:opacity-100"
                }`}
              >
                <img
                  src={ch.portraitUrl}
                  alt={ch.name}
                  className="h-11 w-11 rounded-lg object-cover"
                  style={{
                    boxShadow: active ? `0 0 0 2px ${ch.accentHex}` : undefined,
                  }}
                />
                <div className="leading-tight">
                  <div className="text-[11px] font-extrabold tracking-wide text-white">
                    {ch.name}
                  </div>
                  <div className="text-[9px] text-slate-400">{ch.title}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
