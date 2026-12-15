//! `navicity-server` — Rust Headless Urban Simulation Bridge (Phase 3–9 + V1a/V1b).
//!
//! Pre-loads compiled real OpenStreetMap Ho Chi Minh City datasets (`v1a` and `v1b`) into RAM
//! on the 128 GB Workstation, runs live `SaigonTrafficSim` (graph-routed vehicles, live signals,
//! road closures, congestion heatmap) + `SaigonUrbanSim` (tropical weather/wetness, 9.5M macro
//! population, 24h sidewalk economy, 600–800 walking NPCs), and streams 20 Hz snapshots to
//! `apps/navicity-web` (Next.js + Three.js).

use std::{
    collections::HashMap,
    fs,
    net::SocketAddr,
    path::Path,
    sync::{Arc, RwLock},
    time::Duration,
};

use axum::{
    Json, Router,
    extract::{
        Query, State,
        ws::{Message, WebSocket, WebSocketUpgrade},
    },
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
};
use navicity_core::{
    GeoCoord, RoadClass, SaigonBuildingArchetype, SimClock, ThreadPoolPlan, WorldPos,
    coords::{CHUNK_SIZE_M, SAIGON_DATUM_LAT_DEG, SAIGON_DATUM_LON_DEG},
};
use navicity_geo_pipeline::{
    CompilationReport, CompiledBuildingFootprint, CompiledCityExport, CompiledParkPolygon,
    CompiledRoadPolyline, CompiledTrafficSignal, CompiledTreePoint, CompiledWaterPolygon,
    geo_to_world, wgs84_to_utm48n,
};
use navicity_schema::decode_graph;
use navicity_traffic::{
    CongestionSegment, RoadClosureZone, SaigonTrafficSim, SignalSnapshot, TrafficMetrics,
    VehicleSnapshot,
};
use navicity_urban::{
    PedestrianSnapshot, SaigonUrbanSim, SidewalkStall, UrbanLifeMetrics, WeatherMode, WeatherState,
};
use navicity_world::SaigonGraph;
use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;
use tower_http::cors::{Any, CorsLayer};

#[derive(Clone, Debug, Serialize)]
struct WebChunkPayload {
    cx: i32,
    cz: i32,
    buildings: Vec<CompiledBuildingFootprint>,
    alleys: Vec<CompiledRoadPolyline>,
    trees: Vec<CompiledTreePoint>,
}

struct LoadedArea {
    scene: Arc<SaigonWebScene>,
    graph: Arc<SaigonGraph>,
    chunks: Arc<HashMap<(i32, i32), WebChunkPayload>>,
    traffic: RwLock<SaigonTrafficSim>,
    urban: RwLock<SaigonUrbanSim>,
}

#[derive(Clone)]
struct AppState {
    plan: ThreadPoolPlan,
    clock: Arc<RwLock<SimClock>>,
    primary_area: String,
    active_area: Arc<RwLock<String>>,
    areas: Arc<HashMap<String, LoadedArea>>,
    telemetry_tx: broadcast::Sender<TelemetryFrame>,
}

#[derive(Clone, Debug, Serialize)]
struct LandmarkDto {
    id: String,
    name: String,
    district: String,
    area_scope: &'static str,
    lat: f64,
    lon: f64,
    x: f64,
    y: f64,
    z: f64,
    width_m: f32,
    depth_m: f32,
    height_m: f32,
    archetype: SaigonBuildingArchetype,
    color_hex: String,
}

#[derive(Clone, Debug, Serialize)]
struct SaigonWebScene {
    area: String,
    source: String,
    is_real_osm: bool,
    streaming_enabled: bool,
    available_areas: Vec<String>,
    available_chunks: Vec<[i32; 2]>,
    datum_lat: f64,
    datum_lon: f64,
    chunk_size_m: f64,
    report: CompilationReport,
    landmarks: Vec<LandmarkDto>,
    roads: Vec<CompiledRoadPolyline>,
    buildings: Vec<CompiledBuildingFootprint>,
    waterways: Vec<CompiledWaterPolygon>,
    parks: Vec<CompiledParkPolygon>,
    trees: Vec<CompiledTreePoint>,
    traffic_signals: Vec<CompiledTrafficSignal>,
}

#[derive(Clone, Debug, Serialize)]
struct TelemetryFrame {
    active_area: String,
    tick: u64,
    hhmmss: String,
    seconds_of_day: f64,
    day_index: u32,
    time_scale: f32,
    active_agents: usize,
    weather: WeatherState,
    metrics: TrafficMetrics,
    urban: UrbanLifeMetrics,
    vehicles: Vec<VehicleSnapshot>,
    signals: Vec<SignalSnapshot>,
    pedestrians: Vec<PedestrianSnapshot>,
    open_stalls: Vec<SidewalkStall>,
    congestion_heatmap: Vec<CongestionSegment>,
    road_closures: Vec<RoadClosureZone>,
}

#[derive(Deserialize)]
struct SceneQuery {
    #[serde(default = "default_area")]
    area: String,
}

fn default_area() -> String {
    "v2".to_string()
}

#[derive(Deserialize)]
struct ChunkBatchQuery {
    keys: String,
}

#[derive(Deserialize)]
struct RouteQuery {
    x0: f64,
    z0: f64,
    x1: f64,
    z1: f64,
    #[serde(default)]
    vehicle: String,
}

#[derive(Deserialize)]
struct ProjectQuery {
    lat: f64,
    lon: f64,
    #[serde(default = "default_elev")]
    elev: f64,
}

fn default_elev() -> f64 {
    3.5
}

#[derive(Serialize)]
struct ProjectResponse {
    lat: f64,
    lon: f64,
    utm_easting: f64,
    utm_northing: f64,
    world: WorldPos,
    chunk_cx: i32,
    chunk_cz: i32,
}

#[derive(Deserialize)]
struct TimeScaleRequest {
    time_scale: f32,
}

#[derive(Deserialize)]
struct SetTimeOfDayRequest {
    hours: f64,
}

#[derive(Deserialize)]
struct SetAreaRequest {
    area: String,
}

#[derive(Deserialize)]
struct SetRushHourRequest {
    enabled: bool,
}

#[derive(Deserialize)]
struct SetWeatherRequest {
    mode: WeatherMode,
}

#[derive(Deserialize)]
struct SetSignalCycleRequest {
    cycle_sec: f32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct PlayerSaveState {
    character_id: String,
    vehicle_id: String,
    x: f64,
    z: f64,
    yaw: f64,
    money_vnd: i64,
    license_points: u8,
    total_fine_vnd: i64,
    completed_missions: Vec<String>,
    inventory: HashMap<String, u32>,
    saved_at_iso: String,
}

const SAVE_FILE_PATH: &str = "data/saves/saigon_profile.json";

#[derive(Deserialize)]
struct RoadClosureRequest {
    #[serde(default)]
    clear_all: bool,
    #[serde(default)]
    x: f64,
    #[serde(default)]
    z: f64,
    #[serde(default = "default_closure_radius")]
    radius_m: f64,
}

fn default_closure_radius() -> f64 {
    70.0
}

#[derive(Serialize)]
struct InfoResponse {
    engine: &'static str,
    version: &'static str,
    datum_name: &'static str,
    datum_lat: f64,
    datum_lon: f64,
    available_areas: Vec<String>,
    hardware: ThreadPoolPlan,
}

fn build_hero_landmarks() -> Vec<LandmarkDto> {
    let raw_landmarks = [
        (
            "ben-thanh",
            "Chợ Bến Thành (Datum 0,0)",
            "Quận 1",
            "v1a",
            10.77250,
            106.69800,
            78.0,
            64.0,
            16.0,
            SaigonBuildingArchetype::MarketAndCivic,
            "#e8c987",
        ),
        (
            "bitexco",
            "Bitexco Financial Tower",
            "Quận 1",
            "v1a",
            10.77170,
            106.70440,
            46.0,
            46.0,
            262.0,
            SaigonBuildingArchetype::ModernTower,
            "#67b7dc",
        ),
        (
            "opera-house",
            "Nhà hát Thành phố",
            "Quận 1",
            "v1a",
            10.77690,
            106.70320,
            48.0,
            34.0,
            24.0,
            SaigonBuildingArchetype::ColonialVilla,
            "#efe1c6",
        ),
        (
            "notre-dame",
            "Nhà thờ Đức Bà Sài Gòn",
            "Quận 1",
            "v1a",
            10.77980,
            106.69900,
            35.0,
            91.0,
            58.0,
            SaigonBuildingArchetype::HeroLandmark,
            "#c96c50",
        ),
        (
            "independence-palace",
            "Dinh Độc Lập",
            "Quận 1",
            "v1a",
            10.77700,
            106.69530,
            82.0,
            44.0,
            26.0,
            SaigonBuildingArchetype::MarketAndCivic,
            "#ece6d8",
        ),
        (
            "ba-son-bridge",
            "Trụ Tháp Cầu Ba Son",
            "Q.1 — Thủ Thiêm",
            "v1a",
            10.78120,
            106.70980,
            26.0,
            26.0,
            113.0,
            SaigonBuildingArchetype::HeroLandmark,
            "#e2e8f0",
        ),
        (
            "turtle-lake",
            "Hồ Con Rùa",
            "Quận 3",
            "v1b",
            10.78270,
            106.69580,
            44.0,
            44.0,
            14.0,
            SaigonBuildingArchetype::MarketAndCivic,
            "#38bdf8",
        ),
        (
            "saigon-zoo",
            "Thảo Cầm Viên Sài Gòn",
            "Quận 1",
            "v1b",
            10.78750,
            106.70520,
            90.0,
            90.0,
            14.0,
            SaigonBuildingArchetype::MarketAndCivic,
            "#22c55e",
        ),
        (
            "nhieu-loc",
            "Kênh Nhiêu Lộc – Thị Nghè",
            "Q.1 — Q.3 — Bình Thạnh",
            "v1b",
            10.79080,
            106.69150,
            48.0,
            48.0,
            10.0,
            SaigonBuildingArchetype::MarketAndCivic,
            "#0ea5e9",
        ),
        (
            "hang-xanh",
            "Ngã tư Hàng Xanh",
            "Bình Thạnh",
            "v1b",
            10.80120,
            106.71150,
            60.0,
            60.0,
            16.0,
            SaigonBuildingArchetype::HeroLandmark,
            "#f59e0b",
        ),
        (
            "saigon-bridge",
            "Cầu Sài Gòn",
            "Bình Thạnh — Thủ Đức",
            "v1b",
            10.79880,
            106.72620,
            34.0,
            140.0,
            22.0,
            SaigonBuildingArchetype::HeroLandmark,
            "#cbd5e1",
        ),
        (
            "landmark-81",
            "Landmark 81 (Tân Cảng)",
            "Bình Thạnh",
            "v1a",
            10.79490,
            106.72190,
            56.0,
            56.0,
            461.2,
            SaigonBuildingArchetype::ModernTower,
            "#8cd3f5",
        ),
        (
            "thanh-da",
            "Bán đảo Thanh Đa",
            "Bình Thạnh",
            "v1b",
            10.81480,
            106.72150,
            80.0,
            80.0,
            18.0,
            SaigonBuildingArchetype::OldApartmentBlock,
            "#cbd5e1",
        ),
        (
            "nha-rong",
            "Bến Nhà Rồng",
            "Quận 4",
            "v2",
            10.76830,
            106.70680,
            52.0,
            32.0,
            18.0,
            SaigonBuildingArchetype::ColonialVilla,
            "#e8c987",
        ),
        (
            "thu-thiem-park",
            "Công viên Bờ sông Thủ Thiêm",
            "TP. Thủ Đức (Thủ Thiêm)",
            "v2",
            10.77450,
            106.71650,
            90.0,
            60.0,
            14.0,
            SaigonBuildingArchetype::MarketAndCivic,
            "#34d399",
        ),
        (
            "cho-lon",
            "Chợ Bình Tây (Chợ Lớn)",
            "Quận 5 — Quận 6",
            "v2",
            10.74960,
            106.65120,
            92.0,
            78.0,
            20.0,
            SaigonBuildingArchetype::MarketAndCivic,
            "#f5c26b",
        ),
        (
            "nga-6-cong-hoa",
            "Ngã 6 Cộng Hòa",
            "Quận 1 — Q.3 — Q.5 — Q.10",
            "v2",
            10.76400,
            106.68240,
            54.0,
            54.0,
            14.0,
            SaigonBuildingArchetype::HeroLandmark,
            "#f59e0b",
        ),
        (
            "hoang-van-thu",
            "Công viên Hoàng Văn Thụ",
            "Phú Nhuận — Tân Bình",
            "v2",
            10.80040,
            106.66650,
            95.0,
            75.0,
            14.0,
            SaigonBuildingArchetype::MarketAndCivic,
            "#22c55e",
        ),
    ];

    raw_landmarks
        .into_iter()
        .map(
            |(id, name, district, area_scope, lat, lon, w, d, h, archetype, color)| {
                let p = geo_to_world(GeoCoord::new(lat, lon), 0.0).unwrap_or_default();
                LandmarkDto {
                    id: id.to_string(),
                    name: name.to_string(),
                    district: district.to_string(),
                    area_scope,
                    lat,
                    lon,
                    x: p.x,
                    y: p.y,
                    z: p.z,
                    width_m: w,
                    depth_m: d,
                    height_m: h,
                    archetype,
                    color_hex: color.to_string(),
                }
            },
        )
        .collect()
}

fn load_compiled_area(
    area_key: &str,
    dir: &Path,
    target_vehicles: usize,
    target_npcs: usize,
    macro_population: u32,
    all_landmarks: &[LandmarkDto],
    available_areas: &[String],
) -> Option<LoadedArea> {
    let export_path = dir.join("city_export.json");
    let graph_path = dir.join("saigon.ncgraph");

    let export_bytes = fs::read(&export_path).ok()?;
    let export: CompiledCityExport = serde_json::from_slice(&export_bytes).ok()?;
    let graph_bytes = fs::read(&graph_path).ok()?;
    let compiled_graph = decode_graph(&graph_bytes).ok()?;

    println!(
        "Loaded area [{area_key}]: {} buildings, {} roads/alleys, {} parks, {} trees, {} signals -> {} vehicles + {} NPCs",
        export.buildings.len(),
        export.roads.len(),
        export.parks.len(),
        export.trees.len(),
        export.traffic_signals.len(),
        target_vehicles,
        target_npcs
    );

    let landmarks: Vec<LandmarkDto> = all_landmarks
        .iter()
        .filter(|lm| {
            area_key == "v2"
                || (area_key == "v1b" && lm.area_scope != "v2")
                || lm.area_scope == "v1a"
        })
        .cloned()
        .collect();

    // Partition buildings (< 32m), local alleys (C2/C3/C4), and trees into 256m x 256m chunks
    // while keeping major C0/C1 boulevards & HLOD skyline towers (>= 32m) permanently in base scene!
    let mut chunk_map: HashMap<(i32, i32), WebChunkPayload> = HashMap::new();
    let mut hlod_buildings = Vec::new();
    let mut base_roads = Vec::new();

    for b in export.buildings {
        if b.height_m >= 32.0 {
            hlod_buildings.push(b);
        } else {
            let cx = (b.centroid_xz[0] / CHUNK_SIZE_M).floor() as i32;
            let cz = (b.centroid_xz[1] / CHUNK_SIZE_M).floor() as i32;
            let entry = chunk_map.entry((cx, cz)).or_insert_with(|| WebChunkPayload {
                cx,
                cz,
                buildings: Vec::new(),
                alleys: Vec::new(),
                trees: Vec::new(),
            });
            entry.buildings.push(b);
        }
    }

    for r in export.roads {
        if matches!(r.road_class, RoadClass::C0Arterial | RoadClass::C1UrbanStreet) {
            base_roads.push(r);
        } else if let Some(mid) = r.points_xz.get(r.points_xz.len() / 2) {
            let cx = (mid[0] / CHUNK_SIZE_M).floor() as i32;
            let cz = (mid[1] / CHUNK_SIZE_M).floor() as i32;
            let entry = chunk_map.entry((cx, cz)).or_insert_with(|| WebChunkPayload {
                cx,
                cz,
                buildings: Vec::new(),
                alleys: Vec::new(),
                trees: Vec::new(),
            });
            entry.alleys.push(r);
        }
    }

    for t in export.trees {
        let cx = (f64::from(t.x) / CHUNK_SIZE_M).floor() as i32;
        let cz = (f64::from(t.z) / CHUNK_SIZE_M).floor() as i32;
        let entry = chunk_map.entry((cx, cz)).or_insert_with(|| WebChunkPayload {
            cx,
            cz,
            buildings: Vec::new(),
            alleys: Vec::new(),
            trees: Vec::new(),
        });
        entry.trees.push(t);
    }

    let mut available_chunks: Vec<[i32; 2]> = chunk_map.keys().map(|&(cx, cz)| [cx, cz]).collect();
    available_chunks.sort_unstable();

    println!(
        "Spatial Chunk Arena [{area_key}]: {} HLOD skyline towers, {} C0/C1 arteries, {} streamable 256m chunks",
        hlod_buildings.len(),
        base_roads.len(),
        available_chunks.len()
    );

    let scene = Arc::new(SaigonWebScene {
        area: area_key.to_string(),
        source: export.source,
        is_real_osm: true,
        streaming_enabled: true,
        available_areas: available_areas.to_vec(),
        available_chunks,
        datum_lat: export.datum_lat,
        datum_lon: export.datum_lon,
        chunk_size_m: export.chunk_size_m,
        report: export.report,
        landmarks,
        roads: base_roads,
        buildings: hlod_buildings,
        waterways: export.waterways,
        parks: export.parks,
        trees: Vec::new(),
        traffic_signals: export.traffic_signals,
    });

    let graph = Arc::new(SaigonGraph::from_compiled(compiled_graph.clone()));
    let traffic = SaigonTrafficSim::new(compiled_graph.clone(), target_vehicles, 0x5A16_2026);
    let urban = SaigonUrbanSim::new(compiled_graph, target_npcs, macro_population, 0x5A16_9999);
    Some(LoadedArea {
        scene,
        graph,
        chunks: Arc::new(chunk_map),
        traffic: RwLock::new(traffic),
        urban: RwLock::new(urban),
    })
}

async fn api_health(State(state): State<AppState>) -> impl IntoResponse {
    (
        StatusCode::OK,
        Json(serde_json::json!({
            "status": "ok",
            "area": state.primary_area,
            "profile": state.plan.profile,
        })),
    )
}

async fn api_info(State(state): State<AppState>) -> Json<InfoResponse> {
    let mut keys: Vec<String> = state.areas.keys().cloned().collect();
    keys.sort();
    Json(InfoResponse {
        engine: "NaviCity Rust Headless Platform (Phase 3–9)",
        version: env!("CARGO_PKG_VERSION"),
        datum_name: "Chợ Bến Thành (UTM Zone 48N)",
        datum_lat: SAIGON_DATUM_LAT_DEG,
        datum_lon: SAIGON_DATUM_LON_DEG,
        available_areas: keys,
        hardware: state.plan,
    })
}

async fn api_scene_v1a(State(state): State<AppState>) -> (StatusCode, Json<serde_json::Value>) {
    serve_area(&state, &state.primary_area)
}

async fn api_scene_query(
    State(state): State<AppState>,
    Query(q): Query<SceneQuery>,
) -> (StatusCode, Json<serde_json::Value>) {
    serve_area(&state, &q.area)
}

fn serve_area(state: &AppState, area: &str) -> (StatusCode, Json<serde_json::Value>) {
    if let Some(loaded) = state
        .areas
        .get(area)
        .or_else(|| state.areas.get(&state.primary_area))
    {
        (
            StatusCode::OK,
            Json(serde_json::to_value(&*loaded.scene).unwrap_or_default()),
        )
    } else {
        (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": format!("Area '{area}' not compiled yet") })),
        )
    }
}

async fn api_chunks_batch(
    State(state): State<AppState>,
    Query(q): Query<ChunkBatchQuery>,
) -> impl IntoResponse {
    let Some(loaded) = state.areas.get(&state.primary_area) else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "chunks": [] })),
        );
    };
    let mut out = Vec::new();
    for token in q.keys.split(',').take(48) {
        if let Some((cx_s, cz_s)) = token.trim().split_once('_')
            && let (Ok(cx), Ok(cz)) = (cx_s.parse::<i32>(), cz_s.parse::<i32>())
            && let Some(chunk) = loaded.chunks.get(&(cx, cz))
        {
            out.push(chunk);
        }
    }
    (
        StatusCode::OK,
        Json(serde_json::json!({ "chunks": out })),
    )
}

async fn api_route(
    State(state): State<AppState>,
    Query(q): Query<RouteQuery>,
) -> impl IntoResponse {
    let Some(loaded) = state.areas.get(&state.primary_area) else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "no compiled graph loaded" })),
        );
    };
    let allow_bike_alleys = q.vehicle == "motorbike";
    let route = loaded
        .graph
        .shortest_path_a_star(q.x0, q.z0, q.x1, q.z1, allow_bike_alleys);
    (
        StatusCode::OK,
        Json(serde_json::to_value(route).unwrap_or_default()),
    )
}

async fn api_project(Query(q): Query<ProjectQuery>) -> impl IntoResponse {
    let geo = GeoCoord::new(q.lat, q.lon);
    match (wgs84_to_utm48n(geo), geo_to_world(geo, q.elev)) {
        (Ok((utm_easting, utm_northing)), Ok(world)) => {
            let chunk = world.chunk_coord();
            (
                StatusCode::OK,
                Json(
                    serde_json::to_value(ProjectResponse {
                        lat: q.lat,
                        lon: q.lon,
                        utm_easting,
                        utm_northing,
                        world,
                        chunk_cx: chunk.cx,
                        chunk_cz: chunk.cz,
                    })
                    .unwrap_or_default(),
                ),
            )
        }
        (Err(err), _) | (_, Err(err)) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": err.to_string() })),
        ),
    }
}

async fn api_set_timescale(
    State(state): State<AppState>,
    Json(req): Json<TimeScaleRequest>,
) -> impl IntoResponse {
    if let Ok(mut clock) = state.clock.write() {
        clock.time_scale = req.time_scale.clamp(0.0, 3600.0);
        return (
            StatusCode::OK,
            Json(serde_json::json!({ "time_scale": clock.time_scale })),
        );
    }
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(serde_json::json!({ "error": "clock lock poisoned" })),
    )
}

async fn api_set_time_of_day(
    State(state): State<AppState>,
    Json(req): Json<SetTimeOfDayRequest>,
) -> impl IntoResponse {
    if let Ok(mut clock) = state.clock.write() {
        let clamped = req.hours.rem_euclid(24.0);
        clock.day_units = (clamped * 3600.0 * 60_000.0).round() as u64;
        return (
            StatusCode::OK,
            Json(serde_json::json!({ "hhmmss": clock.format_hhmmss() })),
        );
    }
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(serde_json::json!({ "error": "clock lock poisoned" })),
    )
}

async fn api_set_area(
    State(state): State<AppState>,
    Json(req): Json<SetAreaRequest>,
) -> impl IntoResponse {
    if !state.areas.contains_key(&req.area) {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": format!("Area '{}' not loaded", req.area) })),
        );
    }
    if let Ok(mut active) = state.active_area.write() {
        *active = req.area.clone();
        return (StatusCode::OK, Json(serde_json::json!({ "area": req.area })));
    }
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(serde_json::json!({ "error": "area lock poisoned" })),
    )
}

async fn api_set_rush_hour(
    State(state): State<AppState>,
    Json(req): Json<SetRushHourRequest>,
) -> impl IntoResponse {
    for loaded in state.areas.values() {
        if let Ok(mut sim) = loaded.traffic.write() {
            sim.rush_hour_mode = req.enabled;
        }
    }
    (
        StatusCode::OK,
        Json(serde_json::json!({ "rush_hour": req.enabled })),
    )
}

async fn api_set_weather(
    State(state): State<AppState>,
    Json(req): Json<SetWeatherRequest>,
) -> impl IntoResponse {
    for loaded in state.areas.values() {
        if let Ok(mut u) = loaded.urban.write() {
            u.weather.mode = req.mode;
        }
    }
    (
        StatusCode::OK,
        Json(serde_json::json!({ "mode": req.mode })),
    )
}

async fn api_set_signal_cycle(
    State(state): State<AppState>,
    Json(req): Json<SetSignalCycleRequest>,
) -> impl IntoResponse {
    let clamped = req.cycle_sec.clamp(20.0, 140.0);
    for loaded in state.areas.values() {
        if let Ok(mut sim) = loaded.traffic.write() {
            sim.signal_cycle_sec = clamped;
        }
    }
    (
        StatusCode::OK,
        Json(serde_json::json!({ "cycle_sec": clamped })),
    )
}

async fn api_road_closure(
    State(state): State<AppState>,
    Json(req): Json<RoadClosureRequest>,
) -> impl IntoResponse {
    let area_key = state
        .active_area
        .read()
        .map(|g| g.clone())
        .unwrap_or_else(|_| state.primary_area.clone());
    if let Some(loaded) = state.areas.get(&area_key)
        && let Ok(mut sim) = loaded.traffic.write()
    {
        if req.clear_all {
            sim.clear_closures();
        } else {
            sim.add_closure_zone(req.x, req.z, req.radius_m.clamp(20.0, 250.0));
        }
        return (
            StatusCode::OK,
            Json(serde_json::json!({ "active_closures": sim.closures().len() })),
        );
    }
    (
        StatusCode::BAD_REQUEST,
        Json(serde_json::json!({ "error": "active area unavailable" })),
    )
}

async fn api_get_save() -> impl IntoResponse {
    match fs::read_to_string(SAVE_FILE_PATH) {
        Ok(raw) => match serde_json::from_str::<PlayerSaveState>(&raw) {
            Ok(save) => (
                StatusCode::OK,
                Json(serde_json::json!({ "exists": true, "save": save })),
            ),
            Err(_) => (
                StatusCode::OK,
                Json(serde_json::json!({ "exists": false })),
            ),
        },
        Err(_) => (
            StatusCode::OK,
            Json(serde_json::json!({ "exists": false })),
        ),
    }
}

async fn api_post_save(Json(save): Json<PlayerSaveState>) -> impl IntoResponse {
    if let Some(parent) = Path::new(SAVE_FILE_PATH).parent()
        && let Err(err) = fs::create_dir_all(parent)
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": err.to_string() })),
        );
    }
    match serde_json::to_string_pretty(&save) {
        Ok(body) => match fs::write(SAVE_FILE_PATH, body) {
            Ok(()) => (
                StatusCode::OK,
                Json(serde_json::json!({ "saved": true, "path": SAVE_FILE_PATH })),
            ),
            Err(err) => (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": err.to_string() })),
            ),
        },
        Err(err) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": err.to_string() })),
        ),
    }
}

async fn ws_telemetry(ws: WebSocketUpgrade, State(state): State<AppState>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_ws(socket, state))
}

async fn handle_ws(mut socket: WebSocket, state: AppState) {
    let mut rx = state.telemetry_tx.subscribe();
    while let Ok(frame) = rx.recv().await {
        if let Ok(payload) = serde_json::to_string(&frame)
            && socket.send(Message::Text(payload.into())).await.is_err()
        {
            break;
        }
    }
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt::init();

    let plan = ThreadPoolPlan::detect();
    let all_landmarks = build_hero_landmarks();

    // Pick and load ONLY the largest available compiled TP.HCM city dataset into RAM (V2 > V1b > V1a)
    let (primary_area, primary_dir, target_vehicles, target_npcs) =
        if Path::new("data/compiled/v2/city_export.json").exists() {
            ("v2".to_string(), Path::new("data/compiled/v2"), 2_400, 900)
        } else if Path::new("data/compiled/v1b/city_export.json").exists() {
            ("v1b".to_string(), Path::new("data/compiled/v1b"), 2_000, 800)
        } else {
            ("v1a".to_string(), Path::new("data/compiled/v1a"), 1_500, 550)
        };

    let available_areas = vec![primary_area.clone()];
    let mut areas_map = HashMap::new();
    if let Some(loaded) = load_compiled_area(
        &primary_area,
        primary_dir,
        target_vehicles,
        target_npcs,
        plan.target_macro_citizens,
        &all_landmarks,
        &available_areas,
    ) {
        areas_map.insert(primary_area.clone(), loaded);
    }

    let areas = Arc::new(areas_map);
    let active_area = Arc::new(RwLock::new(primary_area.clone()));
    let clock = Arc::new(RwLock::new(SimClock::default()));
    let (telemetry_tx, _) = broadcast::channel::<TelemetryFrame>(32);

    // Background 60 Hz deterministic Traffic + Weather + NPC + Urban Economy loop -> 20 Hz WS
    let sim_clock = Arc::clone(&clock);
    let sim_areas = Arc::clone(&areas);
    let sim_active = Arc::clone(&active_area);
    let sim_primary = primary_area.clone();
    let sim_tx = telemetry_tx.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_millis(50));
        loop {
            interval.tick().await;
            let (tick, hhmmss, seconds_of_day, day_index, time_scale) = {
                if let Ok(mut c) = sim_clock.write() {
                    for _ in 0..3 {
                        c.advance_fixed_tick();
                    }
                    (
                        c.tick,
                        c.format_hhmmss(),
                        c.seconds_of_day(),
                        c.day_index,
                        c.time_scale,
                    )
                } else {
                    continue;
                }
            };

            let area_key = sim_active
                .read()
                .map(|g| g.clone())
                .unwrap_or_else(|_| sim_primary.clone());

            let Some(loaded) = sim_areas
                .get(&area_key)
                .or_else(|| sim_areas.get(&sim_primary))
            else {
                continue;
            };

            let sim_dt = (0.05 * time_scale.min(6.0)).max(0.0);

            // 1. Advance Tropical Weather, Sidewalk Economy & NPC Pedestrians
            let (weather, pedestrians, open_stalls, urban) = {
                if let Ok(mut u) = loaded.urban.write() {
                    u.step(0.05_f32.max(sim_dt.min(0.25)), seconds_of_day);
                    let (peds, stalls, metrics) = u.snapshot(seconds_of_day);
                    (u.weather, peds, stalls, metrics)
                } else {
                    continue;
                }
            };

            // 2. Advance Graph-Routed Traffic affected by Weather wetness & Road Closures
            let (vehicles, signals, metrics, congestion_heatmap, road_closures) = {
                if let Ok(mut t) = loaded.traffic.write() {
                    if sim_dt > 0.0 {
                        t.step(sim_dt, seconds_of_day, weather.road_wetness);
                    }
                    let (v, s, m) = t.snapshot(seconds_of_day);
                    let heat = t.congestion_heatmap(280);
                    let closures = t.closures().to_vec();
                    (v, s, m, heat, closures)
                } else {
                    continue;
                }
            };

            let frame = TelemetryFrame {
                active_area: area_key,
                tick,
                hhmmss,
                seconds_of_day,
                day_index,
                time_scale,
                active_agents: vehicles.len(),
                weather,
                metrics,
                urban,
                vehicles,
                signals,
                pedestrians,
                open_stalls,
                congestion_heatmap,
                road_closures,
            };
            let _ = sim_tx.send(frame);
        }
    });

    let state = AppState {
        plan,
        clock,
        primary_area,
        active_area,
        areas,
        telemetry_tx,
    };

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = Router::new()
        .route("/health", get(api_health))
        .route("/api/info", get(api_info))
        .route("/api/scene", get(api_scene_query))
        .route("/api/scene/v1a", get(api_scene_v1a))
        .route("/api/chunks", get(api_chunks_batch))
        .route("/api/route", get(api_route))
        .route("/api/project", get(api_project))
        .route("/api/sim/timescale", post(api_set_timescale))
        .route("/api/sim/timeofday", post(api_set_time_of_day))
        .route("/api/sim/area", post(api_set_area))
        .route("/api/sim/rushhour", post(api_set_rush_hour))
        .route("/api/sim/weather", post(api_set_weather))
        .route("/api/sim/signal_cycle", post(api_set_signal_cycle))
        .route("/api/sim/road_closure", post(api_road_closure))
        .route("/api/save", get(api_get_save).post(api_post_save))
        .route("/ws/telemetry", get(ws_telemetry))
        .layer(cors)
        .with_state(state);

    let bind_str = std::env::var("NAVICITY_BIND").unwrap_or_else(|_| "0.0.0.0:3030".to_string());
    let addr: SocketAddr = bind_str
        .parse()
        .unwrap_or_else(|_| SocketAddr::from(([0, 0, 0, 0], 3030)));
    println!(
        "NaviCity Rust Digital Twin Server listening on http://{} ({:?}, {} CPUs, areas={:?})",
        addr, plan.profile, plan.logical_cpus, available_areas
    );
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("bind NAVICITY_BIND address");
    axum::serve(listener, app).await.expect("serve axum");
}
