//! `navicity-cli` — Offline GIS compiler, coordinate verifier & diagnostics CLI.

use anyhow::Result;
use clap::{Parser, Subcommand};
use navicity_core::{GeoCoord, ThreadPoolPlan};
use navicity_geo_pipeline::{geo_to_world, wgs84_to_utm48n};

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
    /// Display host hardware profile & NaviCity Wave 1 platform configuration.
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
    }

    Ok(())
}
