//! `navicity-cli` — Offline GIS compiler, coordinate verifier & diagnostics CLI.

use std::path::PathBuf;

use anyhow::Result;
use clap::{Parser, Subcommand};
use navicity_core::{GeoCoord, ThreadPoolPlan};
use navicity_geo_pipeline::{
    GeoBBox, compile_osm_pbf, compile_overpass_json, geo_to_world, wgs84_to_utm48n,
};

#[derive(Parser)]
#[command(
    name = "navicity-cli",
    version,
    about = "NaviCity Offline GIS & Digital Twin Compiler (TP.HCM)"
)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Display host hardware profile & NaviCity platform configuration.
    Info,
    /// Project a WGS84 (lat, lon) point in Ho Chi Minh City to UTM 48N & NaviCity WorldPos.
    Project {
        #[arg(long)]
        lat: f64,
        #[arg(long)]
        lon: f64,
        #[arg(long, default_value_t = 3.5)]
        elev: f64,
    },
    /// Compile an OpenStreetMap Overpass JSON extract into `.ncgraph` + `256m` `.ncchunk` files.
    CompileOsm {
        #[arg(long)]
        input: PathBuf,
        #[arg(long)]
        out: PathBuf,
        #[arg(long, default_value = "OpenStreetMap TP.HCM")]
        label: String,
    },
    /// Compile a Geofabrik `.osm.pbf` binary extract for a named Saigon area (`v1a` or `v1b`).
    CompilePbf {
        #[arg(long)]
        input: PathBuf,
        #[arg(long)]
        out: PathBuf,
        #[arg(long, default_value = "v1a")]
        area: String,
    },
}

fn print_report(label: &str, r: &navicity_geo_pipeline::CompilationReport, out: &std::path::Path) {
    println!("=== NaviCity OSM Compilation Report ({label}) ===");
    println!(
        "Raw OSM Elements  : {} nodes, {} ways",
        r.raw_osm_nodes, r.raw_osm_ways
    );
    println!(
        "SaigonGraph CSR   : {} nodes ({} intersections, {} signals), {} directed edges",
        r.graph_nodes, r.intersections, r.traffic_signals, r.directed_graph_edges
    );
    println!(
        "Roads & Alleys    : {} ways [C0={}, C1={}, C2_CarAlley={}, C3_BikeAlley={}, C4_Micro={}] ({} Hẻm thông!)",
        r.road_polylines,
        r.c0_arterial_segments,
        r.c1_street_segments,
        r.c2_car_alley_segments,
        r.c3_bike_alley_segments,
        r.c4_micro_alley_segments,
        r.through_alley_segments
    );
    println!(
        "Real Buildings    : {} polygons ({} with explicit OSM height/levels)",
        r.buildings_extracted, r.buildings_with_explicit_height
    );
    println!(
        "Nature & Water    : {} parks, {} tropical trees, {} waterways",
        r.park_polygons, r.tropical_trees, r.water_polygons
    );
    println!(
        "Binary Artifacts  : saigon.ncgraph ({:.1} KB) + {} .ncchunk files ({:.1} KB total)",
        r.ncgraph_bytes as f64 / 1024.0,
        r.compiled_chunks,
        r.total_ncchunk_bytes as f64 / 1024.0
    );
    println!("Output Directory  : {}", out.display());
}

fn main() -> Result<()> {
    tracing_subscriber::fmt::init();
    let cli = Cli::parse();

    match cli.command {
        Commands::Info => {
            let plan = ThreadPoolPlan::detect();
            println!("=== NaviCity Platform Diagnostics ===");
            println!("Hardware Profile     : {:?}", plan.profile);
            println!("Logical CPUs         : {}", plan.logical_cpus);
            println!(
                "TaskPool Partition   : Compute={}, AsyncCompute={}, IO={}",
                plan.compute_threads, plan.async_compute_threads, plan.io_threads
            );
            println!("Physics Bubble Radius: {} m", plan.active_physics_radius_m);
            println!(
                "Macro Citizen Target : {} citizens",
                plan.target_macro_citizens
            );
        }
        Commands::Project { lat, lon, elev } => {
            let geo = GeoCoord::new(lat, lon);
            let (easting, northing) = wgs84_to_utm48n(geo)?;
            let world = geo_to_world(geo, elev)?;
            let chunk = world.chunk_coord();
            println!("WGS84     : lat={:.6}, lon={:.6}", lat, lon);
            println!("UTM 48N   : E={:.2} m, N={:.2} m", easting, northing);
            println!(
                "WorldPos  : X={:.2} m (East), Y={:.2} m (ASL), Z={:.2} m (South/+ North/-)",
                world.x, world.y, world.z
            );
            println!("ChunkCoord: ({}, {}) [256m x 256m]", chunk.cx, chunk.cz);
        }
        Commands::CompileOsm { input, out, label } => {
            println!("Compiling OpenStreetMap dataset: {}", input.display());
            let r = compile_overpass_json(&input, &out, &label)?;
            print_report(&label, &r, &out);
        }
        Commands::CompilePbf { input, out, area } => {
            let (bbox, label) = match area.as_str() {
                "v2" => (
                    GeoBBox::V2_GREATER_CENTRAL,
                    "OpenStreetMap V2 (8 Quận Trung Tâm TP.HCM: Q.1–Q.3–Q.4–Q.5–Q.10–Phú Nhuận–Bình Thạnh–Thủ Thiêm ~93 km²)",
                ),
                "v1b" => (
                    GeoBBox::V1B_CENTRAL_CORE,
                    "OpenStreetMap V1b (Quận 1 + Quận 3 + Bình Thạnh ~28 km²)",
                ),
                _ => (
                    GeoBBox::V1A_BEN_NGHE,
                    "OpenStreetMap V1a (Bến Nghé - Bến Thành - Cầu Ba Son)",
                ),
            };
            println!("Compiling Geofabrik PBF ({area}): {}", input.display());
            let r = compile_osm_pbf(&input, bbox, &out, label)?;
            print_report(label, &r, &out);
        }
    }

    Ok(())
}
