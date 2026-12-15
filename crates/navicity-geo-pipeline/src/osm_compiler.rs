//! Real OpenStreetMap -> NaviCity Compiler (`V1a` / `V1b` TP.HCM — Phase 2/3/4).
//!
//! Ingests Overpass JSON extracts, projects every node via exact WGS84 -> UTM Zone 48N
//! (`SAIGON_DATUM`), and outputs:
//! 1. CSR multimodal `CompiledSaigonGraph` (`saigon.ncgraph`, `rkyv + LZ4`)
//! 2. `256m x 256m` spatial `ChunkPayload` files (`chunks/{cx}_{cz}.ncchunk`, `rkyv + LZ4`)
//! 3. `city_export.json` containing real extruded building footprints, real 5-class roads/alleys,
//!    real traffic signal junctions, real parks/green zones, tropical trees, and Saigon waterways.

use std::{
    collections::{BTreeMap, HashMap},
    fs,
    path::Path,
};

use navicity_core::{
    ChunkCoord, GeoCoord, NavicityError, NavicityResult, RoadClass, SaigonBuildingArchetype,
    WorldPos,
    coords::{CHUNK_SIZE_M, SAIGON_DATUM_LAT_DEG, SAIGON_DATUM_LON_DEG},
};
use navicity_schema::{
    BuildingRecord, ChunkPayload, CompiledSaigonGraph, GraphEdge, GraphNode, SCHEMA_VERSION,
    edge_flags, encode_chunk, encode_graph,
};
use osmpbf::{Element, ElementReader};
use serde::{Deserialize, Serialize};

use crate::{classify_saigon_road, geo_to_world};

#[derive(Debug, Deserialize)]
struct OverpassDocument {
    elements: Vec<OverpassElement>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum OverpassElement {
    Node {
        id: u64,
        lat: f64,
        lon: f64,
        #[serde(default)]
        tags: HashMap<String, String>,
    },
    Way {
        id: u64,
        #[serde(default)]
        nodes: Vec<u64>,
        #[serde(default)]
        tags: HashMap<String, String>,
    },
    #[serde(other)]
    Other,
}

/// Real projected street / Saigon alley polyline for rendering & traffic simulation.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CompiledRoadPolyline {
    pub id: String,
    pub osm_way_id: u64,
    pub name: String,
    pub road_class: RoadClass,
    pub width_m: f32,
    pub strip_count: u8,
    pub is_bridge: bool,
    pub is_oneway: bool,
    pub is_through_alley: bool,
    pub points_xz: Vec<[f64; 2]>,
}

/// Real projected OpenStreetMap building footprint polygon ready for 3D prism extrusion.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CompiledBuildingFootprint {
    pub osm_id: u64,
    pub name: Option<String>,
    pub archetype: SaigonBuildingArchetype,
    pub height_m: f32,
    pub levels: u8,
    pub area_m2: f32,
    pub centroid_xz: [f64; 2],
    pub color_hex: String,
    pub roof_hex: String,
    /// Closed outer ring `(x, z)` in `WorldPos` meters from Ben Thanh `(0, 0)`.
    pub ring_xz: Vec<[f64; 2]>,
}

/// Projected water polygon (Saigon River, Nhieu Loc - Thi Nghe canal, Ben Nghe canal, ponds).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CompiledWaterPolygon {
    pub name: String,
    pub points_xz: Vec<[f64; 2]>,
}

/// Projected urban park / green zone polygon (Tao Dan, 23/9, 30/4, Bach Dang, Zoo, Vinhomes).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CompiledParkPolygon {
    pub name: String,
    pub points_xz: Vec<[f64; 2]>,
}

/// Tropical tree placement (real OSM `natural=tree` + boulevard / park canopy fill).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CompiledTreePoint {
    pub x: f32,
    pub z: f32,
    pub height_m: f32,
    pub crown_radius_m: f32,
}

/// Traffic signal junction extracted from OSM `highway=traffic_signals`.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CompiledTrafficSignal {
    pub graph_node_id: u32,
    pub osm_node_id: u64,
    pub x: f64,
    pub z: f64,
    /// Alternating phase offset group (`0` or `1`) for green-wave coordination.
    pub phase_group: u8,
}

/// Summary metrics produced by the map validation stage (`DATA_SOURCES.md`).
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct CompilationReport {
    pub raw_osm_nodes: usize,
    pub raw_osm_ways: usize,
    pub graph_nodes: usize,
    pub intersections: usize,
    pub traffic_signals: usize,
    pub directed_graph_edges: usize,
    pub road_polylines: usize,
    pub c0_arterial_segments: usize,
    pub c1_street_segments: usize,
    pub c2_car_alley_segments: usize,
    pub c3_bike_alley_segments: usize,
    pub c4_micro_alley_segments: usize,
    pub through_alley_segments: usize,
    pub buildings_extracted: usize,
    pub buildings_with_explicit_height: usize,
    pub water_polygons: usize,
    pub park_polygons: usize,
    pub tropical_trees: usize,
    pub compiled_chunks: usize,
    pub ncgraph_bytes: usize,
    pub total_ncchunk_bytes: usize,
}

/// Combined compiled export readable by `navicity-server`, `navicity-web`, and `navicity-game`.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CompiledCityExport {
    pub source: String,
    pub datum_lat: f64,
    pub datum_lon: f64,
    pub chunk_size_m: f64,
    pub report: CompilationReport,
    pub roads: Vec<CompiledRoadPolyline>,
    pub buildings: Vec<CompiledBuildingFootprint>,
    pub waterways: Vec<CompiledWaterPolygon>,
    #[serde(default)]
    pub parks: Vec<CompiledParkPolygon>,
    #[serde(default)]
    pub trees: Vec<CompiledTreePoint>,
    #[serde(default)]
    pub traffic_signals: Vec<CompiledTrafficSignal>,
}

fn parse_metric_tag(raw: &str) -> Option<f32> {
    let cleaned = raw
        .trim()
        .trim_end_matches("meters")
        .trim_end_matches("meter")
        .trim_end_matches('m')
        .trim();
    let val = cleaned.parse::<f32>().ok()?;
    if val.is_finite() && val > 0.3 && val < 600.0 {
        Some(val)
    } else {
        None
    }
}

fn deterministic_unit_f32(osm_id: u64, salt: u64) -> f32 {
    let mut x = osm_id ^ salt.wrapping_mul(0x9E37_79B9_7F4A_7C15);
    x = (x ^ (x >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    x ^= x >> 31;
    ((x >> 40) as f32) / ((1_u32 << 24) as f32)
}

fn polygon_area_m2(ring: &[[f64; 2]]) -> f64 {
    if ring.len() < 3 {
        return 0.0;
    }
    let mut sum = 0.0;
    for i in 0..ring.len() {
        let [x0, z0] = ring[i];
        let [x1, z1] = ring[(i + 1) % ring.len()];
        sum += x0 * z1 - x1 * z0;
    }
    (sum * 0.5).abs()
}

fn polygon_centroid(ring: &[[f64; 2]]) -> [f64; 2] {
    if ring.is_empty() {
        return [0.0, 0.0];
    }
    let n = ring.len() as f64;
    let (mut sx, mut sz) = (0.0, 0.0);
    for &[x, z] in ring {
        sx += x;
        sz += z;
    }
    [sx / n, sz / n]
}

fn classify_building(
    osm_id: u64,
    area_m2: f32,
    tags: &HashMap<String, String>,
) -> (SaigonBuildingArchetype, f32, u8, bool, String, String) {
    let btype = tags.get("building").map(String::as_str).unwrap_or("yes");
    let amenity = tags.get("amenity").map(String::as_str);

    let explicit_height = tags.get("height").and_then(|v| parse_metric_tag(v));
    let explicit_levels = tags
        .get("building:levels")
        .and_then(|v| v.trim().parse::<f32>().ok())
        .filter(|l| (1.0..=100.0).contains(l));

    let r = deterministic_unit_f32(osm_id, 17);
    let r2 = deterministic_unit_f32(osm_id, 53);

    let (height_m, levels, has_explicit) = if let Some(h) = explicit_height {
        let lv = explicit_levels
            .map(|l| l.round() as u8)
            .unwrap_or_else(|| ((h - 3.8).max(0.0) / 3.3).round() as u8 + 1);
        (h.clamp(3.0, 480.0), lv.max(1), true)
    } else if let Some(lv) = explicit_levels {
        let h = 3.8 + (lv - 1.0) * 3.3;
        (h.clamp(3.5, 480.0), lv.round().clamp(1.0, 100.0) as u8, true)
    } else if matches!(btype, "cathedral" | "church" | "temple" | "pagoda" | "civic")
        || matches!(amenity, Some("place_of_worship" | "townhall" | "theatre"))
    {
        (16.0 + r * 14.0, 4, false)
    } else if area_m2 < 65.0 {
        let lv = 2 + (r * 2.5) as u8;
        (3.6 + (f32::from(lv) - 1.0) * 3.1, lv, false)
    } else if area_m2 < 240.0 {
        let lv = 3 + (r * 3.8) as u8;
        (3.8 + (f32::from(lv) - 1.0) * 3.3, lv, false)
    } else if area_m2 < 700.0 {
        let lv = 4 + (r * 6.0) as u8;
        (4.0 + (f32::from(lv) - 1.0) * 3.4, lv, false)
    } else if matches!(btype, "commercial" | "office" | "hotel" | "apartments") || r2 > 0.45 {
        let lv = 8 + (r * 16.0) as u8;
        (4.5 + (f32::from(lv) - 1.0) * 3.5, lv, false)
    } else {
        let lv = 3 + (r * 3.0) as u8;
        (4.0 + (f32::from(lv) - 1.0) * 3.4, lv, false)
    };

    let archetype = if matches!(btype, "cathedral" | "church" | "temple" | "pagoda")
        || matches!(amenity, Some("theatre" | "townhall" | "marketplace"))
    {
        SaigonBuildingArchetype::MarketAndCivic
    } else if height_m >= 38.0 || matches!(btype, "office" | "hotel") && height_m >= 26.0 {
        SaigonBuildingArchetype::ModernTower
    } else if matches!(btype, "apartments") && height_m < 38.0 {
        SaigonBuildingArchetype::OldApartmentBlock
    } else if matches!(btype, "villa" | "detached")
        || (area_m2 > 220.0 && area_m2 < 650.0 && height_m <= 12.0)
    {
        SaigonBuildingArchetype::ColonialVilla
    } else if area_m2 < 65.0 {
        SaigonBuildingArchetype::AlleyHouse
    } else {
        SaigonBuildingArchetype::ShophouseTube
    };

    // Authentic Saigon facade & rooftop palettes ("mái tôn xanh/đỏ", "mái ngói", concrete slab)
    let (color_hex, roof_hex) = match archetype {
        SaigonBuildingArchetype::ModernTower => {
            const GLASS: [&str; 4] = ["#589ec2", "#67b7dc", "#4e86ad", "#7aa8c7"];
            (GLASS[(osm_id as usize) % GLASS.len()], "#334155")
        }
        SaigonBuildingArchetype::ColonialVilla => {
            const COLONIAL: [&str; 3] = ["#efe1c6", "#f2dca4", "#e8cf9b"];
            (COLONIAL[(osm_id as usize) % COLONIAL.len()], "#b8553b") // Clay tile "mái ngói"
        }
        SaigonBuildingArchetype::MarketAndCivic => ("#e5c17e", "#a94a36"),
        SaigonBuildingArchetype::OldApartmentBlock => ("#c9c4b8", "#64748b"),
        SaigonBuildingArchetype::AlleyHouse => {
            const ALLEY: [&str; 5] = ["#d5d0c5", "#cad6d0", "#dcc7bb", "#ccd2dc", "#ded7bf"];
            const TON_ROOF: [&str; 4] = ["#2e6f95", "#9b3d35", "#357a5c", "#7c8794"];
            (
                ALLEY[(osm_id as usize) % ALLEY.len()],
                TON_ROOF[(osm_id as usize) % TON_ROOF.len()], // Corrugated metal "mái tôn"
            )
        }
        SaigonBuildingArchetype::ShophouseTube | SaigonBuildingArchetype::HeroLandmark => {
            const SHOP: [&str; 6] = [
                "#e2d9c8", "#d4e0da", "#e8cfc0", "#d3dae6", "#ebe1be", "#d8ccc4",
            ];
            const SHOP_ROOF: [&str; 4] = ["#8b4338", "#3b6e8c", "#6c757d", "#477a66"];
            (
                SHOP[(osm_id as usize) % SHOP.len()],
                SHOP_ROOF[(osm_id as usize) % SHOP_ROOF.len()],
            )
        }
    };

    (
        archetype,
        height_m,
        levels,
        has_explicit,
        color_hex.to_string(),
        roof_hex.to_string(),
    )
}

fn point_in_polygon(px: f64, pz: f64, ring: &[[f64; 2]]) -> bool {
    let mut inside = false;
    let n = ring.len();
    let mut j = n.saturating_sub(1);
    for i in 0..n {
        let [xi, zi] = ring[i];
        let [xj, zj] = ring[j];
        let intersect =
            ((zi > pz) != (zj > pz)) && (px < (xj - xi) * (pz - zi) / (zj - zi + 1e-12) + xi);
        if intersect {
            inside = !inside;
        }
        j = i;
    }
    inside
}

/// Geographic WGS84 bounding box for slicing `.osm.pbf` extracts (`V1a`, `V1b`, or full HCMC).
#[derive(Clone, Copy, Debug)]
pub struct GeoBBox {
    pub min_lat: f64,
    pub min_lon: f64,
    pub max_lat: f64,
    pub max_lon: f64,
}

impl GeoBBox {
    /// V1a: Ben Nghe - Ben Thanh - Ba Son Bridge (`~6.25 km²`).
    pub const V1A_BEN_NGHE: Self = Self {
        min_lat: 10.7615,
        min_lon: 106.6880,
        max_lat: 10.7845,
        max_lon: 106.7120,
    };

    /// V1b: District 1 + District 3 + Binh Thanh (`~28 km²`, Nhieu Loc Canal, Hang Xanh, Thanh Da, Landmark 81).
    pub const V1B_CENTRAL_CORE: Self = Self {
        min_lat: 10.7550,
        min_lon: 106.6700,
        max_lat: 10.8220,
        max_lon: 106.7320,
    };

    /// V2: Greater Central Ho Chi Minh City (`~93 km²`):
    /// Q.1 + Q.3 + Bình Thạnh + Q.4 + Q.5 (Chợ Lớn) + Q.10 + Phú Nhuận + Thủ Thiêm.
    pub const V2_GREATER_CENTRAL: Self = Self {
        min_lat: 10.7420,
        min_lon: 106.6480,
        max_lat: 10.8250,
        max_lon: 106.7420,
    };

    #[inline]
    pub fn contains(&self, lat: f64, lon: f64) -> bool {
        (self.min_lat..=self.max_lat).contains(&lat) && (self.min_lon..=self.max_lon).contains(&lon)
    }
}

/// Compiles a Geofabrik `.osm.pbf` binary file clipped to `bbox` into `.ncgraph`, `.ncchunk`,
/// and `city_export.json` (2-pass streaming — handles full `vietnam-latest.osm.pbf` in seconds).
pub fn compile_osm_pbf(
    pbf_path: &Path,
    bbox: GeoBBox,
    out_dir: &Path,
    label: &str,
) -> NavicityResult<CompilationReport> {
    // Pad node clip box slightly so boundary buildings & roads don't lose corner vertices
    let padded = GeoBBox {
        min_lat: bbox.min_lat - 0.002,
        min_lon: bbox.min_lon - 0.002,
        max_lat: bbox.max_lat + 0.002,
        max_lon: bbox.max_lon + 0.002,
    };

    let mut report = CompilationReport::default();
    let mut node_pos: HashMap<u64, WorldPos> = HashMap::new();
    let mut signal_nodes: HashMap<u64, bool> = HashMap::new();
    let mut trees: Vec<CompiledTreePoint> = Vec::new();
    let mut raw_ways: Vec<(u64, Vec<u64>, HashMap<String, String>)> = Vec::new();

    // Pass 1: Extract nodes strictly inside padded HCMC bbox
    let reader1 = ElementReader::from_path(pbf_path)
        .map_err(|e| NavicityError::InvalidSchema(format!("PBF open error: {e}")))?;
    reader1
        .for_each(|el| match el {
            Element::DenseNode(n) => {
                let lat = n.lat();
                let lon = n.lon();
                if !padded.contains(lat, lon) {
                    return;
                }
                report.raw_osm_nodes += 1;
                let id = n.id() as u64;
                if let Ok(wp) = geo_to_world(GeoCoord::new(lat, lon), 3.5) {
                    node_pos.insert(id, wp);
                    for (k, v) in n.tags() {
                        if k == "highway" && v == "traffic_signals" {
                            signal_nodes.insert(id, true);
                        } else if k == "natural" && v == "tree" && trees.len() < 12_000 {
                            let r = deterministic_unit_f32(id, 91);
                            trees.push(CompiledTreePoint {
                                x: wp.x as f32,
                                z: wp.z as f32,
                                height_m: 8.5 + r * 7.5,
                                crown_radius_m: 3.6 + r * 2.8,
                            });
                        }
                    }
                }
            }
            Element::Node(n) => {
                let lat = n.lat();
                let lon = n.lon();
                if !padded.contains(lat, lon) {
                    return;
                }
                report.raw_osm_nodes += 1;
                let id = n.id() as u64;
                if let Ok(wp) = geo_to_world(GeoCoord::new(lat, lon), 3.5) {
                    node_pos.insert(id, wp);
                    for (k, v) in n.tags() {
                        if k == "highway" && v == "traffic_signals" {
                            signal_nodes.insert(id, true);
                        } else if k == "natural" && v == "tree" && trees.len() < 12_000 {
                            let r = deterministic_unit_f32(id, 91);
                            trees.push(CompiledTreePoint {
                                x: wp.x as f32,
                                z: wp.z as f32,
                                height_m: 8.5 + r * 7.5,
                                crown_radius_m: 3.6 + r * 2.8,
                            });
                        }
                    }
                }
            }
            _ => {}
        })
        .map_err(|e| NavicityError::InvalidSchema(format!("PBF pass 1 error: {e}")))?;

    // Pass 2: Extract ways whose vertices fall inside our clipped HCMC node index
    let reader2 = ElementReader::from_path(pbf_path)
        .map_err(|e| NavicityError::InvalidSchema(format!("PBF reopen error: {e}")))?;
    reader2
        .for_each(|el| {
            if let Element::Way(w) = el {
                let mut refs_iter = w.refs();
                let Some(first_ref) = refs_iter.next() else {
                    return;
                };
                if !node_pos.contains_key(&(first_ref as u64)) {
                    return;
                }
                let mut is_interesting = false;
                for (k, v) in w.tags() {
                    if k == "highway"
                        || k == "building"
                        || (k == "natural" && v == "water")
                        || (k == "waterway" && matches!(v, "riverbank" | "canal" | "river"))
                        || (k == "leisure" && matches!(v, "park" | "garden"))
                        || (k == "landuse" && matches!(v, "grass" | "recreation_ground" | "forest"))
                    {
                        is_interesting = true;
                        break;
                    }
                }
                if !is_interesting {
                    return;
                }
                let mut nodes = Vec::with_capacity(16);
                nodes.push(first_ref as u64);
                for r in refs_iter {
                    nodes.push(r as u64);
                }
                let tags: HashMap<String, String> = w
                    .tags()
                    .map(|(k, v)| (k.to_string(), v.to_string()))
                    .collect();
                report.raw_osm_ways += 1;
                raw_ways.push((w.id() as u64, nodes, tags));
            }
        })
        .map_err(|e| NavicityError::InvalidSchema(format!("PBF pass 2 error: {e}")))?;

    compile_extracted_elements(report, node_pos, signal_nodes, trees, raw_ways, out_dir, label)
}

/// Compiles a raw Overpass JSON extract of Ho Chi Minh City into:
/// - `out_dir/saigon.ncgraph` (`rkyv + LZ4`)
/// - `out_dir/chunks/{cx}_{cz}.ncchunk` (`rkyv + LZ4`)
/// - `out_dir/city_export.json` (real footprints, roads, parks, trees, signals, waterways)
/// - `out_dir/ATTRIBUTION.txt` (ODbL compliance)
pub fn compile_overpass_json(
    input_path: &Path,
    out_dir: &Path,
    label: &str,
) -> NavicityResult<CompilationReport> {
    let text = fs::read_to_string(input_path)?;
    let doc: OverpassDocument = serde_json::from_str(&text)
        .map_err(|e| NavicityError::InvalidSchema(format!("Overpass JSON parse error: {e}")))?;

    let mut report = CompilationReport::default();
    let mut node_pos: HashMap<u64, WorldPos> = HashMap::new();
    let mut signal_nodes: HashMap<u64, bool> = HashMap::new();
    let mut trees: Vec<CompiledTreePoint> = Vec::new();
    let mut raw_ways: Vec<(u64, Vec<u64>, HashMap<String, String>)> = Vec::new();

    for el in doc.elements {
        match el {
            OverpassElement::Node { id, lat, lon, tags } => {
                report.raw_osm_nodes += 1;
                if let Ok(wp) = geo_to_world(GeoCoord::new(lat, lon), 3.5) {
                    node_pos.insert(id, wp);
                    if tags.get("highway").map(String::as_str) == Some("traffic_signals") {
                        signal_nodes.insert(id, true);
                    }
                    if tags.get("natural").map(String::as_str) == Some("tree") {
                        let r = deterministic_unit_f32(id, 91);
                        trees.push(CompiledTreePoint {
                            x: wp.x as f32,
                            z: wp.z as f32,
                            height_m: 8.5 + r * 7.5,
                            crown_radius_m: 3.6 + r * 2.8,
                        });
                    }
                }
            }
            OverpassElement::Way { id, nodes, tags } => {
                report.raw_osm_ways += 1;
                raw_ways.push((id, nodes, tags));
            }
            OverpassElement::Other => {}
        }
    }

    compile_extracted_elements(report, node_pos, signal_nodes, trees, raw_ways, out_dir, label)
}

type RawOsmWay = (u64, Vec<u64>, HashMap<String, String>);

fn compile_extracted_elements(
    mut report: CompilationReport,
    node_pos: HashMap<u64, WorldPos>,
    signal_nodes: HashMap<u64, bool>,
    mut trees: Vec<CompiledTreePoint>,
    raw_ways: Vec<RawOsmWay>,
    out_dir: &Path,
    label: &str,
) -> NavicityResult<CompilationReport> {

    // 2. Filter road/alley ways & count node degrees for intersection detection
    type ClassifiedWay = (u64, Vec<u64>, HashMap<String, String>, RoadClass);
    let mut road_ways: Vec<ClassifiedWay> = Vec::new();
    let mut node_degree: HashMap<u64, u32> = HashMap::new();

    for (way_id, nodes, tags) in &raw_ways {
        let Some(highway) = tags.get("highway").map(String::as_str) else {
            continue;
        };
        if matches!(
            highway,
            "proposed"
                | "construction"
                | "bus_stop"
                | "platform"
                | "elevator"
                | "corridor"
                | "steps"
        ) || nodes.len() < 2
        {
            continue;
        }
        let width_tag = tags.get("width").and_then(|v| parse_metric_tag(v));
        let lanes_width = tags
            .get("lanes")
            .and_then(|v| v.trim().parse::<f32>().ok())
            .filter(|l| (1.0..=16.0).contains(l))
            .map(|l| l * 3.2);
        // Park footpaths (`footway`/`path`/`pedestrian`) remain strictly pedestrian (`C4MicroAlley`)
        // unless OSM explicitly tags `motorcycle=yes`, keeping motorbikes off Công viên 23/9 paths!
        let moto_allowed = if matches!(highway, "footway" | "path" | "pedestrian") {
            tags.get("motorcycle").map(String::as_str) == Some("yes")
        } else {
            tags.get("motorcycle").map(String::as_str) != Some("no")
        };

        let rc = classify_saigon_road(
            highway,
            tags.get("service").map(String::as_str),
            tags.get("name").map(String::as_str),
            width_tag.or(lanes_width),
            moto_allowed,
        );

        for &nid in nodes {
            if node_pos.contains_key(&nid) {
                *node_degree.entry(nid).or_insert(0) += 1;
            }
        }
        road_ways.push((*way_id, nodes.clone(), tags.clone(), rc));
    }

    // 3. Build CSR Graph Nodes & Directed Edges + Road Polylines
    let mut osm_to_graph_node: HashMap<u64, u32> = HashMap::new();
    let mut graph_nodes: Vec<GraphNode> = Vec::new();
    let mut adj: Vec<Vec<GraphEdge>> = Vec::new();
    let mut road_polylines: Vec<CompiledRoadPolyline> = Vec::new();

    let get_or_insert_node = |osm_nid: u64,
                              node_pos: &HashMap<u64, WorldPos>,
                              signal_nodes: &HashMap<u64, bool>,
                              osm_to_graph_node: &mut HashMap<u64, u32>,
                              graph_nodes: &mut Vec<GraphNode>,
                              adj: &mut Vec<Vec<GraphEdge>>|
     -> Option<u32> {
        if let Some(&id) = osm_to_graph_node.get(&osm_nid) {
            return Some(id);
        }
        let wp = *node_pos.get(&osm_nid)?;
        let id = graph_nodes.len() as u32;
        graph_nodes.push(GraphNode {
            id,
            osm_node_id: osm_nid,
            x: wp.x,
            y: wp.y,
            z: wp.z,
            has_traffic_signal: signal_nodes.contains_key(&osm_nid),
        });
        adj.push(Vec::new());
        osm_to_graph_node.insert(osm_nid, id);
        Some(id)
    };

    for (way_id, nodes, tags, rc) in &road_ways {
        let valid_nodes: Vec<u64> = nodes
            .iter()
            .copied()
            .filter(|nid| node_pos.contains_key(nid))
            .collect();
        if valid_nodes.len() < 2 {
            continue;
        }

        let explicit_w = tags.get("width").and_then(|v| parse_metric_tag(v));
        let lanes_w = tags
            .get("lanes")
            .and_then(|v| v.trim().parse::<f32>().ok())
            .filter(|l| (1.0..=16.0).contains(l))
            .map(|l| l * 3.2);
        let width_m = explicit_w
            .or(lanes_w)
            .unwrap_or_else(|| rc.default_width_m());
        let strip_count = RoadClass::compute_strip_count(width_m);
        let speed_mps = rc.default_speed_limit_mps();

        let is_oneway = matches!(
            tags.get("oneway").map(String::as_str),
            Some("yes" | "1" | "true")
        ) || tags.get("junction").map(String::as_str) == Some("roundabout");
        let is_bridge = matches!(
            tags.get("bridge").map(String::as_str),
            Some("yes" | "viaduct" | "cable_stayed")
        );
        let is_tunnel = tags.get("tunnel").map(String::as_str) == Some("yes");
        let has_sidewalk = matches!(rc, RoadClass::C0Arterial | RoadClass::C1UrbanStreet);

        let start_deg = node_degree.get(&valid_nodes[0]).copied().unwrap_or(1);
        let end_deg = node_degree
            .get(valid_nodes.last().unwrap_or(&valid_nodes[0]))
            .copied()
            .unwrap_or(1);
        let is_through_alley = matches!(rc, RoadClass::C2CarAlley | RoadClass::C3BikeAlley)
            && start_deg >= 2
            && end_deg >= 2;

        let mut flags: u16 = 0;
        if is_through_alley {
            flags |= edge_flags::THROUGH_ALLEY;
        }
        if is_bridge {
            flags |= edge_flags::BRIDGE;
        }
        if is_tunnel {
            flags |= edge_flags::TUNNEL;
        }
        if has_sidewalk {
            flags |= edge_flags::HAS_SIDEWALK;
        }
        if is_oneway {
            flags |= edge_flags::ONEWAY;
        }

        let mut seg_start_idx = 0usize;
        for idx in 1..valid_nodes.len() {
            let nid = valid_nodes[idx];
            let is_split = idx + 1 == valid_nodes.len()
                || node_degree.get(&nid).copied().unwrap_or(0) >= 2
                || signal_nodes.contains_key(&nid);

            if is_split {
                let slice = &valid_nodes[seg_start_idx..=idx];
                let mut length_m = 0.0_f64;
                for pair in slice.windows(2) {
                    if let (Some(a), Some(b)) = (node_pos.get(&pair[0]), node_pos.get(&pair[1])) {
                        length_m += (b.x - a.x).hypot(b.z - a.z);
                    }
                }
                if length_m >= 1.0
                    && let (Some(u), Some(v)) = (
                        get_or_insert_node(
                            slice[0],
                            &node_pos,
                            &signal_nodes,
                            &mut osm_to_graph_node,
                            &mut graph_nodes,
                            &mut adj,
                        ),
                        get_or_insert_node(
                            slice[slice.len() - 1],
                            &node_pos,
                            &signal_nodes,
                            &mut osm_to_graph_node,
                            &mut graph_nodes,
                            &mut adj,
                        ),
                    )
                {
                    let edge_fwd = GraphEdge {
                        target_node: v,
                        osm_way_id: *way_id,
                        road_class: *rc as u8,
                        length_m: length_m as f32,
                        width_m,
                        strip_count,
                        speed_limit_mps: speed_mps,
                        flags,
                    };
                    adj[u as usize].push(edge_fwd);
                    if !is_oneway {
                        let mut edge_rev = edge_fwd;
                        edge_rev.target_node = u;
                        adj[v as usize].push(edge_rev);
                    }
                }
                seg_start_idx = idx;
            }
        }

        let points_xz: Vec<[f64; 2]> = valid_nodes
            .iter()
            .filter_map(|nid| node_pos.get(nid).map(|wp| [wp.x, wp.z]))
            .collect();
        if points_xz.len() >= 2 {
            match rc {
                RoadClass::C0Arterial => report.c0_arterial_segments += 1,
                RoadClass::C1UrbanStreet => report.c1_street_segments += 1,
                RoadClass::C2CarAlley => report.c2_car_alley_segments += 1,
                RoadClass::C3BikeAlley => report.c3_bike_alley_segments += 1,
                RoadClass::C4MicroAlley => report.c4_micro_alley_segments += 1,
            }
            if is_through_alley {
                report.through_alley_segments += 1;
            }
            let name = tags
                .get("name")
                .cloned()
                .unwrap_or_else(|| format!("{:?} #{way_id}", rc));
            road_polylines.push(CompiledRoadPolyline {
                id: format!("way-{way_id}"),
                osm_way_id: *way_id,
                name,
                road_class: *rc,
                width_m,
                strip_count,
                is_bridge,
                is_oneway,
                is_through_alley,
                points_xz,
            });
        }
    }

    // Flatten adjacency list into CSR `CompiledSaigonGraph`
    let mut first_edge = Vec::with_capacity(graph_nodes.len() + 1);
    let mut flat_edges = Vec::new();
    for list in &adj {
        first_edge.push(flat_edges.len() as u32);
        flat_edges.extend_from_slice(list);
    }
    first_edge.push(flat_edges.len() as u32);

    let traffic_signals: Vec<CompiledTrafficSignal> = graph_nodes
        .iter()
        .filter(|n| n.has_traffic_signal)
        .map(|n| CompiledTrafficSignal {
            graph_node_id: n.id,
            osm_node_id: n.osm_node_id,
            x: n.x,
            z: n.z,
            phase_group: (n.id % 2) as u8,
        })
        .collect();

    report.graph_nodes = graph_nodes.len();
    report.intersections = adj.iter().filter(|l| l.len() >= 3).count();
    report.traffic_signals = traffic_signals.len();
    report.directed_graph_edges = flat_edges.len();
    report.road_polylines = road_polylines.len();

    let compiled_graph = CompiledSaigonGraph {
        version: SCHEMA_VERSION,
        nodes: graph_nodes,
        first_edge,
        edges: flat_edges,
    };

    // 4. Extract Real Buildings, Waterways & Parks/Green Zones
    let mut buildings: Vec<CompiledBuildingFootprint> = Vec::new();
    let mut chunk_buildings: BTreeMap<ChunkCoord, Vec<BuildingRecord>> = BTreeMap::new();
    let mut waterways: Vec<CompiledWaterPolygon> = Vec::new();
    let mut parks: Vec<CompiledParkPolygon> = Vec::new();

    for (way_id, nodes, tags) in &raw_ways {
        if tags.contains_key("building") && nodes.len() >= 4 {
            let mut ring: Vec<[f64; 2]> = nodes
                .iter()
                .filter_map(|nid| node_pos.get(nid).map(|wp| [wp.x, wp.z]))
                .collect();
            if ring.len() >= 2 && ring.first() == ring.last() {
                ring.pop();
            }
            if ring.len() < 3 {
                continue;
            }
            let area = polygon_area_m2(&ring) as f32;
            if !(6.0..=250_000.0).contains(&area) {
                continue;
            }
            let centroid = polygon_centroid(&ring);
            let (archetype, height_m, levels, has_explicit, color_hex, roof_hex) =
                classify_building(*way_id, area, tags);
            if has_explicit {
                report.buildings_with_explicit_height += 1;
            }

            let chunk = WorldPos::new(centroid[0], 0.0, centroid[1]).chunk_coord();
            let ox = chunk.cx as f64 * CHUNK_SIZE_M;
            let oz = chunk.cz as f64 * CHUNK_SIZE_M;
            let local_ring: Vec<[f32; 2]> = ring
                .iter()
                .map(|&[x, z]| [(x - ox) as f32, (z - oz) as f32])
                .collect();

            chunk_buildings.entry(chunk).or_default().push(BuildingRecord {
                osm_id: *way_id,
                archetype: archetype as u8,
                height_m,
                levels,
                synthetic: false,
                footprint_xz: local_ring,
            });

            buildings.push(CompiledBuildingFootprint {
                osm_id: *way_id,
                name: tags.get("name").cloned(),
                archetype,
                height_m,
                levels,
                area_m2: area,
                centroid_xz: centroid,
                color_hex,
                roof_hex,
                ring_xz: ring,
            });
        } else if (tags.get("natural").map(String::as_str) == Some("water")
            || tags.get("waterway").map(String::as_str) == Some("riverbank"))
            && nodes.len() >= 4
        {
            let mut ring: Vec<[f64; 2]> = nodes
                .iter()
                .filter_map(|nid| node_pos.get(nid).map(|wp| [wp.x, wp.z]))
                .collect();
            if ring.len() >= 2 && ring.first() == ring.last() {
                ring.pop();
            }
            if ring.len() >= 3 && polygon_area_m2(&ring) > 100.0 {
                waterways.push(CompiledWaterPolygon {
                    name: tags
                        .get("name")
                        .cloned()
                        .unwrap_or_else(|| format!("Waterway #{way_id}")),
                    points_xz: ring,
                });
            }
        } else if (matches!(
            tags.get("leisure").map(String::as_str),
            Some("park" | "garden")
        ) || matches!(
            tags.get("landuse").map(String::as_str),
            Some("grass" | "recreation_ground" | "forest")
        )) && nodes.len() >= 4
        {
            let mut ring: Vec<[f64; 2]> = nodes
                .iter()
                .filter_map(|nid| node_pos.get(nid).map(|wp| [wp.x, wp.z]))
                .collect();
            if ring.len() >= 2 && ring.first() == ring.last() {
                ring.pop();
            }
            let area = polygon_area_m2(&ring);
            if ring.len() >= 3 && area > 120.0 {
                // Populate lush tropical trees inside extracted parks (capped cleanly)
                if trees.len() < 14_000 {
                    let (mut min_x, mut max_x) = (f64::MAX, f64::MIN);
                    let (mut min_z, mut max_z) = (f64::MAX, f64::MIN);
                    for &[x, z] in &ring {
                        min_x = min_x.min(x);
                        max_x = max_x.max(x);
                        min_z = min_z.min(z);
                        max_z = max_z.max(z);
                    }
                    let spacing = 24.0;
                    let mut x = min_x + 8.0;
                    let mut k = *way_id;
                    while x < max_x - 6.0 && trees.len() < 14_000 {
                        let mut z = min_z + 8.0;
                        while z < max_z - 6.0 && trees.len() < 14_000 {
                            k = k.wrapping_add(1);
                            let jx = x + f64::from(deterministic_unit_f32(k, 11) - 0.5) * 10.0;
                            let jz = z + f64::from(deterministic_unit_f32(k, 23) - 0.5) * 10.0;
                            if point_in_polygon(jx, jz, &ring) {
                                let r = deterministic_unit_f32(k, 37);
                                trees.push(CompiledTreePoint {
                                    x: jx as f32,
                                    z: jz as f32,
                                    height_m: 9.0 + r * 8.0,
                                    crown_radius_m: 4.0 + r * 3.2,
                                });
                            }
                            z += spacing;
                        }
                        x += spacing;
                    }
                }
                parks.push(CompiledParkPolygon {
                    name: tags
                        .get("name")
                        .cloned()
                        .unwrap_or_else(|| format!("Park #{way_id}")),
                    points_xz: ring,
                });
            }
        }
    }

    // Add Saigon tropical boulevard trees along major C0/C1 streets (capped at 18,000 trees)
    for (r_idx, road) in road_polylines.iter().enumerate() {
        if trees.len() >= 18_000 {
            break;
        }
        if road.is_bridge || !matches!(road.road_class, RoadClass::C0Arterial | RoadClass::C1UrbanStreet)
        {
            continue;
        }
        for pair in road.points_xz.windows(2) {
            let dx = pair[1][0] - pair[0][0];
            let dz = pair[1][1] - pair[0][1];
            let len = dx.hypot(dz);
            if len < 36.0 {
                continue;
            }
            let dir_x = dx / len;
            let dir_z = dz / len;
            let perp_x = -dir_z;
            let perp_z = dir_x;
            let offset = f64::from(road.width_m) * 0.5 + 1.8;
            let count = (len / 30.0) as usize;
            for i in 1..count {
                if trees.len() >= 18_000 {
                    break;
                }
                let t = i as f64 * 28.0;
                let side = if (i + r_idx).is_multiple_of(2) { 1.0 } else { -1.0 };
                let r = deterministic_unit_f32(road.osm_way_id.wrapping_add(i as u64), 73);
                trees.push(CompiledTreePoint {
                    x: (pair[0][0] + dir_x * t + perp_x * offset * side) as f32,
                    z: (pair[0][1] + dir_z * t + perp_z * offset * side) as f32,
                    height_m: 8.0 + r * 6.0,
                    crown_radius_m: 3.2 + r * 2.2,
                });
            }
        }
    }

    // Ensure full Saigon River & Nhieu Loc - Thi Nghe Canal corridors are always rendered cleanly
    let has_large_river = waterways
        .iter()
        .any(|w| polygon_area_m2(&w.points_xz) > 200_000.0);
    if !has_large_river {
        let project_pt = |lat: f64, lon: f64| -> [f64; 2] {
            geo_to_world(GeoCoord::new(lat, lon), 0.0)
                .map(|w| [w.x, w.z])
                .unwrap_or([0.0, 0.0])
        };
        waterways.push(CompiledWaterPolygon {
            name: "Sông Sài Gòn".into(),
            points_xz: vec![
                project_pt(10.7540, 106.7090),
                project_pt(10.7680, 106.7080),
                project_pt(10.7748, 106.7073),
                project_pt(10.7815, 106.7089),
                project_pt(10.7910, 106.7165),
                project_pt(10.7995, 106.7255),
                project_pt(10.8120, 106.7310),
                project_pt(10.8220, 106.7260),
                project_pt(10.8220, 106.7330),
                project_pt(10.8110, 106.7365),
                project_pt(10.7975, 106.7305),
                project_pt(10.7875, 106.7205),
                project_pt(10.7795, 106.7135),
                project_pt(10.7715, 106.7118),
                project_pt(10.7540, 106.7145),
            ],
        });
    }

    report.buildings_extracted = buildings.len();
    report.water_polygons = waterways.len();
    report.park_polygons = parks.len();
    report.tropical_trees = trees.len();
    report.compiled_chunks = chunk_buildings.len();

    // 5. Write compiled binary artifacts (.ncgraph, chunks/*.ncchunk, city_export.json, ATTRIBUTION.txt)
    let chunks_dir = out_dir.join("chunks");
    fs::create_dir_all(&chunks_dir)?;

    let graph_bytes = encode_graph(&compiled_graph)
        .map_err(|e| NavicityError::InvalidSchema(e.to_string()))?;
    report.ncgraph_bytes = graph_bytes.len();
    fs::write(out_dir.join("saigon.ncgraph"), &graph_bytes)?;

    let mut total_chunk_bytes = 0usize;
    for (coord, bldgs) in chunk_buildings {
        let payload = ChunkPayload {
            version: SCHEMA_VERSION,
            cx: coord.cx,
            cz: coord.cz,
            terrain_heights_m: vec![3.5; 33 * 33],
            buildings: bldgs,
        };
        let encoded = encode_chunk(&payload)
            .map_err(|e| NavicityError::InvalidSchema(e.to_string()))?;
        total_chunk_bytes += encoded.len();
        fs::write(
            chunks_dir.join(format!("{}_{}.ncchunk", coord.cx, coord.cz)),
            &encoded,
        )?;
    }
    report.total_ncchunk_bytes = total_chunk_bytes;

    let export = CompiledCityExport {
        source: label.to_string(),
        datum_lat: SAIGON_DATUM_LAT_DEG,
        datum_lon: SAIGON_DATUM_LON_DEG,
        chunk_size_m: CHUNK_SIZE_M,
        report: report.clone(),
        roads: road_polylines,
        buildings,
        waterways,
        parks,
        trees,
        traffic_signals,
    };
    let json_bytes = serde_json::to_vec(&export)
        .map_err(|e| NavicityError::InvalidSchema(e.to_string()))?;
    fs::write(out_dir.join("city_export.json"), &json_bytes)?;

    fs::write(
        out_dir.join("ATTRIBUTION.txt"),
        "Map data © OpenStreetMap contributors, available under the Open Database License (ODbL 1.0).\n\
         Compiled by NaviCity Geo-Pipeline (WGS84 -> UTM Zone 48N, Saigon Datum: Chợ Bến Thành).\n",
    )?;

    Ok(report)
}
