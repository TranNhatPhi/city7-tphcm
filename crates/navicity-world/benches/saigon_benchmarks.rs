use criterion::{Criterion, black_box, criterion_group, criterion_main};
use navicity_core::{ChunkCoord, GeoCoord, HardwareProfile};
use navicity_geo_pipeline::geo_to_world;
use navicity_schema::{CompiledSaigonGraph, GraphEdge, GraphNode, SCHEMA_VERSION, edge_flags};
use navicity_traffic::SaigonTrafficSim;
use navicity_world::{DualProfileChunkCache, SaigonGraph};

fn make_synthetic_grid_graph(side: u32) -> CompiledSaigonGraph {
    let mut nodes = Vec::with_capacity((side * side) as usize);
    let mut first_edge = Vec::with_capacity((side * side + 1) as usize);
    let mut edges = Vec::new();
    for r in 0..side {
        for c in 0..side {
            let id = r * side + c;
            nodes.push(GraphNode {
                id,
                osm_node_id: id as u64 + 1,
                x: f64::from(c) * 60.0,
                y: 3.5,
                z: f64::from(r) * 60.0,
                has_traffic_signal: (r + c).is_multiple_of(3),
            });
        }
    }
    for r in 0..side {
        for c in 0..side {
            first_edge.push(edges.len() as u32);
            let neighbors = [
                (r, c + 1),
                (r + 1, c),
                (r, c.wrapping_sub(1)),
                (r.wrapping_sub(1), c),
            ];
            for (nr, nc) in neighbors {
                if nr < side && nc < side {
                    edges.push(GraphEdge {
                        target_node: nr * side + nc,
                        osm_way_id: 1,
                        road_class: if (r + c).is_multiple_of(2) { 1 } else { 3 },
                        length_m: 60.0,
                        width_m: 10.0,
                        strip_count: 10,
                        speed_limit_mps: 13.89,
                        flags: edge_flags::HAS_SIDEWALK | edge_flags::THROUGH_ALLEY,
                    });
                }
            }
        }
    }
    first_edge.push(edges.len() as u32);
    CompiledSaigonGraph {
        version: SCHEMA_VERSION,
        nodes,
        first_edge,
        edges,
    }
}

fn bench_saigon_platform(c: &mut Criterion) {
    c.bench_function("utm48n_geo_to_world_ben_thanh", |b| {
        let coord = GeoCoord::new(10.77250, 106.69800);
        b.iter(|| geo_to_world(black_box(coord), 3.5).unwrap());
    });

    let compiled = make_synthetic_grid_graph(32);
    let graph = SaigonGraph::from_compiled(compiled.clone());
    c.bench_function("csr_graph_outgoing_lookup_1k_nodes", |b| {
        b.iter(|| {
            let mut count = 0usize;
            for id in 0..1024u32 {
                count += graph.outgoing_edges(black_box(id)).len();
            }
            count
        });
    });

    c.bench_function("consumer_lru_chunk_cache_insert_evict", |b| {
        let mut cache = DualProfileChunkCache::<u32>::with_capacity(HardwareProfile::Consumer16G, 64);
        let mut i = 0i32;
        b.iter(|| {
            i = i.wrapping_add(1);
            cache.insert(ChunkCoord { cx: i & 255, cz: (i >> 8) & 15 }, i as u32);
        });
    });

    let mut sim = SaigonTrafficSim::new(compiled, 2_000, 0x5A16_2026);
    c.bench_function("saigon_traffic_step_2000_vehicles_60hz", |b| {
        b.iter(|| {
            sim.step(black_box(1.0 / 60.0), black_box(28_800.0), black_box(0.5));
        });
    });
}

criterion_group!(benches, bench_saigon_platform);
criterion_main!(benches);
