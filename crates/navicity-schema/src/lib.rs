//! `navicity-schema` — Zero-copy `rkyv` + `LZ4` binary formats for compiled
//! Saigon urban graphs (`.ncgraph`) and `256m x 256m` spatial chunks (`.ncchunk`).

use rkyv::{Archive, Deserialize, Serialize};
use thiserror::Error;

/// Magic header for compiled Saigon graph files.
pub const NCGRAPH_MAGIC: [u8; 8] = *b"NCGRAPH1";
/// Magic header for compiled 256m chunk files.
pub const NCCHUNK_MAGIC: [u8; 8] = *b"NCCHUNK1";
/// Current binary schema version.
pub const SCHEMA_VERSION: u32 = 1;

/// Edge bitflags for Saigon multimodal graph edges.
pub mod edge_flags {
    pub const THROUGH_ALLEY: u16 = 1 << 0;
    pub const BRIDGE: u16 = 1 << 1;
    pub const TUNNEL: u16 = 1 << 2;
    pub const HAS_SIDEWALK: u16 = 1 << 3;
    pub const ONEWAY: u16 = 1 << 4;
}

#[derive(Debug, Error)]
pub enum SchemaError {
    #[error("file too short or missing header")]
    Truncated,
    #[error("invalid file magic bytes")]
    InvalidMagic,
    #[error("unsupported schema version: {0}")]
    UnsupportedVersion(u32),
    #[error("LZ4 decompression failed: {0}")]
    Decompress(String),
    #[error("rkyv serialization/validation failed: {0}")]
    Codec(String),
}

/// Intersection, alley entrance, or dead-end vertex in `SaigonGraph`.
#[derive(Archive, Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct GraphNode {
    pub id: u32,
    pub osm_node_id: u64,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub has_traffic_signal: bool,
}

/// Directed road or alley (`Hẻm`) segment stored in CSR format.
#[derive(Archive, Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct GraphEdge {
    pub target_node: u32,
    pub osm_way_id: u64,
    /// `0=C0Arterial, 1=C1UrbanStreet, 2=C2CarAlley, 3=C3BikeAlley, 4=C4MicroAlley`
    pub road_class: u8,
    pub length_m: f32,
    pub width_m: f32,
    /// Number of `0.85m` virtual motorbike sub-lane strips.
    pub strip_count: u8,
    pub speed_limit_mps: f32,
    pub flags: u16,
}

/// Compiled Compressed-Sparse-Row (CSR) multimodal Saigon road & alley graph.
#[derive(Archive, Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct CompiledSaigonGraph {
    pub version: u32,
    pub nodes: Vec<GraphNode>,
    pub first_edge: Vec<u32>,
    pub edges: Vec<GraphEdge>,
}

/// Compact building footprint & Saigon architectural metadata inside a `256m` chunk.
#[derive(Archive, Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct BuildingRecord {
    pub osm_id: u64,
    pub archetype: u8,
    pub height_m: f32,
    pub levels: u8,
    pub synthetic: bool,
    /// Closed local polygon ring `(local_x, local_z)` in meters relative to chunk origin.
    pub footprint_xz: Vec<[f32; 2]>,
}

/// Compiled `256m x 256m` spatial chunk archive payload.
#[derive(Archive, Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct ChunkPayload {
    pub version: u32,
    pub cx: i32,
    pub cz: i32,
    /// `33 x 33` elevation grid (`8m` spacing) in meters ASL.
    pub terrain_heights_m: Vec<f32>,
    pub buildings: Vec<BuildingRecord>,
}

/// Encodes a [`CompiledSaigonGraph`] into `[MAGIC(8) | VERSION(4) | LZ4(rkyv)]`.
pub fn encode_graph(graph: &CompiledSaigonGraph) -> Result<Vec<u8>, SchemaError> {
    let raw = rkyv::to_bytes::<rkyv::rancor::Error>(graph)
        .map_err(|e| SchemaError::Codec(e.to_string()))?;
    let compressed = lz4_flex::compress_prepend_size(&raw);
    let mut out = Vec::with_capacity(12 + compressed.len());
    out.extend_from_slice(&NCGRAPH_MAGIC);
    out.extend_from_slice(&SCHEMA_VERSION.to_le_bytes());
    out.extend_from_slice(&compressed);
    Ok(out)
}

/// Decodes a [`CompiledSaigonGraph`] from compressed binary bytes.
pub fn decode_graph(bytes: &[u8]) -> Result<CompiledSaigonGraph, SchemaError> {
    if bytes.len() < 12 {
        return Err(SchemaError::Truncated);
    }
    if bytes[0..8] != NCGRAPH_MAGIC {
        return Err(SchemaError::InvalidMagic);
    }
    let version = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]);
    if version != SCHEMA_VERSION {
        return Err(SchemaError::UnsupportedVersion(version));
    }
    let raw = lz4_flex::decompress_size_prepended(&bytes[12..])
        .map_err(|e| SchemaError::Decompress(e.to_string()))?;
    rkyv::from_bytes::<CompiledSaigonGraph, rkyv::rancor::Error>(&raw)
        .map_err(|e| SchemaError::Codec(e.to_string()))
}

/// Encodes a [`ChunkPayload`] into `[MAGIC(8) | VERSION(4) | LZ4(rkyv)]`.
pub fn encode_chunk(chunk: &ChunkPayload) -> Result<Vec<u8>, SchemaError> {
    let raw = rkyv::to_bytes::<rkyv::rancor::Error>(chunk)
        .map_err(|e| SchemaError::Codec(e.to_string()))?;
    let compressed = lz4_flex::compress_prepend_size(&raw);
    let mut out = Vec::with_capacity(12 + compressed.len());
    out.extend_from_slice(&NCCHUNK_MAGIC);
    out.extend_from_slice(&SCHEMA_VERSION.to_le_bytes());
    out.extend_from_slice(&compressed);
    Ok(out)
}

/// Decodes a [`ChunkPayload`] from compressed binary bytes.
pub fn decode_chunk(bytes: &[u8]) -> Result<ChunkPayload, SchemaError> {
    if bytes.len() < 12 {
        return Err(SchemaError::Truncated);
    }
    if bytes[0..8] != NCCHUNK_MAGIC {
        return Err(SchemaError::InvalidMagic);
    }
    let version = u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]);
    if version != SCHEMA_VERSION {
        return Err(SchemaError::UnsupportedVersion(version));
    }
    let raw = lz4_flex::decompress_size_prepended(&bytes[12..])
        .map_err(|e| SchemaError::Decompress(e.to_string()))?;
    rkyv::from_bytes::<ChunkPayload, rkyv::rancor::Error>(&raw)
        .map_err(|e| SchemaError::Codec(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn graph_roundtrip_lz4_rkyv() {
        let graph = CompiledSaigonGraph {
            version: SCHEMA_VERSION,
            nodes: vec![
                GraphNode {
                    id: 0,
                    osm_node_id: 1001,
                    x: 0.0,
                    y: 3.5,
                    z: 0.0,
                    has_traffic_signal: true,
                },
                GraphNode {
                    id: 1,
                    osm_node_id: 1002,
                    x: 120.0,
                    y: 3.5,
                    z: -45.0,
                    has_traffic_signal: false,
                },
            ],
            first_edge: vec![0, 1, 1],
            edges: vec![GraphEdge {
                target_node: 1,
                osm_way_id: 5001,
                road_class: 3, // C3BikeAlley
                length_m: 128.16,
                width_m: 2.5,
                strip_count: 2,
                speed_limit_mps: 5.56,
                flags: edge_flags::THROUGH_ALLEY,
            }],
        };

        let bytes = encode_graph(&graph).expect("encode graph");
        let decoded = decode_graph(&bytes).expect("decode graph");
        assert_eq!(graph, decoded);
    }
}
