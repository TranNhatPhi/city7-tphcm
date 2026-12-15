//! `navicity-urban` — Phase 5, 7 & 9 Headless Urban Ecosystem Engine (Wave 4).
//!
//! Pure Layer 1 Rust simulation crate (zero `wgpu` / window dependencies):
//! 1. **Tropical Saigon Weather System:** Clear Sun, Humid Haze, Tropical Downpour, Heavy Monsoon,
//!    with realistic asphalt `road_wetness (0..1)` dynamics that slow traffic and trigger NPC shelter.
//! 2. **24-Hour Saigon Sidewalk Economy & 9.5M Digital Twin Population Model:** Tracks macro citizen
//!    states (`AtHome`, `Commuting`, `AtWork`, `SidewalkDining`, `ParkLeisure`) and opens/closes
//!    geolocated Saigon sidewalk stalls (morning cà phê/bánh mì, lunch, night street food).
//! 3. **Autonomous NPC Pedestrian Simulation:** 500–800 walking NPCs traversing real OSM sidewalks,
//!    alleys, and parks (`C4` walkways) with Utility AI rain-sheltering behavior.

use navicity_schema::CompiledSaigonGraph;
use serde::{Deserialize, Serialize};

/// Tropical weather mode selectable manually or driven by Saigon's afternoon rain cycle.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WeatherMode {
    Auto,
    Clear,
    Rain,
    Monsoon,
}

/// Live weather state broadcast to Three.js / Bevy weather shaders & traffic physics.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct WeatherState {
    pub mode: WeatherMode,
    /// `0.0` = dry sky, `0.6` = tropical shower, `1.0` = heavy Saigon monsoon.
    pub rain_intensity: f32,
    /// `0.0` = dry asphalt, `1.0` = mirror-wet puddles reflecting streetlights & headlights.
    pub road_wetness: f32,
    pub temperature_c: f32,
    pub humidity_pct: u8,
}

impl Default for WeatherState {
    fn default() -> Self {
        Self {
            mode: WeatherMode::Auto,
            rain_intensity: 0.0,
            road_wetness: 0.0,
            temperature_c: 31.5,
            humidity_pct: 74,
        }
    }
}

impl WeatherState {
    /// Advances tropical weather & road wetness smoothly over `dt_sec`.
    pub fn step(&mut self, dt_sec: f32, seconds_of_day: f64) {
        let hour = (seconds_of_day / 3600.0).rem_euclid(24.0) as f32;
        let target_rain = match self.mode {
            WeatherMode::Clear => 0.0,
            WeatherMode::Rain => 0.65,
            WeatherMode::Monsoon => 1.0,
            // Authentic Saigon afternoon tropical shower between 15:00 and 16:30!
            WeatherMode::Auto => {
                if (15.0..=16.5).contains(&hour) {
                    let peak = 1.0 - ((hour - 15.75).abs() / 0.75).min(1.0);
                    (peak * 0.92).clamp(0.0, 1.0)
                } else {
                    0.0
                }
            }
        };

        let rain_rate = 0.55 * dt_sec;
        self.rain_intensity += (target_rain - self.rain_intensity).clamp(-rain_rate, rain_rate);
        self.rain_intensity = self.rain_intensity.clamp(0.0, 1.0);

        // Asphalt gets wet quickly during rain, dries gradually under Saigon sun
        if self.rain_intensity > 0.05 {
            self.road_wetness = (self.road_wetness + self.rain_intensity * 0.35 * dt_sec).min(1.0);
        } else {
            let sun_dry = if (9.0..=16.0).contains(&hour) { 0.14 } else { 0.05 };
            self.road_wetness = (self.road_wetness - sun_dry * dt_sec).max(0.0);
        }

        // Diurnal Saigon temperature curve (26°C dawn -> 35°C midday, cooled by rain)
        let base_temp = 29.5 - 4.0 * ((hour - 14.0) * std::f32::consts::PI / 12.0).cos();
        self.temperature_c = (base_temp - self.rain_intensity * 4.5).clamp(23.5, 36.5);
        self.humidity_pct = (68.0 + self.rain_intensity * 28.0 + self.road_wetness * 4.0)
            .clamp(60.0, 99.0) as u8;
    }
}

/// Geolocated Saigon sidewalk vendor / street café stall ("Kinh tế vỉa hè").
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct SidewalkStall {
    pub id: u32,
    pub x: f64,
    pub z: f64,
    /// `0=Morning Coffee/Bánh mì (05:30-10:30)`, `1=Office Lunch (11:00-14:00)`,
    /// `2=Night Street Food / Quán nhậu (17:30-23:30)`
    pub shift: u8,
    pub is_open: bool,
}

/// Macro 24-hour Saigon population & sidewalk economy KPIs (Tier 3 Digital Twin).
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize)]
pub struct UrbanLifeMetrics {
    pub total_macro_citizens: u32,
    pub at_home: u32,
    pub commuting: u32,
    pub at_work_school: u32,
    pub sidewalk_dining: u32,
    pub park_leisure: u32,
    pub open_sidewalk_stalls: usize,
    pub active_pedestrians: usize,
    pub sheltering_npcs: usize,
    pub seated_scenario_npcs: usize,
}

/// GTA V-inspired District PopZone classification assigning realistic Ho Chi Minh City
/// NPC & street-life character composition to each area of the 8-district V2 map.
#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum SaigonPopZone {
    /// Bến Nghé – Nguyễn Huệ – Bitexco – Đồng Khởi (High Office + Áo Dài + Shipper)
    District1Financial = 0,
    /// Chợ Bến Thành – Lê Lợi – Phạm Ngũ Lão (High Vendors + Street Youth + Shipper)
    BenThanhMarket = 1,
    /// Chợ Lớn Q.5 – Ngã 6 Cộng Hòa – Q.10 (Traditional Vendors + Locals + Shippers)
    ChoLonCommercial = 2,
    /// Công viên Bờ sông Thủ Thiêm – Bến Bạch Đằng – Thảo Cầm Viên (Youth + Áo Dài Leisure)
    ThuThiemRiverside = 3,
    /// Bình Thạnh – Hàng Xanh – Phú Nhuận – Kênh Nhiêu Lộc (Students + Commuters + Shippers)
    BinhThanhCampus = 4,
}

/// Classifies any `WorldPos (x, z)` meter coordinate (origin = Chợ Bến Thành) into its TP.HCM PopZone.
pub fn classify_saigon_pop_zone(x: f64, z: f64) -> SaigonPopZone {
    if x < -1_100.0 {
        SaigonPopZone::ChoLonCommercial
    } else if x > 1_050.0 && z > -1_400.0 {
        SaigonPopZone::ThuThiemRiverside
    } else if z < -1_350.0 {
        SaigonPopZone::BinhThanhCampus
    } else if x > 220.0 && z > -1_150.0 && z < 350.0 {
        SaigonPopZone::District1Financial
    } else {
        SaigonPopZone::BenThanhMarket
    }
}

/// Selects a weighted Vietnamese NPC archetype matching the local `SaigonPopZone` PopGroup!
/// `0=OfficeWorker, 1=TechShipper, 2=NonLaVendor, 3=AoDai, 4=StreetYouth, 5=LocalResident`
fn archetype_for_pop_zone(zone: SaigonPopZone, id: u32) -> u8 {
    let bucket = (id.wrapping_mul(2654435761) >> 24) % 100;
    match zone {
        SaigonPopZone::District1Financial => match bucket {
            0..=41 => 0,  // 42% Q.1 Office workers
            42..=61 => 1, // 20% Tech Shippers
            62..=77 => 3, // 16% Áo Dài
            78..=91 => 4, // 14% Gen-Z street youth
            _ => 5,
        },
        SaigonPopZone::BenThanhMarket => match bucket {
            0..=27 => 2,  // 28% Nón Lá street vendors
            28..=51 => 1, // 24% Shippers
            52..=73 => 4, // 22% Street youth
            74..=87 => 3, // 14% Áo Dài
            _ => 0,
        },
        SaigonPopZone::ChoLonCommercial => match bucket {
            0..=35 => 2,  // 36% Chợ Lớn traditional vendors (Nón Lá)
            36..=63 => 5, // 28% Local residents
            64..=85 => 1, // 22% Delivery shippers
            _ => 4,
        },
        SaigonPopZone::ThuThiemRiverside => match bucket {
            0..=37 => 4,  // 38% Youth strolling riverside park
            38..=67 => 3, // 30% Áo Dài photo-walk
            68..=84 => 5, // 17% Residents
            _ => 0,
        },
        SaigonPopZone::BinhThanhCampus => match bucket {
            0..=33 => 4,  // 34% Students / Youth
            34..=59 => 1, // 26% Shippers
            60..=77 => 0, // 18% Office commuters
            78..=89 => 2, // 12% Vendors
            _ => 5,
        },
    }
}

/// NPC pedestrian activity driven by Utility AI + Scenario Points + time-of-day + rain.
#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum NpcActivity {
    Walking = 0,
    ParkStroll = 1,
    SidewalkDining = 2,
    ShelteringRain = 3,
    /// GTA V-style Scenario Point: Seated on Saigon sidewalk plastic stool drinking coffee / eating!
    ScenarioSeated = 4,
}

#[derive(Clone, Copy, Debug)]
struct NpcAgent {
    id: u32,
    from_node: u32,
    edge_idx: usize,
    dist_m: f32,
    speed_mps: f32,
    side_sign: f32,
    activity: NpcActivity,
    /// Optional index into `stalls` when seated at a sidewalk café Scenario Point
    scenario_stall_idx: Option<usize>,
    rng: u64,
}

/// Authentic Vietnamese / Saigon everyday street NPC archetypes + PopZone ID.
/// `0=OfficeWorker, 1=TechShipper, 2=NonLaVendor, 3=AoDai, 4=StreetYouth, 5=LocalResident`
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct PedestrianSnapshot {
    pub id: u32,
    pub x: f64,
    pub z: f64,
    pub yaw: f32,
    pub activity: u8,
    pub archetype: u8,
    pub zone_id: u8,
}

/// Combined Saigon Weather, Sidewalk Economy & Pedestrian NPC Simulator.
pub struct SaigonUrbanSim {
    graph: CompiledSaigonGraph,
    pub weather: WeatherState,
    stalls: Vec<SidewalkStall>,
    npcs: Vec<NpcAgent>,
    macro_population: u32,
}

impl SaigonUrbanSim {
    pub fn new(
        graph: CompiledSaigonGraph,
        target_npcs: usize,
        macro_population: u32,
        seed: u64,
    ) -> Self {
        let mut edge_from = vec![0u32; graph.edges.len()];
        for u in 0..graph.nodes.len() {
            let start = graph.first_edge[u] as usize;
            let end = graph.first_edge[u + 1] as usize;
            for item in edge_from.iter_mut().take(end).skip(start) {
                *item = u as u32;
            }
        }

        // Prefer C4 park walkways, C1 urban sidewalks, and C2/C3 alleys for pedestrians
        let walk_edges: Vec<usize> = graph
            .edges
            .iter()
            .enumerate()
            .filter(|(_, e)| e.road_class >= 1 && e.length_m >= 6.0)
            .map(|(idx, _)| idx)
            .collect();

        let mut rng = seed ^ 0xCAFE_BEEF_1234_5678;
        let next_u64 = |s: &mut u64| -> u64 {
            *s = s
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            *s
        };

        // 1. Spawn autonomous walking NPCs across sidewalks, alleys & parks
        let mut npcs = Vec::with_capacity(target_npcs);
        if !walk_edges.is_empty() {
            for i in 0..target_npcs {
                let r = next_u64(&mut rng);
                let edge_idx = walk_edges[(r as usize) % walk_edges.len()];
                let edge = graph.edges[edge_idx];
                let frac = ((next_u64(&mut rng) >> 40) as f32) / ((1_u32 << 24) as f32);
                let activity = if edge.road_class == 4 {
                    NpcActivity::ParkStroll
                } else {
                    NpcActivity::Walking
                };
                npcs.push(NpcAgent {
                    id: (i as u32) + 1,
                    from_node: edge_from[edge_idx],
                    edge_idx,
                    dist_m: frac * edge.length_m,
                    speed_mps: 1.15 + ((r >> 16) % 10) as f32 * 0.06,
                    side_sign: if (r & 1) == 0 { 1.0 } else { -1.0 },
                    activity,
                    scenario_stall_idx: None,
                    rng: next_u64(&mut rng),
                });
            }
        }

        // 2. Place up to 320 Saigon Sidewalk Economy stalls along C1 street sidewalks
        let c1_edges: Vec<usize> = graph
            .edges
            .iter()
            .enumerate()
            .filter(|(_, e)| e.road_class == 1 && e.length_m >= 25.0)
            .map(|(idx, _)| idx)
            .collect();
        let mut stalls = Vec::new();
        let max_stalls = 320.min(c1_edges.len());
        let stride = (c1_edges.len() / max_stalls.max(1)).max(1);
        for (k, &e_idx) in c1_edges.iter().step_by(stride).take(max_stalls).enumerate() {
            let edge = graph.edges[e_idx];
            let a = graph.nodes[edge_from[e_idx] as usize];
            let b = graph.nodes[edge.target_node as usize];
            let mx = (a.x + b.x) * 0.5;
            let mz = (a.z + b.z) * 0.5;
            let dx = b.x - a.x;
            let dz = b.z - a.z;
            let len = dx.hypot(dz).max(1.0);
            let side = if k.is_multiple_of(2) { 1.0 } else { -1.0 };
            let offset = f64::from(edge.width_m) * 0.52 + 1.4;
            stalls.push(SidewalkStall {
                id: (k as u32) + 1,
                x: mx + (-dz / len) * offset * side,
                z: mz + (dx / len) * offset * side,
                shift: (k % 3) as u8,
                is_open: false,
            });
        }

        // 3. Assign ~22% of NPCs as Sidewalk Café Scenario Point patrons (sit on plastic stools when stall is open & dry!)
        if !stalls.is_empty() {
            for (idx, npc) in npcs.iter_mut().enumerate() {
                if idx.is_multiple_of(5) {
                    npc.scenario_stall_idx = Some(idx % stalls.len());
                }
            }
        }

        Self {
            graph,
            weather: WeatherState::default(),
            stalls,
            npcs,
            macro_population,
        }
    }

    /// Advances weather, sidewalk stall open/close shifts, and NPC Utility AI movement.
    pub fn step(&mut self, dt_sec: f32, seconds_of_day: f64) {
        self.weather.step(dt_sec, seconds_of_day);
        if self.graph.edges.is_empty() || dt_sec <= 0.0 {
            return;
        }

        let hour = (seconds_of_day / 3600.0).rem_euclid(24.0);
        let heavy_rain = self.weather.rain_intensity > 0.45;

        // 1. Update Sidewalk Economy shifts (Morning coffee, Lunch, Night street food)
        for s in &mut self.stalls {
            let in_shift = match s.shift {
                0 => (5.5..=10.5).contains(&hour),  // Cà phê bệt & bánh mì sáng
                1 => (10.8..=14.2).contains(&hour), // Cơm trưa văn phòng
                _ => (17.2..=23.6).contains(&hour), // Quán ăn đêm / quán nhậu vỉa hè
            };
            // Heavy monsoon temporarily closes exposed sidewalk stalls (~75%)
            s.is_open = in_shift && (!heavy_rain || s.id.is_multiple_of(4));
        }

        // 2. Step NPC pedestrians with Utility AI reaction to rain & time-of-day
        for i in 0..self.npcs.len() {
            let mut npc = self.npcs[i];
            let edge = self.graph.edges[npc.edge_idx];

            // Utility AI + Scenario Point state evaluation
            let assigned_stall_open = npc
                .scenario_stall_idx
                .and_then(|si| self.stalls.get(si))
                .is_some_and(|s| s.is_open);

            if heavy_rain {
                npc.activity = NpcActivity::ShelteringRain;
            } else if assigned_stall_open {
                npc.activity = NpcActivity::ScenarioSeated;
            } else if edge.road_class == 4 {
                npc.activity = NpcActivity::ParkStroll;
            } else if ((6.0..=8.5).contains(&hour)
                || (11.5..=13.3).contains(&hour)
                || (18.5..=22.5).contains(&hour))
                && npc.id.is_multiple_of(5)
            {
                npc.activity = NpcActivity::SidewalkDining;
            } else {
                npc.activity = NpcActivity::Walking;
            }

            // NPCs seeking rain shelter hurry along sidewalk then pause under awnings;
            // ScenarioSeated NPCs stay seated on plastic stools sipping coffee
            let speed_mult = match npc.activity {
                NpcActivity::ShelteringRain => {
                    if npc.dist_m < 4.0 || edge.length_m - npc.dist_m < 4.0 {
                        0.05 // Sheltering under building awning
                    } else {
                        1.85 // Hurrying out of the rain!
                    }
                }
                NpcActivity::ScenarioSeated => 0.0,
                NpcActivity::SidewalkDining => 0.12,
                NpcActivity::ParkStroll => 0.85,
                NpcActivity::Walking => 1.0,
            };

            npc.dist_m += npc.speed_mps * speed_mult * dt_sec;

            if npc.dist_m >= edge.length_m {
                let target_node = edge.target_node;
                let start = self.graph.first_edge[target_node as usize] as usize;
                let end = self.graph.first_edge[target_node as usize + 1] as usize;
                let prev_from = npc.from_node;

                let mut chosen: Option<usize> = None;
                let mut count = 0usize;
                for (e_idx, &cand) in self.graph.edges.iter().enumerate().take(end).skip(start) {
                    if cand.road_class == 0 || cand.length_m < 1.0 {
                        continue; // Pedestrians avoid walking down middle of C0 highways
                    }
                    if cand.target_node == prev_from && (end - start) > 1 {
                        continue;
                    }
                    count += 1;
                    npc.rng = npc
                        .rng
                        .wrapping_mul(6364136223846793005)
                        .wrapping_add(1442695040888963407);
                    if (npc.rng as usize).is_multiple_of(count) {
                        chosen = Some(e_idx);
                    }
                }

                if let Some(next_idx) = chosen {
                    npc.from_node = target_node;
                    npc.edge_idx = next_idx;
                    npc.dist_m = 0.0;
                } else {
                    npc.dist_m = 0.0;
                }
            }

            self.npcs[i] = npc;
        }
    }

    /// Exports live pedestrian positions, open sidewalk stalls, and 9.5M macro city KPIs.
    pub fn snapshot(
        &self,
        seconds_of_day: f64,
    ) -> (Vec<PedestrianSnapshot>, Vec<SidewalkStall>, UrbanLifeMetrics) {
        let mut peds = Vec::with_capacity(self.npcs.len());
        let mut sheltering = 0usize;
        let mut seated_scenarios = 0usize;

        for npc in &self.npcs {
            let (x, z, yaw) = if npc.activity == NpcActivity::ScenarioSeated
                && let Some(st_idx) = npc.scenario_stall_idx
                && let Some(st) = self.stalls.get(st_idx)
            {
                seated_scenarios += 1;
                // Position seated patron neatly on one of the plastic stools around the sidewalk stall
                let angle = f64::from(npc.id % 6) * (std::f64::consts::TAU / 6.0);
                let sx = st.x + angle.cos() * 1.9;
                let sz = st.z + angle.sin() * 1.9;
                let face_stall = (st.x - sx).atan2(st.z - sz) as f32;
                (sx, sz, face_stall)
            } else {
                let edge = self.graph.edges[npc.edge_idx];
                let a = self.graph.nodes[npc.from_node as usize];
                let b = self.graph.nodes[edge.target_node as usize];
                let t = f64::from((npc.dist_m / edge.length_m.max(0.5)).clamp(0.0, 1.0));
                let dx = b.x - a.x;
                let dz = b.z - a.z;
                let len = dx.hypot(dz).max(1e-4);
                let sidewalk_offset = if edge.road_class == 4 {
                    f64::from(npc.side_sign) * 0.6
                } else {
                    f64::from(npc.side_sign) * (f64::from(edge.width_m) * 0.48 + 0.9)
                };
                (
                    a.x + dx * t + (-dz / len) * sidewalk_offset,
                    a.z + dz * t + (dx / len) * sidewalk_offset,
                    (dx / len).atan2(dz / len) as f32,
                )
            };

            if npc.activity == NpcActivity::ShelteringRain {
                sheltering += 1;
            }
            let zone = classify_saigon_pop_zone(x, z);
            let archetype = archetype_for_pop_zone(zone, npc.id);
            peds.push(PedestrianSnapshot {
                id: npc.id,
                x,
                z,
                yaw,
                activity: npc.activity as u8,
                archetype,
                zone_id: zone as u8,
            });
        }

        let open_stalls: Vec<SidewalkStall> =
            self.stalls.iter().copied().filter(|s| s.is_open).collect();

        // Compute deterministic 24-hour Saigon 9.5M Digital Twin population breakdown
        let hour = (seconds_of_day / 3600.0).rem_euclid(24.0) as f32;
        let rain = self.weather.rain_intensity;

        let (mut p_home, mut p_commute, p_work, mut p_dining, p_park) = if hour < 5.5 {
            (0.91, 0.02, 0.04, 0.02, 0.01)
        } else if hour < 8.5 {
            (0.32, 0.28, 0.20, 0.14, 0.06) // Morning coffee & commute wave
        } else if hour < 11.5 {
            (0.24, 0.11, 0.56, 0.06, 0.03)
        } else if hour < 13.5 {
            (0.25, 0.10, 0.42, 0.20, 0.03) // Office lunch peak
        } else if hour < 16.8 {
            (0.24, 0.12, 0.54, 0.06, 0.04)
        } else if hour < 19.3 {
            (0.26, 0.34, 0.18, 0.15, 0.07) // 17:30 Saigon rush hour!
        } else if hour < 22.5 {
            (0.56, 0.08, 0.08, 0.21, 0.07) // Vibrant Saigon night street food
        } else {
            (0.84, 0.03, 0.05, 0.06, 0.02)
        };

        // Tropical rain reduces outdoor sidewalk dining & parks, shifting citizens indoors
        let rain_shift = rain * 0.65;
        let dining_drop = p_dining * rain_shift;
        let park_drop = p_park * rain_shift * 1.1;
        p_dining -= dining_drop;
        p_home += dining_drop * 0.6 + park_drop;
        p_commute += dining_drop * 0.4;

        let pop = self.macro_population as f32;
        let at_home = (pop * p_home) as u32;
        let commuting = (pop * p_commute) as u32;
        let at_work_school = (pop * p_work) as u32;
        let sidewalk_dining = (pop * p_dining) as u32;
        let park_leisure = self
            .macro_population
            .saturating_sub(at_home + commuting + at_work_school + sidewalk_dining);

        let metrics = UrbanLifeMetrics {
            total_macro_citizens: self.macro_population,
            at_home,
            commuting,
            at_work_school,
            sidewalk_dining,
            park_leisure,
            open_sidewalk_stalls: open_stalls.len(),
            active_pedestrians: peds.len(),
            sheltering_npcs: sheltering,
            seated_scenario_npcs: seated_scenarios,
        };

        (peds, open_stalls, metrics)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tropical_rain_wets_roads_and_cools_temperature() {
        let mut w = WeatherState {
            mode: WeatherMode::Monsoon,
            ..Default::default()
        };
        let initial_temp = w.temperature_c;
        for _ in 0..80 {
            w.step(0.1, 13.0 * 3600.0);
        }
        assert!(w.rain_intensity > 0.9);
        assert!(w.road_wetness > 0.8);
        assert!(w.temperature_c < initial_temp);
    }

    #[test]
    fn pop_zones_classify_saigon_districts_distinctly() {
        assert_eq!(
            classify_saigon_pop_zone(500.0, -200.0),
            SaigonPopZone::District1Financial
        );
        assert_eq!(
            classify_saigon_pop_zone(-3200.0, 800.0),
            SaigonPopZone::ChoLonCommercial
        );
        assert_eq!(
            classify_saigon_pop_zone(1800.0, -200.0),
            SaigonPopZone::ThuThiemRiverside
        );
        assert_eq!(
            classify_saigon_pop_zone(1200.0, -2800.0),
            SaigonPopZone::BinhThanhCampus
        );
    }
}
