//! `navicity-game` — NaviCity 3D Open-World Runtime (Bevy 0.20, Native + WebAssembly).
//!
//! Wave 1 Foundation:
//! - Automatic 36-thread `TaskPoolOptions` partitioning on Native (`Workstation128G` / `Consumer16G`)
//!   and seamless single-thread WebGL2/WebGPU execution on `wasm32-unknown-unknown`
//! - Ben Thanh Market origin (`SAIGON_DATUM_UTM48N`) 1:1 metric 3D reference scene
//! - Smooth 3D Observer Camera (WASD + Q/E + Shift boost + Right-Mouse look)
//! - Live Telemetry HUD (FPS, SimClock, WorldPos, ChunkCoord, Hardware Profile)

use std::{fs, path::Path};

#[cfg(not(target_arch = "wasm32"))]
use bevy::app::{TaskPoolOptions, TaskPoolPlugin, TaskPoolThreadAssignmentPolicy};
use bevy::{
    asset::AssetMetaCheck,
    diagnostic::{DiagnosticsStore, FrameTimeDiagnosticsPlugin},
    input::mouse::AccumulatedMouseMotion,
    prelude::*,
    window::WindowResolution,
};
use navicity_core::{SimClock, ThreadPoolPlan, WorldPos, coords::CHUNK_SIZE_M};
use navicity_schema::decode_chunk;
use navicity_world::FloatingOrigin;

#[derive(Resource)]
struct SimClockRes(SimClock);

#[derive(Resource)]
struct FloatingOriginRes(FloatingOrigin);

#[derive(Resource)]
struct HardwarePlanRes(ThreadPoolPlan);

#[derive(Component)]
struct ObserverCamera {
    yaw: f32,
    pitch: f32,
    base_speed_mps: f32,
}

#[derive(Component)]
struct TelemetryText;

#[cfg(not(target_arch = "wasm32"))]
fn build_task_pool_options(plan: &ThreadPoolPlan) -> TaskPoolOptions {
    TaskPoolOptions {
        min_total_threads: 4,
        max_total_threads: plan.logical_cpus.max(4),
        io: TaskPoolThreadAssignmentPolicy {
            min_threads: 1,
            max_threads: plan.io_threads,
            percent: 0.10,
            on_thread_spawn: None,
            on_thread_destroy: None,
        },
        async_compute: TaskPoolThreadAssignmentPolicy {
            min_threads: 1,
            max_threads: plan.async_compute_threads,
            percent: 0.45,
            on_thread_spawn: None,
            on_thread_destroy: None,
        },
        compute: TaskPoolThreadAssignmentPolicy {
            min_threads: 2,
            max_threads: plan.compute_threads,
            percent: 0.40,
            on_thread_spawn: None,
            on_thread_destroy: None,
        },
    }
}

fn main() {
    let plan = ThreadPoolPlan::detect();

    let default_plugins = DefaultPlugins
        .set(AssetPlugin {
            meta_check: AssetMetaCheck::Never,
            ..default()
        })
        .set(WindowPlugin {
            primary_window: Some(Window {
                title: "NaviCity — TP.HCM 3D Open-World & Digital Twin (Wave 1)".into(),
                resolution: WindowResolution::new(1600, 900),
                #[cfg(target_arch = "wasm32")]
                canvas: Some("#navicity-canvas".into()),
                #[cfg(target_arch = "wasm32")]
                fit_canvas_to_parent: true,
                #[cfg(target_arch = "wasm32")]
                prevent_default_event_handling: true,
                ..default()
            }),
            ..default()
        });

    #[cfg(not(target_arch = "wasm32"))]
    let default_plugins = default_plugins.set(TaskPoolPlugin {
        task_pool_options: build_task_pool_options(&plan),
    });

    App::new()
        .insert_resource(HardwarePlanRes(plan))
        .insert_resource(SimClockRes(SimClock::default()))
        .insert_resource(FloatingOriginRes(FloatingOrigin::default()))
        .insert_resource(ClearColor(Color::srgb(0.55, 0.76, 0.94))) // Tropical Saigon morning sky
        .add_plugins((default_plugins, FrameTimeDiagnosticsPlugin::default()))
        .add_systems(Startup, (setup_saigon_datum_scene, setup_telemetry_hud))
        .add_systems(FixedUpdate, tick_sim_clock)
        .add_systems(Update, (update_observer_camera, update_telemetry_hud))
        .run();
}

fn setup_saigon_datum_scene(
    mut commands: Commands,
    mut meshes: ResMut<Assets<Mesh>>,
    mut materials: ResMut<Assets<StandardMaterial>>,
) {
    // 1. Large District 1 Saigon base ground plane (4km x 4km) anchored at Ben Thanh (0, 0)
    commands.spawn((
        Mesh3d(meshes.add(Plane3d::default().mesh().size(4096.0, 4096.0))),
        MeshMaterial3d(materials.add(StandardMaterial {
            base_color: Color::srgb(0.16, 0.19, 0.23),
            perceptual_roughness: 0.9,
            ..default()
        })),
        Transform::from_xyz(0.0, 0.0, 0.0),
    ));

    // 2. Load real compiled `.ncchunk` (`rkyv + LZ4`) District 1 buildings if compiled in Phase 2!
    let chunks_dir = Path::new("data/compiled/v1a/chunks");
    let mut loaded_buildings = 0usize;
    if let Ok(entries) = fs::read_dir(chunks_dir) {
        let unit_box = meshes.add(Cuboid::new(1.0, 1.0, 1.0));
        let mat_shophouse = materials.add(StandardMaterial {
            base_color: Color::srgb(0.84, 0.80, 0.72),
            perceptual_roughness: 0.8,
            ..default()
        });
        let mat_alley = materials.add(StandardMaterial {
            base_color: Color::srgb(0.76, 0.81, 0.78),
            perceptual_roughness: 0.84,
            ..default()
        });
        let mat_tower = materials.add(StandardMaterial {
            base_color: Color::srgb(0.42, 0.67, 0.82),
            metallic: 0.35,
            perceptual_roughness: 0.3,
            ..default()
        });
        let mat_civic = materials.add(StandardMaterial {
            base_color: Color::srgb(0.90, 0.78, 0.54),
            perceptual_roughness: 0.75,
            ..default()
        });

        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("ncchunk") {
                continue;
            }
            if let Ok(bytes) = fs::read(&path)
                && let Ok(chunk) = decode_chunk(&bytes)
            {
                let ox = chunk.cx as f32 * CHUNK_SIZE_M as f32;
                let oz = chunk.cz as f32 * CHUNK_SIZE_M as f32;
                for b in &chunk.buildings {
                    if b.footprint_xz.len() < 3 {
                        continue;
                    }
                    let (mut min_x, mut max_x) = (f32::MAX, f32::MIN);
                    let (mut min_z, mut max_z) = (f32::MAX, f32::MIN);
                    for &[lx, lz] in &b.footprint_xz {
                        min_x = min_x.min(lx);
                        max_x = max_x.max(lx);
                        min_z = min_z.min(lz);
                        max_z = max_z.max(lz);
                    }
                    let w = (max_x - min_x).clamp(2.5, 180.0);
                    let d = (max_z - min_z).clamp(2.5, 180.0);
                    let cx = ox + (min_x + max_x) * 0.5;
                    let cz = oz + (min_z + max_z) * 0.5;
                    let mat = match b.archetype {
                        4 => mat_tower.clone(),
                        1 => mat_alley.clone(),
                        5 | 6 => mat_civic.clone(),
                        _ => mat_shophouse.clone(),
                    };
                    commands.spawn((
                        Mesh3d(unit_box.clone()),
                        MeshMaterial3d(mat),
                        Transform::from_xyz(cx, b.height_m * 0.5, cz)
                            .with_scale(Vec3::new(w, b.height_m, d)),
                    ));
                    loaded_buildings += 1;
                }
            }
        }
    }

    if loaded_buildings == 0 {
        // Fallback datum landmark when Phase 2 data has not been compiled yet
        commands.spawn((
            Mesh3d(meshes.add(Cuboid::new(28.0, 14.0, 28.0))),
            MeshMaterial3d(materials.add(StandardMaterial {
                base_color: Color::srgb(0.88, 0.78, 0.56),
                perceptual_roughness: 0.75,
                ..default()
            })),
            Transform::from_xyz(0.0, 7.0, 0.0),
        ));
    }

    // 4. Tropical Saigon Morning Sunlight (high solar elevation ~10.77° N latitude)
    commands.spawn((
        DirectionalLight {
            illuminance: 32_000.0,
            shadow_maps_enabled: true,
            color: Color::srgb(1.0, 0.96, 0.89),
            ..default()
        },
        Transform::from_xyz(60.0, 110.0, 45.0).looking_at(Vec3::ZERO, Vec3::Y),
    ));

    // 5. Observer 3D Camera
    let initial_transform =
        Transform::from_xyz(-45.0, 38.0, 65.0).looking_at(Vec3::new(15.0, 6.0, -5.0), Vec3::Y);
    let (yaw, pitch, _) = initial_transform.rotation.to_euler(EulerRot::YXZ);
    commands.spawn((
        Camera3d::default(),
        initial_transform,
        ObserverCamera {
            yaw,
            pitch,
            base_speed_mps: 25.0,
        },
    ));
}

fn setup_telemetry_hud(mut commands: Commands) {
    commands.spawn((
        Text::new("NaviCity — Initializing Telemetry..."),
        TextFont {
            font_size: FontSize::Px(16.0),
            ..default()
        },
        TextColor(Color::WHITE),
        Node {
            position_type: PositionType::Absolute,
            top: Val::Px(12.0),
            left: Val::Px(12.0),
            ..default()
        },
        TelemetryText,
    ));
}

fn tick_sim_clock(mut clock: ResMut<SimClockRes>) {
    clock.0.advance_fixed_tick();
}

fn update_observer_camera(
    time: Res<Time>,
    keys: Res<ButtonInput<KeyCode>>,
    mouse_buttons: Res<ButtonInput<MouseButton>>,
    mouse_motion: Res<AccumulatedMouseMotion>,
    mut origin: ResMut<FloatingOriginRes>,
    mut query: Query<(&mut Transform, &mut ObserverCamera)>,
) {
    let dt = time.delta_secs();
    for (mut transform, mut cam) in &mut query {
        if mouse_buttons.pressed(MouseButton::Right) {
            let delta = mouse_motion.delta;
            cam.yaw -= delta.x * 0.003;
            cam.pitch = (cam.pitch - delta.y * 0.003).clamp(-1.50, 1.50);
            transform.rotation = Quat::from_euler(EulerRot::YXZ, cam.yaw, cam.pitch, 0.0);
        }

        let mut dir = Vec3::ZERO;
        if keys.pressed(KeyCode::KeyW) {
            dir += *transform.forward();
        }
        if keys.pressed(KeyCode::KeyS) {
            dir -= *transform.forward();
        }
        if keys.pressed(KeyCode::KeyD) {
            dir += *transform.right();
        }
        if keys.pressed(KeyCode::KeyA) {
            dir -= *transform.right();
        }
        if keys.pressed(KeyCode::KeyE) || keys.pressed(KeyCode::Space) {
            dir += Vec3::Y;
        }
        if keys.pressed(KeyCode::KeyQ) || keys.pressed(KeyCode::ControlLeft) {
            dir -= Vec3::Y;
        }

        let speed = if keys.pressed(KeyCode::ShiftLeft) {
            cam.base_speed_mps * 4.0
        } else {
            cam.base_speed_mps
        };

        if dir.length_squared() > 0.0 {
            transform.translation += dir.normalize() * speed * dt;
        }

        let world_pos = WorldPos::new(
            f64::from(transform.translation.x),
            f64::from(transform.translation.y),
            f64::from(transform.translation.z),
        );
        origin.0.update_for_camera(world_pos);
    }
}

fn update_telemetry_hud(
    diagnostics: Res<DiagnosticsStore>,
    clock: Res<SimClockRes>,
    plan: Res<HardwarePlanRes>,
    origin: Res<FloatingOriginRes>,
    cam_q: Query<&Transform, With<ObserverCamera>>,
    mut hud_q: Query<&mut Text, With<TelemetryText>>,
) {
    let fps = diagnostics
        .get(&FrameTimeDiagnosticsPlugin::FPS)
        .and_then(|d| d.smoothed())
        .unwrap_or(0.0);

    let cam_pos = cam_q
        .single()
        .map(|t| t.translation)
        .unwrap_or(Vec3::ZERO);

    for mut text in &mut hud_q {
        **text = format!(
            "NaviCity Wave 1 | FPS: {fps:.1} | Saigon Time: {} (Day {})\n\
             Profile: {:?} ({} CPUs: C={} / AC={} / IO={})\n\
             WorldPos: ({:.1}m E, {:.1}m Y, {:.1}m S) | Chunk: ({}, {})\n\
             Controls: WASD + Q/E Move | Shift Boost | Right-Click Look",
            clock.0.format_hhmmss(),
            clock.0.day_index,
            plan.0.profile,
            plan.0.logical_cpus,
            plan.0.compute_threads,
            plan.0.async_compute_threads,
            plan.0.io_threads,
            cam_pos.x,
            cam_pos.y,
            cam_pos.z,
            origin.0.active_chunk.cx,
            origin.0.active_chunk.cz,
        );
    }
}
