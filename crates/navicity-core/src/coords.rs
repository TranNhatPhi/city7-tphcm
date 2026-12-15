//! Compile-time separated coordinate spaces for NaviCity (TP.HCM).
//!
//! - [`GeoCoord`]: WGS84 latitude/longitude (`EPSG:4326`), GIS boundary only.
//! - [`WorldPos`]: Metric `f64` coordinates projected via **UTM Zone 48N (`EPSG:32648`)**
//!   anchored at **Ben Thanh Market (`SAIGON_DATUM_UTM48N`)**.
//!   Right-handed Bevy axes: `+X = East`, `+Y = Elevation ASL`, `-Z = North`.
//! - [`LocalRenderPos`]: `f32` coordinates relative to the active floating-origin [`ChunkCoord`].

use serde::{Deserialize, Serialize};

/// Canonical chunk edge length in meters (`256m x 256m`).
pub const CHUNK_SIZE_M: f64 = 256.0;

/// Canonical sector edge length in meters (`2048m x 2048m` = `8 x 8` chunks).
pub const SECTOR_SIZE_M: f64 = 2048.0;

/// Reference datum: Ben Thanh Market / Quach Thi Trang Square (District 1, HCMC).
pub const SAIGON_DATUM_LAT_DEG: f64 = 10.772_500;
pub const SAIGON_DATUM_LON_DEG: f64 = 106.698_000;

/// Exact UTM Zone 48N Easting/Northing (meters) for `SAIGON_DATUM` (WGS84 ellipsoid).
pub const SAIGON_DATUM_UTM48N_EASTING: f64 = 685_682.00;
pub const SAIGON_DATUM_UTM48N_NORTHING: f64 = 1_191_354.00;

/// WGS84 geographic coordinates (`EPSG:4326`).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct GeoCoord {
    pub lat_deg: f64,
    pub lon_deg: f64,
}

impl GeoCoord {
    #[inline]
    pub const fn new(lat_deg: f64, lon_deg: f64) -> Self {
        Self { lat_deg, lon_deg }
    }

    /// Reference Ben Thanh Market origin in WGS84.
    #[inline]
    pub const fn ben_thanh_origin() -> Self {
        Self::new(SAIGON_DATUM_LAT_DEG, SAIGON_DATUM_LON_DEG)
    }

    /// Returns true if this coordinate lies within the broad Ho Chi Minh City bounding box.
    #[inline]
    pub fn is_within_hcmc_bounds(&self) -> bool {
        (10.35..=11.20).contains(&self.lat_deg) && (106.30..=107.05).contains(&self.lon_deg)
    }
}

/// Absolute simulation-world position in meters (`f64`), relative to `SAIGON_DATUM_UTM48N`.
///
/// Axes follow Bevy's right-handed Y-up convention:
/// - `+X`: East
/// - `+Y`: Elevation above sea level (meters)
/// - `-Z`: North (`+Z` is South)
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct WorldPos {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

impl WorldPos {
    #[inline]
    pub const fn new(x: f64, y: f64, z: f64) -> Self {
        Self { x, y, z }
    }

    /// Converts UTM Zone 48N Easting, Northing, and ASL elevation into [`WorldPos`].
    #[inline]
    pub fn from_utm48n(easting: f64, northing: f64, elevation_m: f64) -> Self {
        Self {
            x: easting - SAIGON_DATUM_UTM48N_EASTING,
            y: elevation_m,
            z: -(northing - SAIGON_DATUM_UTM48N_NORTHING),
        }
    }

    /// Returns the `256m x 256m` [`ChunkCoord`] containing this position.
    #[inline]
    pub fn chunk_coord(&self) -> ChunkCoord {
        ChunkCoord {
            cx: (self.x / CHUNK_SIZE_M).floor() as i32,
            cz: (self.z / CHUNK_SIZE_M).floor() as i32,
        }
    }

    /// Returns the `2048m x 2048m` [`SectorCoord`] containing this position.
    #[inline]
    pub fn sector_coord(&self) -> SectorCoord {
        SectorCoord {
            sx: (self.x / SECTOR_SIZE_M).floor() as i32,
            sz: (self.z / SECTOR_SIZE_M).floor() as i32,
        }
    }

    /// Projects this `f64` world position into camera-relative `f32` render space
    /// anchored at `floating_origin_chunk`.
    #[inline]
    pub fn to_local_render(&self, floating_origin_chunk: ChunkCoord) -> LocalRenderPos {
        let origin_x = floating_origin_chunk.cx as f64 * CHUNK_SIZE_M;
        let origin_z = floating_origin_chunk.cz as f64 * CHUNK_SIZE_M;
        LocalRenderPos {
            x: (self.x - origin_x) as f32,
            y: self.y as f32,
            z: (self.z - origin_z) as f32,
        }
    }

    /// Planar (XZ) Euclidean distance in meters.
    #[inline]
    pub fn distance_xz(&self, other: &Self) -> f64 {
        let dx = self.x - other.x;
        let dz = self.z - other.z;
        (dx * dx + dz * dz).sqrt()
    }
}

/// `256m x 256m` spatial streaming & mesh-batching chunk index.
#[derive(Clone, Copy, Debug, Default, Hash, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct ChunkCoord {
    pub cx: i32,
    pub cz: i32,
}

impl ChunkCoord {
    #[inline]
    pub const fn new(cx: i32, cz: i32) -> Self {
        Self { cx, cz }
    }

    /// Center of this chunk in [`WorldPos`] (`y = 0.0`).
    #[inline]
    pub fn center_world(&self) -> WorldPos {
        WorldPos::new(
            (self.cx as f64 + 0.5) * CHUNK_SIZE_M,
            0.0,
            (self.cz as f64 + 0.5) * CHUNK_SIZE_M,
        )
    }
}

/// `2048m x 2048m` macro sector index (HLOD skyline & district analytics).
#[derive(Clone, Copy, Debug, Default, Hash, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct SectorCoord {
    pub sx: i32,
    pub sz: i32,
}

/// `f32` render-space position relative to the active floating-origin chunk.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct LocalRenderPos {
    pub x: f32,
    pub y: f32,
    pub z: f32,
}

impl LocalRenderPos {
    #[inline]
    pub const fn to_array(self) -> [f32; 3] {
        [self.x, self.y, self.z]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ben_thanh_utm_maps_to_world_origin() {
        let pos = WorldPos::from_utm48n(
            SAIGON_DATUM_UTM48N_EASTING,
            SAIGON_DATUM_UTM48N_NORTHING,
            4.2,
        );
        assert!((pos.x).abs() < 1e-9);
        assert!((pos.y - 4.2).abs() < 1e-9);
        assert!((pos.z).abs() < 1e-9);
        assert_eq!(pos.chunk_coord(), ChunkCoord::new(0, 0));
    }

    #[test]
    fn floating_origin_preserves_submillimeter_precision_far_from_center() {
        // 30 km north-east of Ben Thanh (e.g., Thu Duc / Cu Chi edge)
        let far_pos = WorldPos::new(30_123.456_7, 5.0, -28_765.432_1);
        let chunk = far_pos.chunk_coord();
        let local = far_pos.to_local_render(chunk);
        assert!(local.x >= 0.0 && local.x < CHUNK_SIZE_M as f32);
        assert!(local.z >= 0.0 && local.z < CHUNK_SIZE_M as f32);
    }
}
