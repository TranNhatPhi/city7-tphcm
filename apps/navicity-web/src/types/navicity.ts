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

export interface SaigonWebScene {
  area: string;
  source: string;
  is_real_osm: boolean;
  available_areas: string[];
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
  /** 0 = Green, 1 = Yellow, 2 = Red */
  light: number;
}

export interface TrafficMetricsDto {
  active_vehicles: number;
  motorbikes: number;
  cars_and_buses: number;
  stopped_at_red: number;
  bikes_in_through_alleys: number;
  avg_speed_kmh: number;
  rush_hour_mode: boolean;
}

export interface TelemetryFrame {
  active_area: string;
  tick: number;
  hhmmss: string;
  seconds_of_day: number;
  day_index: number;
  time_scale: number;
  active_agents: number;
  metrics: TrafficMetricsDto;
  vehicles: VehicleAgentDto[];
  signals: SignalSnapshotDto[];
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
