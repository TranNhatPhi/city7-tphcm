export type RoadClass =
  | "C0Arterial"
  | "C1UrbanStreet"
  | "C2CarAlley"
  | "C3BikeAlley"
  | "C4MicroAlley";

export type BuildingArchetype =
  | "ShophouseTube"
  | "AlleyHouse"
  | "ColonialVilla"
  | "OldApartmentBlock"
  | "ModernTower"
  | "MarketAndCivic"
  | "HeroLandmark";

export type WeatherMode = "auto" | "clear" | "rain" | "monsoon";
export type ControlMode = "observer" | "vehicle" | "walk";
export type VehicleId = "motorbike" | "supercar" | "sedan" | "police";

export interface ThreadPoolPlan {
  profile: "Workstation128G" | "Consumer16G" | "WebWasm";
  logical_cpus: number;
  io_threads: number;
  async_compute_threads: number;
  compute_threads: number;
  active_physics_radius_m: number;
  max_resident_chunks_in_ram: number;
  target_macro_citizens: number;
}

export interface ServerInfo {
  engine: string;
  version: string;
  datum_name: string;
  datum_lat: number;
  datum_lon: number;
  available_areas: string[];
  hardware: ThreadPoolPlan;
}

export interface CompilationReport {
  raw_osm_nodes: number;
  raw_osm_ways: number;
  graph_nodes: number;
  intersections: number;
  traffic_signals: number;
  directed_graph_edges: number;
  road_polylines: number;
  c0_arterial_segments: number;
  c1_street_segments: number;
  c2_car_alley_segments: number;
  c3_bike_alley_segments: number;
  c4_micro_alley_segments: number;
  through_alley_segments: number;
  buildings_extracted: number;
  buildings_with_explicit_height: number;
  water_polygons: number;
  park_polygons: number;
  tropical_trees: number;
  compiled_chunks: number;
  ncgraph_bytes: number;
  total_ncchunk_bytes: number;
}

export interface LandmarkDto {
  id: string;
  name: string;
  district: string;
  area_scope: "v1a" | "v1b";
  lat: number;
  lon: number;
  x: number;
  y: number;
  z: number;
  width_m: number;
  depth_m: number;
  height_m: number;
  archetype: BuildingArchetype;
  color_hex: string;
}

export interface RoadSegmentDto {
  id: string;
  osm_way_id: number;
  name: string;
  road_class: RoadClass;
  width_m: number;
  strip_count: number;
  is_bridge: boolean;
  is_oneway: boolean;
  is_through_alley: boolean;
  points_xz: [number, number][];
}

export interface BuildingFootprintDto {
  osm_id: number;
  name: string | null;
  archetype: BuildingArchetype;
  height_m: number;
  levels: number;
  area_m2: number;
  centroid_xz: [number, number];
  color_hex: string;
  roof_hex: string;
  ring_xz: [number, number][];
}

export interface RiverPolygonDto {
  name: string;
  points_xz: [number, number][];
}

export interface ParkPolygonDto {
  name: string;
  points_xz: [number, number][];
}

export interface TreePointDto {
  x: number;
  z: number;
  height_m: number;
  crown_radius_m: number;
}

export interface TrafficSignalDto {
  graph_node_id: number;
  osm_node_id: number;
  x: number;
  z: number;
  phase_group: number;
}

export interface WebChunkPayloadDto {
  cx: number;
  cz: number;
  buildings: BuildingFootprintDto[];
  alleys: RoadSegmentDto[];
  trees: TreePointDto[];
}

export interface SaigonWebScene {
  area: string;
  source: string;
  is_real_osm: boolean;
  streaming_enabled?: boolean;
  available_areas: string[];
  available_chunks?: [number, number][];
  datum_lat: number;
  datum_lon: number;
  chunk_size_m: number;
  report: CompilationReport;
  landmarks: LandmarkDto[];
  roads: RoadSegmentDto[];
  buildings: BuildingFootprintDto[];
  waterways: RiverPolygonDto[];
  parks: ParkPolygonDto[];
  trees: TreePointDto[];
  traffic_signals: TrafficSignalDto[];
}

export interface WeatherStateDto {
  mode: WeatherMode;
  rain_intensity: number;
  road_wetness: number;
  temperature_c: number;
  humidity_pct: number;
}

export interface VehicleAgentDto {
  id: number;
  kind: "motorbike" | "car" | "bus";
  x: number;
  z: number;
  yaw: number;
  speed_kmh: number;
  road_class: number;
  stopped_at_red: boolean;
}

export interface SignalSnapshotDto {
  node_id: number;
  x: number;
  z: number;
  light: number;
}

export interface PedestrianSnapshotDto {
  id: number;
  x: number;
  z: number;
  yaw: number;
  /** 0=Walking, 1=ParkStroll, 2=SidewalkDining, 3=ShelteringRain, 4=ScenarioSeated */
  activity: number;
  /** 0=OfficeWorker, 1=TechShipper, 2=NonLaVendor, 3=AoDai, 4=StreetYouth, 5=LocalResident */
  archetype: number;
  /** 0=District1Financial, 1=BenThanhMarket, 2=ChoLonCommercial, 3=ThuThiemRiverside, 4=BinhThanhCampus */
  zone_id?: number;
}

export interface SidewalkStallDto {
  id: number;
  x: number;
  z: number;
  shift: number;
  is_open: boolean;
}

export interface CongestionSegmentDto {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  intensity: number;
}

export interface RoadClosureZoneDto {
  x: number;
  z: number;
  radius_m: number;
}

export interface TrafficMetricsDto {
  active_vehicles: number;
  motorbikes: number;
  cars_and_buses: number;
  stopped_at_red: number;
  bikes_in_through_alleys: number;
  avg_speed_kmh: number;
  rush_hour_mode: boolean;
  signal_cycle_sec: number;
  active_closures: number;
}

export interface UrbanLifeMetricsDto {
  total_macro_citizens: number;
  at_home: number;
  commuting: number;
  at_work_school: number;
  sidewalk_dining: number;
  park_leisure: number;
  open_sidewalk_stalls: number;
  active_pedestrians: number;
  sheltering_npcs: number;
  seated_scenario_npcs?: number;
}

export interface TelemetryFrame {
  active_area: string;
  tick: number;
  hhmmss: string;
  seconds_of_day: number;
  day_index: number;
  time_scale: number;
  active_agents: number;
  weather: WeatherStateDto;
  metrics: TrafficMetricsDto;
  urban: UrbanLifeMetricsDto;
  vehicles: VehicleAgentDto[];
  signals: SignalSnapshotDto[];
  pedestrians: PedestrianSnapshotDto[];
  open_stalls: SidewalkStallDto[];
  congestion_heatmap: CongestionSegmentDto[];
  road_closures: RoadClosureZoneDto[];
}

export interface ProjectResponse {
  lat: number;
  lon: number;
  utm_easting: number;
  utm_northing: number;
  world: { x: number; y: number; z: number };
  chunk_cx: number;
  chunk_cz: number;
}

export interface LayerVisibility {
  chunkGrid: boolean;
  roadHierarchy: boolean;
  buildings: boolean;
  traffic: boolean;
  signals: boolean;
  nature: boolean;
  waterways: boolean;
  npcsAndStalls: boolean;
  congestionHeatmap: boolean;
  hdrBloom: boolean;
}

export interface CameraFlyTarget {
  x: number;
  y: number;
  z: number;
  lookX: number;
  lookY: number;
  lookZ: number;
  nonce: number;
}

export interface PlayerHudTelemetry {
  speedKmh: number;
  x: number;
  z: number;
  headingDeg: number;
  nitroPct: number;
  nitroActive: boolean;
  gear: number;
  rpm: number;
  isDrifting: boolean;
  driftIntensity: number;
}

export interface SaigonRouteDto {
  total_distance_m: number;
  estimated_sec: number;
  points_xz: [number, number][];
}

export interface TrafficViolationEvent {
  type: "red_light";
  pointsDeducted: number;
  fineVnd: number;
  title: string;
  legalRef: string;
}

export interface NearbyInteractable {
  kind: "stall" | "npc";
  id: number;
  x: number;
  z: number;
  distM: number;
  archetype?: number;
  stallKind?: number;
}

export interface PlayerSaveStateDto {
  character_id: string;
  vehicle_id: string;
  x: number;
  z: number;
  yaw: number;
  money_vnd: number;
  license_points: number;
  total_fine_vnd: number;
  completed_missions: string[];
  inventory: Record<string, number>;
  saved_at_iso: string;
}
