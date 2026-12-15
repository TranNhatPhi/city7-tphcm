//! `navicity-world` — Headless Saigon spatial world state, CSR road/alley graph
//! queries, and floating-origin anchor management (Layer 1 Platform).

use navicity_core::{ChunkCoord, LocalRenderPos, WorldPos};
use navicity_schema::{CompiledSaigonGraph, GraphEdge, GraphNode};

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
}
