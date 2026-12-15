//! Saigon-native urban taxonomy: 5-class road/alley hierarchy & 7 building archetypes.

use serde::{Deserialize, Serialize};

/// Width of one virtual motorbike sub-lane strip in meters (ADR / TDD Section 3.1).
pub const SUB_LANE_STRIP_WIDTH_M: f32 = 0.85;

/// 5-class Saigon street & alley (`Hẻm`) hierarchy.
#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum RoadClass {
    /// C0: Major arterial / boulevard (e.g., Vo Van Kiet, Dien Bien Phu, 20m-60m).
    C0Arterial = 0,
    /// C1: Main urban street with sidewalks & streetfront economy (e.g., Pasteur, Le Loi, 8m-20m).
    C1UrbanStreet = 1,
    /// C2: Car-accessible alley (`Hẻm xe hơi`, 3.5m-6m, no raised sidewalk).
    C2CarAlley = 2,
    /// C3: Motorbike alley / shortcut alley (`Hẻm xe máy / Hẻm thông`, 1.5m-3.5m, cars forbidden).
    C3BikeAlley = 3,
    /// C4: Pedestrian / micro-alley (`Hẻm nhỏ / Hẻm cụt`, < 1.5m).
    C4MicroAlley = 4,
}

impl RoadClass {
    /// Default nominal carriageway width in meters when OSM `width` tag is missing.
    #[inline]
    pub const fn default_width_m(self) -> f32 {
        match self {
            Self::C0Arterial => 24.0,
            Self::C1UrbanStreet => 12.0,
            Self::C2CarAlley => 4.2,
            Self::C3BikeAlley => 2.2,
            Self::C4MicroAlley => 1.2,
        }
    }

    /// Default free-flow speed limit in m/s.
    #[inline]
    pub const fn default_speed_limit_mps(self) -> f32 {
        match self {
            Self::C0Arterial => 16.67,   // 60 km/h
            Self::C1UrbanStreet => 11.11, // 40 km/h
            Self::C2CarAlley => 6.94,    // 25 km/h
            Self::C3BikeAlley => 5.56,   // 20 km/h
            Self::C4MicroAlley => 1.50,  // Walking / pushing motorbike
        }
    }

    /// Computes the number of `0.85m` virtual motorbike sub-lane strips for a given usable width.
    #[inline]
    pub fn compute_strip_count(usable_width_m: f32) -> u8 {
        (usable_width_m / SUB_LANE_STRIP_WIDTH_M)
            .floor()
            .clamp(1.0, 32.0) as u8
    }

    /// Returns true if standard 4-wheel passenger cars are physically permitted.
    #[inline]
    pub const fn allows_cars(self) -> bool {
        matches!(self, Self::C0Arterial | Self::C1UrbanStreet | Self::C2CarAlley)
    }

    /// Returns true if motorbikes can ride through.
    #[inline]
    pub const fn allows_motorbikes(self) -> bool {
        !matches!(self, Self::C4MicroAlley)
    }
}

/// 7 Saigon architectural archetypes for procedural & hero-landmark generation.
#[repr(u8)]
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum SaigonBuildingArchetype {
    /// Narrow streetfront commercial/residential tube house (`Nhà ống mặt tiền`).
    ShophouseTube = 0,
    /// Compact alley house with overhanging balcony & corrugated roof (`Nhà trong hẻm`).
    AlleyHouse = 1,
    /// French colonial courtyard villa (`Biệt thự Pháp cổ Q1/Q3`).
    ColonialVilla = 2,
    /// Older collective apartment block (`Chung cư cũ`).
    OldApartmentBlock = 3,
    /// Modern podium + glass/concrete high-rise tower (`Cao ốc / Chung cư mới`).
    ModernTower = 4,
    /// Traditional market, school, hospital, temple (`Chợ & Công trình công cộng`).
    MarketAndCivic = 5,
    /// Hand-crafted Blender `.glb` landmark override (Bitexco, Ben Thanh, Landmark 81...).
    HeroLandmark = 6,
}
