//! Hardware profile detection and thread-pool partitioning.
//!
//! Calibrated for:
//! - `Workstation128G`: Intel Xeon E5-2699 v3 (18C/36T @ 2.30 GHz) + 128 GB RAM + RTX 3060 12 GB
//! - `Consumer16G`: Mainstream 6C/12T + 16 GB RAM + 8-12 GB VRAM release target

use serde::{Deserialize, Serialize};

/// Active runtime memory & simulation scale profile.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum HardwareProfile {
    /// Full-scale workstation & Digital Twin profile (128 GB RAM, >= 24 logical CPUs).
    /// Enables In-Memory City Arena cache and 9.5M citizen Tier-3 Digital Twin table.
    Workstation128G,
    /// Bounded LRU streaming profile for mainstream 16 GB RAM distribution.
    Consumer16G,
    /// Browser WebAssembly (`wasm32`) profile (2-4 GB sandboxed address space, WebGL2/WebGPU).
    WebWasm,
}

/// Deterministic Bevy `TaskPoolOptions` sizing plan.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ThreadPoolPlan {
    pub profile: HardwareProfile,
    pub logical_cpus: usize,
    pub io_threads: usize,
    pub async_compute_threads: usize,
    pub compute_threads: usize,
    pub active_physics_radius_m: u32,
    pub max_resident_chunks_in_ram: usize,
    pub target_macro_citizens: u32,
}

impl ThreadPoolPlan {
    /// Detects current host parallelism and returns the recommended thread & memory budget.
    pub fn detect() -> Self {
        #[cfg(target_arch = "wasm32")]
        {
            Self {
                profile: HardwareProfile::WebWasm,
                logical_cpus: 1,
                io_threads: 1,
                async_compute_threads: 1,
                compute_threads: 1,
                active_physics_radius_m: 60,
                max_resident_chunks_in_ram: 64, // 8x8 bounded browser viewport cache
                target_macro_citizens: 100_000,
            }
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let logical_cpus = std::thread::available_parallelism()
                .map(|n| n.get())
                .unwrap_or(4);
            Self::for_logical_cpus(logical_cpus)
        }
    }

    /// Computes the optimal thread partition for a given logical CPU count.
    pub fn for_logical_cpus(logical_cpus: usize) -> Self {
        if logical_cpus >= 24 {
            // Xeon E5-2699 v3 (36 CPUs) Dual-Ring Haswell-EP partition:
            // Avoid oversubscribing all 36 threads into frame-critical ComputeTaskPool.
            let compute = 14.min(logical_cpus / 2);
            let async_compute = 16.min(logical_cpus.saturating_sub(compute + 4));
            Self {
                profile: HardwareProfile::Workstation128G,
                logical_cpus,
                io_threads: 4,
                async_compute_threads: async_compute.max(4),
                compute_threads: compute.max(4),
                active_physics_radius_m: 100,
                max_resident_chunks_in_ram: 16_384, // Full TP.HCM in-memory arena
                target_macro_citizens: 9_500_000,
            }
        } else {
            let compute = (logical_cpus / 2).clamp(2, 8);
            let async_compute = (logical_cpus / 3).clamp(1, 6);
            Self {
                profile: HardwareProfile::Consumer16G,
                logical_cpus,
                io_threads: 2,
                async_compute_threads: async_compute,
                compute_threads: compute,
                active_physics_radius_m: 80,
                max_resident_chunks_in_ram: 169, // 13x13 bounded LRU ring
                target_macro_citizens: 500_000,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn xeon_36t_selects_workstation_plan() {
        let plan = ThreadPoolPlan::for_logical_cpus(36);
        assert_eq!(plan.profile, HardwareProfile::Workstation128G);
        assert_eq!(plan.compute_threads, 14);
        assert_eq!(plan.async_compute_threads, 16);
        assert_eq!(plan.io_threads, 4);
        assert_eq!(plan.target_macro_citizens, 9_500_000);
    }

    #[test]
    fn consumer_12t_selects_bounded_plan() {
        let plan = ThreadPoolPlan::for_logical_cpus(12);
        assert_eq!(plan.profile, HardwareProfile::Consumer16G);
        assert_eq!(plan.target_macro_citizens, 500_000);
    }
}
