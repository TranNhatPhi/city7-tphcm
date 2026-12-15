//! `navicity-world` — Headless Saigon spatial world state, CSR road/alley graph
//! queries, dual-profile `256m` chunk streaming cache, 4-tier Simulation LOD,
//! and floating-origin anchor management (Layer 1 Platform).

use std::{
    cmp::Ordering,
    collections::{BinaryHeap, HashMap, VecDeque},
};

use navicity_core::{ChunkCoord, HardwareProfile, LocalRenderPos, ThreadPoolPlan, WorldPos};
use navicity_schema::{CompiledSaigonGraph, GraphEdge, GraphNode};
use serde::{Deserialize, Serialize};

/// Tracks the active floating-origin `256m` chunk used to project `f64` world
/// coordinates into jitter-free `f32` render transforms.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct FloatingOrigin {
    pub active_chunk: ChunkCoord,
}

impl FloatingOrigin {
    /// Recenter floating origin when camera crosses into a new chunk.
    /// Returns `true` if a recenter shift occurred.
    pub fn update_for_camera(&mut self, camera_world_pos: WorldPos) -> bool {
        let target = camera_world_pos.chunk_coord();
        if target != self.active_chunk {
            self.active_chunk = target;
            true
        } else {
            false
        }
    }

    #[inline]
    pub fn to_local(&self, world_pos: WorldPos) -> LocalRenderPos {
        world_pos.to_local_render(self.active_chunk)
    }
}

/// 4-Tier Simulation LOD classification (Phase 7 / 11) ensuring millions of citizens
/// can coexist without saturating CPU cores.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SimLodTier {
    /// `<= 120 m`: Full physics bubble, collision avoidance & articulated animations.
    Tier0FullPhysics = 0,
    /// `120–450 m`: Local steering, sub-lane strip swarming & signal obedience.
    Tier1AgentSteer = 1,
    /// `450–1500 m`: Abstract road-graph edge flow without fine micro-avoidance.
    Tier2FlowGraph = 2,
    /// `> 1500 m`: Aggregated district-level macro population ledger.
    Tier3StatisticalMacro = 3,
}

#[inline]
pub fn classify_sim_lod(distance_m: f64) -> SimLodTier {
    if distance_m <= 120.0 {
        SimLodTier::Tier0FullPhysics
    } else if distance_m <= 450.0 {
        SimLodTier::Tier1AgentSteer
    } else if distance_m <= 1_500.0 {
        SimLodTier::Tier2FlowGraph
    } else {
        SimLodTier::Tier3StatisticalMacro
    }
}

/// Dual-profile spatial `256m x 256m` chunk cache:
/// - `Workstation128G`: In-Memory Arena keeping the entire compiled city resident with zero eviction.
/// - `Consumer16G` / `WebWasm`: Bounded LRU cache evicting distant chunks automatically.
#[derive(Debug)]
pub struct DualProfileChunkCache<T> {
    profile: HardwareProfile,
    max_resident: usize,
    entries: HashMap<ChunkCoord, T>,
    lru_order: VecDeque<ChunkCoord>,
    evictions: u64,
}

impl<T> DualProfileChunkCache<T> {
    pub fn from_plan(plan: &ThreadPoolPlan) -> Self {
        let max_resident = match plan.profile {
            HardwareProfile::Workstation128G => usize::MAX,
            HardwareProfile::Consumer16G | HardwareProfile::WebWasm => {
                plan.max_resident_chunks_in_ram.max(16)
            }
        };
        Self {
            profile: plan.profile,
            max_resident,
            entries: HashMap::new(),
            lru_order: VecDeque::new(),
            evictions: 0,
        }
    }

    pub fn with_capacity(profile: HardwareProfile, max_resident: usize) -> Self {
        Self {
            profile,
            max_resident: max_resident.max(1),
            entries: HashMap::new(),
            lru_order: VecDeque::new(),
            evictions: 0,
        }
    }

    #[inline]
    pub fn profile(&self) -> HardwareProfile {
        self.profile
    }

    #[inline]
    pub fn len(&self) -> usize {
        self.entries.len()
    }

    #[inline]
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    #[inline]
    pub fn eviction_count(&self) -> u64 {
        self.evictions
    }

    pub fn get(&mut self, coord: ChunkCoord) -> Option<&T> {
        if self.entries.contains_key(&coord) {
            if self.max_resident != usize::MAX {
                self.touch_lru(coord);
            }
            self.entries.get(&coord)
        } else {
            None
        }
    }

    pub fn insert(&mut self, coord: ChunkCoord, payload: T) {
        if let std::collections::hash_map::Entry::Occupied(mut occ) = self.entries.entry(coord) {
            occ.insert(payload);
            if self.max_resident != usize::MAX {
                self.touch_lru(coord);
            }
            return;
        }

        while self.entries.len() >= self.max_resident {
            if let Some(oldest) = self.lru_order.pop_front() {
                if self.entries.remove(&oldest).is_some() {
                    self.evictions += 1;
                }
            } else {
                break;
            }
        }

        self.entries.insert(coord, payload);
        if self.max_resident != usize::MAX {
            self.lru_order.push_back(coord);
        }
    }

    fn touch_lru(&mut self, coord: ChunkCoord) {
        if let Some(pos) = self.lru_order.iter().position(|c| *c == coord) {
            self.lru_order.remove(pos);
        }
        self.lru_order.push_back(coord);
    }
}

/// Runtime in-memory handle for the compiled CSR Saigon multimodal road & alley graph.
#[derive(Clone, Debug)]
pub struct SaigonGraph {
    inner: CompiledSaigonGraph,
}

impl SaigonGraph {
    pub fn from_compiled(inner: CompiledSaigonGraph) -> Self {
        Self { inner }
    }

    #[inline]
    pub fn node_count(&self) -> usize {
        self.inner.nodes.len()
    }

    #[inline]
    pub fn edge_count(&self) -> usize {
        self.inner.edges.len()
    }

    #[inline]
    pub fn node(&self, id: u32) -> Option<&GraphNode> {
        self.inner.nodes.get(id as usize)
    }

    /// Returns all outgoing directed edges from `node_id` in `O(1)` via CSR slice.
    #[inline]
    pub fn outgoing_edges(&self, node_id: u32) -> &[GraphEdge] {
        let idx = node_id as usize;
        if idx + 1 >= self.inner.first_edge.len() {
            return &[];
        }
        let start = self.inner.first_edge[idx] as usize;
        let end = self.inner.first_edge[idx + 1] as usize;
        self.inner.edges.get(start..end).unwrap_or(&[])
    }

    /// Finds the nearest graph node to world coordinate `(x, z)` that has outgoing connectivity.
    pub fn nearest_node(&self, x: f64, z: f64, allow_bike_alleys: bool) -> Option<u32> {
        let mut best_id = None;
        let mut best_d2 = f64::MAX;
        for (idx, n) in self.inner.nodes.iter().enumerate() {
            let edges = self.outgoing_edges(idx as u32);
            let has_valid = edges.iter().any(|e| {
                if allow_bike_alleys {
                    e.road_class <= 3
                } else {
                    e.road_class <= 2
                }
            });
            if !has_valid {
                continue;
            }
            let d2 = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
            if d2 < best_d2 {
                best_d2 = d2;
                best_id = Some(idx as u32);
            }
        }
        best_id
    }

    /// GTA V-style A* Turn-by-Turn GPS Router over the compiled CSR `SaigonGraph`.
    /// Motorbikes may take `C3` Hẻm thông shortcuts; cars route via `C0/C1/C2` roadways.
    pub fn shortest_path_a_star(
        &self,
        start_x: f64,
        start_z: f64,
        goal_x: f64,
        goal_z: f64,
        allow_bike_alleys: bool,
    ) -> SaigonRoute {
        let fallback = || {
            let dist = (goal_x - start_x).hypot(goal_z - start_z);
            SaigonRoute {
                total_distance_m: dist,
                estimated_sec: dist / 11.0,
                points_xz: vec![[start_x, start_z], [goal_x, goal_z]],
            }
        };

        let (Some(start_node), Some(goal_node)) = (
            self.nearest_node(start_x, start_z, allow_bike_alleys),
            self.nearest_node(goal_x, goal_z, allow_bike_alleys),
        ) else {
            return fallback();
        };

        if start_node == goal_node {
            return fallback();
        }

        #[derive(Copy, Clone)]
        struct HeapEntry {
            f_cost: f64,
            g_cost: f64,
            node: u32,
        }
        impl PartialEq for HeapEntry {
            fn eq(&self, other: &Self) -> bool {
                self.f_cost.to_bits() == other.f_cost.to_bits() && self.node == other.node
            }
        }
        impl Eq for HeapEntry {}
        impl PartialOrd for HeapEntry {
            fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
                Some(self.cmp(other))
            }
        }
        impl Ord for HeapEntry {
            fn cmp(&self, other: &Self) -> Ordering {
                // Reverse ordering for min-heap
                other
                    .f_cost
                    .total_cmp(&self.f_cost)
                    .then_with(|| other.node.cmp(&self.node))
            }
        }

        let n_count = self.inner.nodes.len();
        let goal_pos = self.inner.nodes[goal_node as usize];
        let mut g_score = vec![f64::INFINITY; n_count];
        let mut came_from = vec![u32::MAX; n_count];
        let mut heap = BinaryHeap::new();

        g_score[start_node as usize] = 0.0;
        let h0 = (goal_pos.x - self.inner.nodes[start_node as usize].x)
            .hypot(goal_pos.z - self.inner.nodes[start_node as usize].z);
        heap.push(HeapEntry {
            f_cost: h0,
            g_cost: 0.0,
            node: start_node,
        });

        let mut expanded = 0usize;
        let max_expansions = 45_000usize;
        let mut found = false;

        while let Some(cur) = heap.pop() {
            if cur.node == goal_node {
                found = true;
                break;
            }
            if cur.g_cost > g_score[cur.node as usize] {
                continue;
            }
            expanded += 1;
            if expanded > max_expansions {
                break;
            }

            for edge in self.outgoing_edges(cur.node) {
                if (!allow_bike_alleys && edge.road_class > 2) || edge.road_class > 3 {
                    continue;
                }
                let next = edge.target_node;
                // Slightly prefer major C0/C1 boulevards over narrow alleys for cleaner GPS routes
                let class_penalty = match edge.road_class {
                    0 => 0.92,
                    1 => 1.0,
                    2 => 1.18,
                    _ => 1.32,
                };
                let tentative_g = cur.g_cost + f64::from(edge.length_m.max(0.5)) * class_penalty;
                if tentative_g < g_score[next as usize] {
                    g_score[next as usize] = tentative_g;
                    came_from[next as usize] = cur.node;
                    let np = self.inner.nodes[next as usize];
                    let h = (goal_pos.x - np.x).hypot(goal_pos.z - np.z);
                    heap.push(HeapEntry {
                        f_cost: tentative_g + h,
                        g_cost: tentative_g,
                        node: next,
                    });
                }
            }
        }

        if !found {
            return fallback();
        }

        // Reconstruct road-snapped polyline from goal back to start
        let mut chain = Vec::new();
        let mut cur = goal_node;
        while cur != u32::MAX {
            chain.push(cur);
            if cur == start_node {
                break;
            }
            cur = came_from[cur as usize];
        }
        chain.reverse();

        let mut points_xz = Vec::with_capacity(chain.len() + 2);
        points_xz.push([start_x, start_z]);
        let mut total_dist = 0.0;
        for &nid in &chain {
            let n = self.inner.nodes[nid as usize];
            if let Some(prev) = points_xz.last() {
                total_dist += (n.x - prev[0]).hypot(n.z - prev[1]);
            }
            points_xz.push([n.x, n.z]);
        }
        if let Some(prev) = points_xz.last() {
            total_dist += (goal_x - prev[0]).hypot(goal_z - prev[1]);
        }
        points_xz.push([goal_x, goal_z]);

        let avg_mps = if allow_bike_alleys { 10.5 } else { 12.5 };
        SaigonRoute {
            total_distance_m: total_dist,
            estimated_sec: total_dist / avg_mps,
            points_xz,
        }
    }
}

/// Road-snapped Turn-by-Turn GPS route computed via A* on `SaigonGraph`.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SaigonRoute {
    pub total_distance_m: f64,
    pub estimated_sec: f64,
    pub points_xz: Vec<[f64; 2]>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use navicity_schema::{SCHEMA_VERSION, edge_flags};

    #[test]
    fn csr_outgoing_edges_lookup() {
        let compiled = CompiledSaigonGraph {
            version: SCHEMA_VERSION,
            nodes: vec![
                GraphNode {
                    id: 0,
                    osm_node_id: 1,
                    x: 0.0,
                    y: 3.0,
                    z: 0.0,
                    has_traffic_signal: true,
                },
                GraphNode {
                    id: 1,
                    osm_node_id: 2,
                    x: 50.0,
                    y: 3.0,
                    z: 0.0,
                    has_traffic_signal: false,
                },
            ],
            first_edge: vec![0, 1, 1],
            edges: vec![GraphEdge {
                target_node: 1,
                osm_way_id: 10,
                road_class: 1,
                length_m: 50.0,
                width_m: 12.0,
                strip_count: 14,
                speed_limit_mps: 11.11,
                flags: edge_flags::HAS_SIDEWALK,
            }],
        };

        let graph = SaigonGraph::from_compiled(compiled);
        assert_eq!(graph.outgoing_edges(0).len(), 1);
        assert_eq!(graph.outgoing_edges(1).len(), 0);
        assert_eq!(graph.outgoing_edges(0)[0].strip_count, 14);
    }

    #[test]
    fn dual_profile_chunk_cache_evicts_lru_on_consumer_and_retains_on_workstation() {
        let mut consumer = DualProfileChunkCache::<u32>::with_capacity(HardwareProfile::Consumer16G, 2);
        let c0 = ChunkCoord { cx: 0, cz: 0 };
        let c1 = ChunkCoord { cx: 1, cz: 0 };
        let c2 = ChunkCoord { cx: 2, cz: 0 };
        consumer.insert(c0, 100);
        consumer.insert(c1, 200);
        // Touch c0 so c1 becomes least-recently-used
        assert_eq!(consumer.get(c0), Some(&100));
        consumer.insert(c2, 300);
        assert_eq!(consumer.len(), 2);
        assert_eq!(consumer.eviction_count(), 1);
        assert_eq!(consumer.get(c1), None);
        assert_eq!(consumer.get(c0), Some(&100));

        let plan = ThreadPoolPlan::for_logical_cpus(36);
        let mut ws = DualProfileChunkCache::<u32>::from_plan(&plan);
        for i in 0..100 {
            ws.insert(ChunkCoord { cx: i, cz: 0 }, i as u32);
        }
        assert_eq!(ws.len(), 100);
        assert_eq!(ws.eviction_count(), 0);
    }

    #[test]
    fn sim_lod_tiers_cover_all_distance_ranges() {
        assert_eq!(classify_sim_lod(50.0), SimLodTier::Tier0FullPhysics);
        assert_eq!(classify_sim_lod(260.0), SimLodTier::Tier1AgentSteer);
        assert_eq!(classify_sim_lod(900.0), SimLodTier::Tier2FlowGraph);
        assert_eq!(classify_sim_lod(3200.0), SimLodTier::Tier3StatisticalMacro);
    }

    #[test]
    fn a_star_routes_along_streets_and_respects_bike_alleys() {
        // 0 --(C3 bike alley, 20m)--> 2
        // 0 --(C1 street, 50m)--> 1 --(C1 street, 50m)--> 2
        let compiled = CompiledSaigonGraph {
            version: SCHEMA_VERSION,
            nodes: vec![
                GraphNode { id: 0, osm_node_id: 1, x: 0.0, y: 3.0, z: 0.0, has_traffic_signal: false },
                GraphNode { id: 1, osm_node_id: 2, x: 50.0, y: 3.0, z: 40.0, has_traffic_signal: false },
                GraphNode { id: 2, osm_node_id: 3, x: 20.0, y: 3.0, z: 0.0, has_traffic_signal: false },
            ],
            first_edge: vec![0, 2, 3, 4],
            edges: vec![
                GraphEdge { target_node: 2, osm_way_id: 1, road_class: 3, length_m: 20.0, width_m: 3.0, strip_count: 3, speed_limit_mps: 6.0, flags: edge_flags::THROUGH_ALLEY },
                GraphEdge { target_node: 1, osm_way_id: 2, road_class: 1, length_m: 64.0, width_m: 12.0, strip_count: 10, speed_limit_mps: 13.8, flags: 0 },
                GraphEdge { target_node: 2, osm_way_id: 3, road_class: 1, length_m: 50.0, width_m: 12.0, strip_count: 10, speed_limit_mps: 13.8, flags: 0 },
                GraphEdge { target_node: 1, osm_way_id: 4, road_class: 1, length_m: 50.0, width_m: 12.0, strip_count: 10, speed_limit_mps: 13.8, flags: 0 },
            ],
        };
        let graph = SaigonGraph::from_compiled(compiled);
        let bike_route = graph.shortest_path_a_star(0.0, 0.0, 20.0, 0.0, true);
        let car_route = graph.shortest_path_a_star(0.0, 0.0, 20.0, 0.0, false);
        assert!(bike_route.total_distance_m < car_route.total_distance_m);
        assert_eq!(bike_route.points_xz.len(), 4); // start, node 0, node 2, goal
        assert_eq!(car_route.points_xz.len(), 5); // start, node 0, node 1, node 2, goal
    }
}
