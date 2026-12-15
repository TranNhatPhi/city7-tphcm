//! `navicity-core` — Shared contracts, coordinate spaces, hardware profiles,
//! deterministic simulation clock, and Saigon urban domain primitives.
//!
//! # Layering Rule (ADR-003)
//! This crate belongs to **Layer 1 (Headless Urban Simulation Platform)** and
//! MUST NEVER depend on rendering (`wgpu`), windowing (`winit`), or audio.

pub mod coords;
pub mod hardware;
pub mod time;
pub mod urban;

use thiserror::Error;

pub use coords::{ChunkCoord, GeoCoord, LocalRenderPos, SectorCoord, WorldPos};
pub use hardware::{HardwareProfile, ThreadPoolPlan};
pub use time::SimClock;
pub use urban::{RoadClass, SaigonBuildingArchetype};

/// Canonical error type for core NaviCity platform operations.
#[derive(Debug, Error)]
pub enum NavicityError {
    #[error("coordinate out of Ho Chi Minh City valid bounds: lat={lat}, lon={lon}")]
    CoordinateOutOfBounds { lat: f64, lon: f64 },

    #[error("invalid binary schema magic or version: {0}")]
    InvalidSchema(String),

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
}

pub type NavicityResult<T> = Result<T, NavicityError>;
