//! Deterministic simulation clock (`SimClock`) for headless & real-time replay.
//!
//! Uses exact integer fixed-point time units (`60_000` units = `1.0` simulated second)
//! so `60 Hz` fixed steps accumulate **zero floating-point drift** over arbitrary runs.

use serde::{Deserialize, Serialize};

/// Fixed 60 Hz simulation step in seconds.
pub const FIXED_DT_SEC: f64 = 1.0 / 60.0;

/// Exact integer units per simulated second (`60 Hz * 1000` = divisible by 60, 120, and 1000).
pub const UNITS_PER_SECOND: u64 = 60_000;

/// Exact integer units per 24-hour simulated day (`86_400 * 60_000`).
pub const UNITS_PER_DAY: u64 = 86_400 * UNITS_PER_SECOND;

/// Deterministic urban simulation clock (zero wall-clock dependency inside Layer 1).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct SimClock {
    /// Monotonically increasing simulation tick counter (`60 ticks = 1 simulated second`).
    pub tick: u64,
    /// Exact time-of-day in `1/60_000` second units (`0 .. UNITS_PER_DAY`), starting at 07:00.
    pub day_units: u64,
    /// Simulated calendar day index (Day 0 = launch day).
    pub day_index: u32,
    /// Time scale multiplier (`1.0` real-time, `5.0`/`20.0` observer fast-forward).
    pub time_scale: f32,
}

impl Default for SimClock {
    fn default() -> Self {
        Self {
            tick: 0,
            day_units: 7 * 3600 * UNITS_PER_SECOND, // 07:00:00 AM Saigon morning pulse
            day_index: 0,
            time_scale: 1.0,
        }
    }
}

impl SimClock {
    /// Advances the simulation clock by exactly one deterministic fixed `1/60 s` tick.
    pub fn advance_fixed_tick(&mut self) {
        self.tick += 1;
        let delta_units = (1000.0 * f64::from(self.time_scale.max(0.0))).round() as u64;
        self.day_units += delta_units;
        while self.day_units >= UNITS_PER_DAY {
            self.day_units -= UNITS_PER_DAY;
            self.day_index += 1;
        }
    }

    /// Time-of-day in floating-point seconds (`0.0 .. 86_400.0`) for solar & lighting curves.
    #[inline]
    pub fn seconds_of_day(&self) -> f64 {
        self.day_units as f64 / UNITS_PER_SECOND as f64
    }

    /// Formats current simulated Saigon time as `HH:MM:SS`.
    pub fn format_hhmmss(&self) -> String {
        let total_secs = self.day_units / UNITS_PER_SECOND;
        let h = (total_secs / 3600) % 24;
        let m = (total_secs % 3600) / 60;
        let s = total_secs % 60;
        format!("{h:02}:{m:02}:{s:02}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clock_advances_deterministically_without_drift() {
        let mut clock = SimClock::default();
        assert_eq!(clock.format_hhmmss(), "07:00:00");
        for _ in 0..3600 {
            clock.advance_fixed_tick();
        }
        assert_eq!(clock.tick, 3600);
        assert_eq!(clock.format_hhmmss(), "07:01:00");
        assert!((clock.seconds_of_day() - (7.0 * 3600.0 + 60.0)).abs() < 1e-12);
    }
}
