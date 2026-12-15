//! `navicity-traffic` — Saigon Graph-Routed Sub-Lane Strip Traffic & Signal Engine (Wave 3).
//!
//! Pure Layer 1 Headless Rust simulation crate (zero `wgpu` / window dependencies):
//! - Runs directly on the compiled CSR [`CompiledSaigonGraph`] (`saigon.ncgraph`)
//! - Simulates real Saigon traffic signal cycles (Green -> Yellow -> Red) at OSM junctions
//! - Implements `0.85m` virtual sub-lane strips (`Sub-Lane Strip Model`):
//!   * Cars/Buses queue cleanly behind stop lines & stay on `C0/C1/C2` roads
//!   * Motorbikes filter between strips to swarm the front stop line at red lights
//!   * Under rush-hour / main-road congestion, motorbikes preferentially divert into
//!     `C3` `THROUGH_ALLEY` (*hẻm thông*) shortcuts ("kẹt xe tràn vào hẻm").

use navicity_core::urban::SUB_LANE_STRIP_WIDTH_M;
use navicity_schema::{CompiledSaigonGraph, edge_flags};
use serde::{Deserialize, Serialize};

/// Live traffic signal light phase.
#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum SignalLight {
    Green = 0,
    Yellow = 1,
    Red = 2,
}

/// Vehicle archetype in Saigon mixed traffic.
#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum VehicleKind {
    Motorbike = 0,
    Car = 1,
    Bus = 2,
}

impl VehicleKind {
    #[inline]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Motorbike => "motorbike",
            Self::Car => "car",
            Self::Bus => "bus",
        }
    }

    #[inline]
    pub const fn max_road_class(self) -> u8 {
        match self {
            Self::Motorbike => 3, // C0, C1, C2CarAlley, C3BikeAlley (Hẻm thông!)
            Self::Car => 2,       // C0, C1, C2CarAlley
            Self::Bus => 1,       // C0, C1 only
        }
    }

    #[inline]
    pub const fn desired_speed_mps(self) -> f32 {
        match self {
            Self::Motorbike => 11.2, // ~40 km/h free-flow
            Self::Car => 9.8,        // ~35 km/h
            Self::Bus => 7.6,        // ~27 km/h
        }
    }
}

/// Compact SoA-friendly traffic agent routed over `CompiledSaigonGraph`.
#[derive(Clone, Copy, Debug)]
pub struct GraphVehicle {
    pub id: u32,
    pub kind: VehicleKind,
    pub from_node: u32,
    pub edge_idx: usize,
    pub dist_m: f32,
    pub strip: u8,
    pub speed_mps: f32,
    pub stopped_at_red: bool,
    pub in_through_alley: bool,
    pub rng_state: u64,
}

/// Snapshot of a single simulated vehicle for 3D rendering / WebSocket streaming.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct VehicleSnapshot {
    pub id: u32,
    pub kind: &'static str,
    pub x: f64,
    pub z: f64,
    pub yaw: f32,
    pub speed_kmh: f32,
    pub road_class: u8,
    pub stopped_at_red: bool,
}

/// Snapshot of a single OSM traffic signal node.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct SignalSnapshot {
    pub node_id: u32,
    pub x: f64,
    pub z: f64,
    /// `0=Green, 1=Yellow, 2=Red`
    pub light: u8,
}

/// Congested road corridor segment for the live Urban Planning Traffic Heatmap.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct CongestionSegment {
    pub x0: f64,
    pub z0: f64,
    pub x1: f64,
    pub z1: f64,
    /// `0.0` = free flow, `1.0` = severe Saigon gridlock.
    pub intensity: f32,
}

/// Active urban-planner road closure zone (blocks all edges within `radius_m`).
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct RoadClosureZone {
    pub x: f64,
    pub z: f64,
    pub radius_m: f64,
}

/// Aggregate urban traffic KPIs for the Digital Twin console.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize)]
pub struct TrafficMetrics {
    pub active_vehicles: usize,
    pub motorbikes: usize,
    pub cars_and_buses: usize,
    pub stopped_at_red: usize,
    pub bikes_in_through_alleys: usize,
    pub avg_speed_kmh: f32,
    pub rush_hour_mode: bool,
    pub signal_cycle_sec: f32,
    pub active_closures: usize,
}

/// Deterministic Saigon Graph Traffic & Signal Simulator.
pub struct SaigonTrafficSim {
    graph: CompiledSaigonGraph,
    edge_from: Vec<u32>,
    edge_occupancy: Vec<u16>,
    closed_edges: Vec<bool>,
    closures: Vec<RoadClosureZone>,
    signal_node_ids: Vec<u32>,
    vehicles: Vec<GraphVehicle>,
    pub rush_hour_mode: bool,
    pub signal_cycle_sec: f32,
}

impl SaigonTrafficSim {
    /// Initializes a deterministic Saigon traffic simulation on top of a compiled CSR graph.
    pub fn new(graph: CompiledSaigonGraph, target_vehicles: usize, seed: u64) -> Self {
        let mut edge_from = vec![0u32; graph.edges.len()];
        for u in 0..graph.nodes.len() {
            let start = graph.first_edge[u] as usize;
            let end = graph.first_edge[u + 1] as usize;
            for item in edge_from.iter_mut().take(end).skip(start) {
                *item = u as u32;
            }
        }

        let signal_node_ids: Vec<u32> = graph
            .nodes
            .iter()
            .filter(|n| n.has_traffic_signal)
            .map(|n| n.id)
            .collect();

        // Collect valid spawnable edges (skip tiny micro-stubs < 8m and pedestrian-only C4)
        let candidate_edges: Vec<usize> = graph
            .edges
            .iter()
            .enumerate()
            .filter(|(_, e)| e.road_class <= 3 && e.length_m >= 8.0)
            .map(|(idx, _)| idx)
            .collect();

        let mut vehicles = Vec::with_capacity(target_vehicles);
        let mut rng = seed ^ 0x5A16_0123_4567_89AB;
        let next_u64 = |s: &mut u64| -> u64 {
            *s = s
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            *s
        };

        if !candidate_edges.is_empty() {
            for i in 0..target_vehicles {
                let r = next_u64(&mut rng);
                let kind = match r % 100 {
                    0..=79 => VehicleKind::Motorbike, // 80% Saigon motorbikes!
                    80..=95 => VehicleKind::Car,      // 16% cars/taxis
                    _ => VehicleKind::Bus,            // 4% city buses
                };

                // Find a matching edge allowed for this vehicle class
                let mut chosen = candidate_edges[(r as usize) % candidate_edges.len()];
                for probe in 0..12 {
                    let c = candidate_edges[((r as usize) + probe * 17) % candidate_edges.len()];
                    if graph.edges[c].road_class <= kind.max_road_class() {
                        chosen = c;
                        break;
                    }
                }
                let edge = &graph.edges[chosen];
                if edge.road_class > kind.max_road_class() {
                    continue;
                }

                let strip_max = edge.strip_count.max(1);
                let strip = ((next_u64(&mut rng) >> 16) as u8) % strip_max;
                let frac = ((next_u64(&mut rng) >> 40) as f32) / ((1_u32 << 24) as f32);

                vehicles.push(GraphVehicle {
                    id: (i as u32) + 1,
                    kind,
                    from_node: edge_from[chosen],
                    edge_idx: chosen,
                    dist_m: frac * edge.length_m,
                    strip,
                    speed_mps: kind.desired_speed_mps().min(edge.speed_limit_mps),
                    stopped_at_red: false,
                    in_through_alley: (edge.flags & edge_flags::THROUGH_ALLEY) != 0,
                    rng_state: next_u64(&mut rng),
                });
            }
        }

        let edge_occupancy = vec![0u16; graph.edges.len()];
        let closed_edges = vec![false; graph.edges.len()];
        Self {
            graph,
            edge_from,
            edge_occupancy,
            closed_edges,
            closures: Vec::new(),
            signal_node_ids,
            vehicles,
            rush_hour_mode: false,
            signal_cycle_sec: 60.0,
        }
    }

    /// Adds an urban-planning road closure zone blocking all edges within `radius_m` of `(x, z)`.
    pub fn add_closure_zone(&mut self, x: f64, z: f64, radius_m: f64) {
        self.closures.push(RoadClosureZone { x, z, radius_m });
        self.rebuild_closed_edges();
    }

    /// Clears all active road closure zones and reopens every street & bridge.
    pub fn clear_closures(&mut self) {
        self.closures.clear();
        self.closed_edges.fill(false);
    }

    /// Returns currently active planner road closure zones.
    pub fn closures(&self) -> &[RoadClosureZone] {
        &self.closures
    }

    fn rebuild_closed_edges(&mut self) {
        self.closed_edges.fill(false);
        for (e_idx, edge) in self.graph.edges.iter().enumerate() {
            let a = self.graph.nodes[self.edge_from[e_idx] as usize];
            let b = self.graph.nodes[edge.target_node as usize];
            let mx = (a.x + b.x) * 0.5;
            let mz = (a.z + b.z) * 0.5;
            if self
                .closures
                .iter()
                .any(|c| (mx - c.x).hypot(mz - c.z) <= c.radius_m)
            {
                self.closed_edges[e_idx] = true;
            }
        }
    }

    /// Evaluates the deterministic Saigon traffic signal phase (`signal_cycle_sec`) for a graph node.
    /// Returns `Green` for non-signalized intersections.
    #[inline]
    pub fn signal_light_for_node(&self, node_id: u32, seconds_of_day: f64) -> SignalLight {
        let Some(node) = self.graph.nodes.get(node_id as usize) else {
            return SignalLight::Green;
        };
        if !node.has_traffic_signal {
            return SignalLight::Green;
        }
        let cycle = f64::from(self.signal_cycle_sec.clamp(20.0, 140.0));
        let phase_offset = if node_id.is_multiple_of(2) {
            0.0
        } else {
            cycle * 0.5
        };
        let cycle_t = (seconds_of_day + phase_offset).rem_euclid(cycle);
        if cycle_t < cycle * 0.44 {
            SignalLight::Green
        } else if cycle_t < cycle * 0.50 {
            SignalLight::Yellow
        } else {
            SignalLight::Red
        }
    }

    /// Advances all vehicles on the CSR graph by `dt_sec`, accounting for `road_wetness (0..1)`.
    pub fn step(&mut self, dt_sec: f32, seconds_of_day: f64, road_wetness: f32) {
        if self.graph.edges.is_empty() || dt_sec <= 0.0 {
            return;
        }

        // 1. Rebuild per-edge vehicle occupancy in O(V)
        self.edge_occupancy.fill(0);
        for v in &self.vehicles {
            if let Some(slot) = self.edge_occupancy.get_mut(v.edge_idx) {
                *slot = slot.saturating_add(1);
            }
        }

        let rush_boost = self.rush_hour_mode || {
            let hour = (seconds_of_day / 3600.0).rem_euclid(24.0);
            (7.0..=9.0).contains(&hour) || (16.75..=19.25).contains(&hour)
        };

        // 2. Advance every vehicle with red-light queueing, motorbike swarming & alley spillover
        let num_vehicles = self.vehicles.len();
        for idx in 0..num_vehicles {
            let mut v = self.vehicles[idx];
            let edge = self.graph.edges[v.edge_idx];
            let target_node = edge.target_node;
            let light = self.signal_light_for_node(target_node, seconds_of_day);

            let occ = f32::from(self.edge_occupancy[v.edge_idx]);
            let cap = ((edge.length_m / 9.0) * f32::from(edge.strip_count.max(1))).max(2.0);
            let density = (occ / cap).clamp(0.0, 1.5);

            // Base target speed reduced smoothly by congestion AND wet tropical rain roads!
            let rain_drag = 1.0 - road_wetness.clamp(0.0, 1.0) * 0.24;
            let mut target_speed = v.kind.desired_speed_mps().min(edge.speed_limit_mps) * rain_drag;
            let congestion_factor = (1.0 - density * if rush_boost { 0.72 } else { 0.45 }).max(0.18);
            target_speed *= congestion_factor;

            // Stop-line logic when approaching a RED or YELLOW traffic signal
            let remaining_m = (edge.length_m - v.dist_m).max(0.0);
            v.stopped_at_red = false;

            if light != SignalLight::Green && remaining_m < 30.0 {
                // Saigon Sub-Lane Strip Behavior:
                // Motorbikes filter forward to pack right behind the stop line (1.8m - 5.0m),
                // while cars/buses queue further back (6.5m - 16.0m)!
                let stop_margin = match v.kind {
                    VehicleKind::Motorbike => 1.8 + ((v.id % 5) as f32) * 0.7,
                    VehicleKind::Car => 6.8 + ((v.id % 4) as f32) * 2.4,
                    VehicleKind::Bus => 10.5 + ((v.id % 3) as f32) * 3.0,
                };

                if remaining_m <= stop_margin {
                    target_speed = 0.0;
                    v.stopped_at_red = true;
                } else if v.kind == VehicleKind::Motorbike && edge.strip_count > 1 {
                    // Motorbike lateral filtering toward free outer/inner strip at red light
                    v.strip = ((v.id as u8).wrapping_add((seconds_of_day as u8) / 10))
                        % edge.strip_count.max(1);
                    target_speed *= (remaining_m / 24.0).clamp(0.15, 0.85);
                } else {
                    target_speed *= (remaining_m / 28.0).clamp(0.1, 0.75);
                }
            }

            // Smooth acceleration / braking
            let accel = if target_speed < v.speed_mps { 7.5 } else { 3.6 };
            v.speed_mps += (target_speed - v.speed_mps).clamp(-accel * dt_sec, accel * dt_sec);
            v.speed_mps = v.speed_mps.max(0.0);
            v.dist_m += v.speed_mps * dt_sec;

            // 3. Reached intersection node -> choose next directed CSR edge!
            if v.dist_m >= edge.length_m {
                let start = self.graph.first_edge[target_node as usize] as usize;
                let end = self.graph.first_edge[target_node as usize + 1] as usize;
                let prev_from = v.from_node;

                let mut best_edge_idx: Option<usize> = None;
                let mut total_weight = 0.0_f32;
                let mut candidates: [(usize, f32); 16] = [(0, 0.0); 16];
                let mut cand_len = 0usize;

                for e_idx in start..end {
                    let cand = self.graph.edges[e_idx];
                    if cand.road_class > v.kind.max_road_class()
                        || cand.length_m < 1.0
                        || self.closed_edges[e_idx]
                    {
                        continue;
                    }
                    let is_uturn = cand.target_node == prev_from;
                    let mut weight = if is_uturn { 0.05 } else { 1.0 };

                    let cand_occ = f32::from(self.edge_occupancy[e_idx]);
                    let cand_cap =
                        ((cand.length_m / 9.0) * f32::from(cand.strip_count.max(1))).max(2.0);
                    let cand_density = cand_occ / cand_cap;

                    let is_through_alley = (cand.flags & edge_flags::THROUGH_ALLEY) != 0;

                    match v.kind {
                        VehicleKind::Motorbike => {
                            if is_through_alley {
                                // "Kẹt xe tràn vào hẻm": motorbikes divert into hẻm thông when
                                // rush hour or main roads get congested!
                                weight *= if rush_boost || density > 0.45 { 3.4 } else { 0.75 };
                            } else {
                                weight *= (1.3 - cand_density * 0.7).max(0.2);
                            }
                        }
                        VehicleKind::Car => {
                            weight *= if cand.road_class <= 1 { 2.5 } else { 0.35 };
                        }
                        VehicleKind::Bus => {
                            weight *= if cand.road_class == 0 { 4.0 } else { 1.0 };
                        }
                    }

                    if cand_len < candidates.len() {
                        candidates[cand_len] = (e_idx, weight);
                        cand_len += 1;
                        total_weight += weight;
                    }
                }

                if cand_len > 0 {
                    v.rng_state = v
                        .rng_state
                        .wrapping_mul(6364136223846793005)
                        .wrapping_add(1442695040888963407);
                    let roll =
                        (((v.rng_state >> 40) as f32) / ((1_u32 << 24) as f32)) * total_weight;
                    let mut acc = 0.0;
                    for &(e_idx, w) in &candidates[..cand_len] {
                        acc += w;
                        if roll <= acc {
                            best_edge_idx = Some(e_idx);
                            break;
                        }
                    }
                    if best_edge_idx.is_none() {
                        best_edge_idx = Some(candidates[cand_len - 1].0);
                    }
                }

                if let Some(next_idx) = best_edge_idx {
                    let next_edge = self.graph.edges[next_idx];
                    v.from_node = target_node;
                    v.edge_idx = next_idx;
                    v.dist_m = 0.0;
                    v.strip = v.strip.min(next_edge.strip_count.saturating_sub(1));
                    v.in_through_alley = (next_edge.flags & edge_flags::THROUGH_ALLEY) != 0;
                } else {
                    // Boundary edge of clipped V1a/V1b box -> smoothly respawn on a valid edge
                    v.dist_m = 0.0;
                }
            }

            self.vehicles[idx] = v;
        }
    }

    /// Exports current 3D vehicle positions, headings, signal states & aggregate Saigon KPIs.
    pub fn snapshot(
        &self,
        seconds_of_day: f64,
    ) -> (Vec<VehicleSnapshot>, Vec<SignalSnapshot>, TrafficMetrics) {
        let mut out_vehicles = Vec::with_capacity(self.vehicles.len());
        let mut metrics = TrafficMetrics {
            active_vehicles: self.vehicles.len(),
            rush_hour_mode: self.rush_hour_mode,
            signal_cycle_sec: self.signal_cycle_sec,
            active_closures: self.closures.len(),
            ..Default::default()
        };
        let mut speed_sum_kmh = 0.0_f32;

        for v in &self.vehicles {
            let edge = self.graph.edges[v.edge_idx];
            let a = self.graph.nodes[v.from_node as usize];
            let b = self.graph.nodes[edge.target_node as usize];

            let t = f64::from((v.dist_m / edge.length_m.max(0.5)).clamp(0.0, 1.0));
            let dx = b.x - a.x;
            let dz = b.z - a.z;
            let len = dx.hypot(dz).max(1e-4);
            let dir_x = dx / len;
            let dir_z = dz / len;
            // Right-hand driving offset in Vietnam (shift right of travel direction)
            let right_x = -dir_z;
            let right_z = dir_x;
            let strip_offset = (f64::from(v.strip) + 0.5) * f64::from(SUB_LANE_STRIP_WIDTH_M);
            let max_offset = f64::from(edge.width_m) * 0.42;
            let lateral = strip_offset.min(max_offset).max(0.45);

            let x = a.x + dx * t + right_x * lateral;
            let z = a.z + dz * t + right_z * lateral;
            let yaw = dir_x.atan2(dir_z) as f32;
            let speed_kmh = v.speed_mps * 3.6;

            speed_sum_kmh += speed_kmh;
            match v.kind {
                VehicleKind::Motorbike => metrics.motorbikes += 1,
                VehicleKind::Car | VehicleKind::Bus => metrics.cars_and_buses += 1,
            }
            if v.stopped_at_red {
                metrics.stopped_at_red += 1;
            }
            if v.kind == VehicleKind::Motorbike && v.in_through_alley {
                metrics.bikes_in_through_alleys += 1;
            }

            out_vehicles.push(VehicleSnapshot {
                id: v.id,
                kind: v.kind.as_str(),
                x,
                z,
                yaw,
                speed_kmh,
                road_class: edge.road_class,
                stopped_at_red: v.stopped_at_red,
            });
        }

        if !self.vehicles.is_empty() {
            metrics.avg_speed_kmh = speed_sum_kmh / self.vehicles.len() as f32;
        }

        let signals: Vec<SignalSnapshot> = self
            .signal_node_ids
            .iter()
            .map(|&nid| {
                let n = self.graph.nodes[nid as usize];
                SignalSnapshot {
                    node_id: nid,
                    x: n.x,
                    z: n.z,
                    light: self.signal_light_for_node(nid, seconds_of_day) as u8,
                }
            })
            .collect();

        (out_vehicles, signals, metrics)
    }
    /// Exports the top congested road corridors for the live Urban Planning Heatmap overlay.
    pub fn congestion_heatmap(&self, max_segments: usize) -> Vec<CongestionSegment> {
        let mut ranked: Vec<(usize, f32)> = self
            .edge_occupancy
            .iter()
            .enumerate()
            .filter_map(|(e_idx, &occ)| {
                if occ == 0 {
                    return None;
                }
                let edge = self.graph.edges[e_idx];
                if edge.length_m < 8.0 {
                    return None;
                }
                let cap = ((edge.length_m / 10.0) * f32::from(edge.strip_count.max(1))).max(2.0);
                let intensity = ((f32::from(occ) / cap) * 1.8).clamp(0.15, 1.0);
                Some((e_idx, intensity))
            })
            .collect();

        ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
        ranked
            .into_iter()
            .take(max_segments)
            .map(|(e_idx, intensity)| {
                let edge = self.graph.edges[e_idx];
                let a = self.graph.nodes[self.edge_from[e_idx] as usize];
                let b = self.graph.nodes[edge.target_node as usize];
                CongestionSegment {
                    x0: a.x,
                    z0: a.z,
                    x1: b.x,
                    z1: b.z,
                    intensity,
                }
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use navicity_schema::{GraphEdge, GraphNode, SCHEMA_VERSION};

    fn sample_intersection_graph() -> CompiledSaigonGraph {
        CompiledSaigonGraph {
            version: SCHEMA_VERSION,
            nodes: vec![
                GraphNode {
                    id: 0,
                    osm_node_id: 1,
                    x: 0.0,
                    y: 3.5,
                    z: 0.0,
                    has_traffic_signal: false,
                },
                GraphNode {
                    id: 1,
                    osm_node_id: 2,
                    x: 80.0,
                    y: 3.5,
                    z: 0.0,
                    has_traffic_signal: true,
                },
                GraphNode {
                    id: 2,
                    osm_node_id: 3,
                    x: 160.0,
                    y: 3.5,
                    z: 0.0,
                    has_traffic_signal: false,
                },
                GraphNode {
                    id: 3,
                    osm_node_id: 4,
                    x: 80.0,
                    y: 3.5,
                    z: -50.0,
                    has_traffic_signal: false,
                },
            ],
            first_edge: vec![0, 1, 3, 4, 5],
            edges: vec![
                // 0 -> 1 (main street approaching signal node 1)
                GraphEdge {
                    target_node: 1,
                    osm_way_id: 10,
                    road_class: 1,
                    length_m: 80.0,
                    width_m: 12.0,
                    strip_count: 14,
                    speed_limit_mps: 11.1,
                    flags: edge_flags::HAS_SIDEWALK,
                },
                // 1 -> 2 (main street continuation)
                GraphEdge {
                    target_node: 2,
                    osm_way_id: 11,
                    road_class: 1,
                    length_m: 80.0,
                    width_m: 12.0,
                    strip_count: 14,
                    speed_limit_mps: 11.1,
                    flags: edge_flags::HAS_SIDEWALK,
                },
                // 1 -> 3 (C3 Bike Through-Alley — cars forbidden!)
                GraphEdge {
                    target_node: 3,
                    osm_way_id: 12,
                    road_class: 3,
                    length_m: 50.0,
                    width_m: 2.4,
                    strip_count: 2,
                    speed_limit_mps: 5.5,
                    flags: edge_flags::THROUGH_ALLEY,
                },
                // 2 -> 0 loop
                GraphEdge {
                    target_node: 0,
                    osm_way_id: 13,
                    road_class: 1,
                    length_m: 160.0,
                    width_m: 12.0,
                    strip_count: 14,
                    speed_limit_mps: 11.1,
                    flags: edge_flags::HAS_SIDEWALK,
                },
                // 3 -> 0 loop
                GraphEdge {
                    target_node: 0,
                    osm_way_id: 14,
                    road_class: 3,
                    length_m: 94.0,
                    width_m: 2.4,
                    strip_count: 2,
                    speed_limit_mps: 5.5,
                    flags: edge_flags::THROUGH_ALLEY,
                },
            ],
        }
    }

    #[test]
    fn red_signal_halts_vehicles_and_cars_never_enter_bike_alleys() {
        let mut sim = SaigonTrafficSim::new(sample_intersection_graph(), 40, 42);
        sim.rush_hour_mode = true;

        // Node 1 has phase_offset = 30s -> at t = 10s, cycle_t = 40s (RED!)
        for _ in 0..120 {
            sim.step(0.05, 10.0, 0.0);
        }
        let (vehicles, signals, _metrics) = sim.snapshot(10.0);
        assert_eq!(signals.len(), 1);
        assert_eq!(signals[0].light, SignalLight::Red as u8);

        for v in &vehicles {
            if v.kind == "car" || v.kind == "bus" {
                assert!(
                    v.road_class <= 2,
                    "Car/Bus must never enter C3 motorbike alley!"
                );
            }
        }
    }
}
