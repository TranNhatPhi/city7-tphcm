//! `navicity-geo-pipeline` — Offline geospatial compiler for Ho Chi Minh City.
//!
//! Responsibilities:
//! 1. High-precision WGS84 (`EPSG:4326`) -> UTM Zone 48N (`EPSG:32648`) projection.
//! 2. Saigon 5-class street & alley (`Hẻm`) classification from OSM tags.
//! 3. Real OpenStreetMap -> CSR `.ncgraph` + `256m` `.ncchunk` binary compilation.

pub mod osm_compiler;

use navicity_core::{GeoCoord, NavicityError, NavicityResult, RoadClass, WorldPos};
pub use osm_compiler::{
    CompilationReport, CompiledBuildingFootprint, CompiledCityExport, CompiledParkPolygon,
    CompiledRoadPolyline, CompiledTrafficSignal, CompiledTreePoint, CompiledWaterPolygon, GeoBBox,
    compile_osm_pbf, compile_overpass_json,
};

/// WGS84 ellipsoid semi-major axis (meters).
const WGS84_A: f64 = 6_378_137.0;
/// WGS84 ellipsoid flattening.
const WGS84_F: f64 = 1.0 / 298.257_223_563;
/// UTM scale factor at central meridian.
const UTM_K0: f64 = 0.9996;
/// Central meridian for UTM Zone 48N (`105° E`, covers Ho Chi Minh City at `106.70° E`).
const UTM48_LON0_DEG: f64 = 105.0;

/// Projects a WGS84 [`GeoCoord`] to UTM Zone 48N `(easting_m, northing_m)` using
/// the Karney / Snyder Transverse Mercator series expansion (sub-millimeter accuracy).
pub fn wgs84_to_utm48n(coord: GeoCoord) -> NavicityResult<(f64, f64)> {
    if !coord.is_within_hcmc_bounds() {
        return Err(NavicityError::CoordinateOutOfBounds {
            lat: coord.lat_deg,
            lon: coord.lon_deg,
        });
    }

    let e2 = WGS84_F * (2.0 - WGS84_F);
    let ep2 = e2 / (1.0 - e2);

    let lat = coord.lat_deg.to_radians();
    let lon = coord.lon_deg.to_radians();
    let lon0 = UTM48_LON0_DEG.to_radians();

    let sin_lat = lat.sin();
    let cos_lat = lat.cos();
    let tan_lat = lat.tan();

    let n = WGS84_A / (1.0 - e2 * sin_lat * sin_lat).sqrt();
    let t = tan_lat * tan_lat;
    let c = ep2 * cos_lat * cos_lat;
    let a_term = cos_lat * (lon - lon0);

    // Meridional arc length M
    let e4 = e2 * e2;
    let e6 = e4 * e2;
    let m = WGS84_A
        * ((1.0 - e2 / 4.0 - 3.0 * e4 / 64.0 - 5.0 * e6 / 256.0) * lat
            - (3.0 * e2 / 8.0 + 3.0 * e4 / 32.0 + 45.0 * e6 / 1024.0) * (2.0 * lat).sin()
            + (15.0 * e4 / 256.0 + 45.0 * e6 / 1024.0) * (4.0 * lat).sin()
            - (35.0 * e6 / 3072.0) * (6.0 * lat).sin());

    let a2 = a_term * a_term;
    let a3 = a2 * a_term;
    let a4 = a2 * a2;
    let a5 = a4 * a_term;
    let a6 = a4 * a2;

    let easting = 500_000.0
        + UTM_K0
            * n
            * (a_term
                + (1.0 - t + c) * a3 / 6.0
                + (5.0 - 18.0 * t + t * t + 72.0 * c - 58.0 * ep2) * a5 / 120.0);

    let northing = UTM_K0
        * (m + n
            * tan_lat
            * (a2 / 2.0
                + (5.0 - t + 9.0 * c + 4.0 * c * c) * a4 / 24.0
                + (61.0 - 58.0 * t + t * t + 600.0 * c - 330.0 * ep2) * a6 / 720.0));

    Ok((easting, northing))
}

/// Projects WGS84 coordinates + ASL elevation directly into [`WorldPos`] anchored at Ben Thanh.
pub fn geo_to_world(coord: GeoCoord, elevation_m: f64) -> NavicityResult<WorldPos> {
    let (easting, northing) = wgs84_to_utm48n(coord)?;
    Ok(WorldPos::from_utm48n(easting, northing, elevation_m))
}

/// Classifies an OpenStreetMap way into Saigon's 5-class road/alley hierarchy (`DATA_SOURCES.md`).
pub fn classify_saigon_road(
    highway: &str,
    service: Option<&str>,
    name: Option<&str>,
    width_m: Option<f32>,
    motorcycle_allowed: bool,
) -> RoadClass {
    match highway {
        "motorway" | "trunk" | "primary" => RoadClass::C0Arterial,
        "secondary" | "tertiary" => RoadClass::C1UrbanStreet,
        "residential" | "unclassified" | "living_street" | "service" => {
            let is_alley_tag = service == Some("alley")
                || name
                    .map(|n| {
                        let lower = n.to_lowercase();
                        lower.starts_with("hẻm") || lower.starts_with("hem ")
                    })
                    .unwrap_or(false);

            if let Some(w) = width_m {
                if w >= 7.0 && !is_alley_tag {
                    return RoadClass::C1UrbanStreet;
                }
                if w >= 3.5 {
                    return RoadClass::C2CarAlley;
                }
                if w >= 1.5 {
                    return RoadClass::C3BikeAlley;
                }
                return RoadClass::C4MicroAlley;
            }

            if is_alley_tag || highway == "service" {
                RoadClass::C3BikeAlley
            } else if name.is_some() {
                RoadClass::C1UrbanStreet
            } else {
                RoadClass::C2CarAlley
            }
        }
        "footway" | "path" | "pedestrian" => {
            if motorcycle_allowed {
                RoadClass::C3BikeAlley
            } else {
                RoadClass::C4MicroAlley
            }
        }
        _ => RoadClass::C4MicroAlley,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ben_thanh_projects_near_origin() {
        let pos = geo_to_world(GeoCoord::ben_thanh_origin(), 4.0).expect("valid datum");
        assert!(pos.x.abs() < 0.05, "expected Ben Thanh at X=0, got {}", pos.x);
        assert!(pos.z.abs() < 0.05, "expected Ben Thanh at Z=0, got {}", pos.z);
    }

    #[test]
    fn landmark_81_is_northeast_of_ben_thanh() {
        // Landmark 81 (Binh Thanh): ~10.7949 N, 106.7219 E
        let l81 = geo_to_world(GeoCoord::new(10.7949, 106.7219), 4.0).expect("valid coord");
        // East -> +X, North -> -Z
        assert!(l81.x > 2_000.0 && l81.x < 3_200.0, "x={}", l81.x);
        assert!(l81.z < -2_000.0 && l81.z > -3_200.0, "z={}", l81.z);
    }

    #[test]
    fn saigon_alley_classification() {
        assert_eq!(
            classify_saigon_road("primary", None, Some("Võ Văn Kiệt"), Some(40.0), true),
            RoadClass::C0Arterial
        );
        assert_eq!(
            classify_saigon_road("residential", None, Some("Hẻm 123 Pasteur"), Some(2.4), true),
            RoadClass::C3BikeAlley
        );
        assert_eq!(
            classify_saigon_road("service", Some("alley"), None, Some(4.0), true),
            RoadClass::C2CarAlley
        );
    }
}
