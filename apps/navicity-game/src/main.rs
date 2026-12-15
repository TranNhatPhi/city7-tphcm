//! `navicity-game` — NaviCity 3D Open-World Runtime (Bevy 0.20).
//!
//! Wave 1 Foundation:
//! - Automatic 36-thread `TaskPoolOptions` partitioning (`Workstation128G` / `Consumer16G`)
//! - Ben Thanh Market origin (`SAIGON_DATUM_UTM48N`) 1:1 metric 3D reference scene
//! - Smooth 3D Observer Camera (WASD + Q/E + Shift boost + Right-Mouse look)
//! - Live Telemetry HUD (FPS, SimClock, WorldPos, ChunkCoord, Hardware Profile)

use bevy::{
    app::{TaskPoolOptions, TaskPoolPlugin, TaskPoolThreadAssignmentPolicy},
    diagnostic::{DiagnosticsStore, FrameTimeDiagnosticsPlugin},
    input::mouse::AccumulatedMouseMotion,
    prelude::*,
    window::WindowResolution,
};
use navicity_core::{SimClock, ThreadPoolPlan, WorldPos, coords::CHUNK_SIZE_M};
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
    let task_pool_options = build_task_pool_options(&plan);

    App::new()
        .insert_resource(HardwarePlanRes(plan))
        .insert_resource(SimClockRes(SimClock::default()))
        .insert_resource(FloatingOriginRes(FloatingOrigin::default()))
        .insert_resource(ClearColor(Color::srgb(0.55, 0.76, 0.94))) // Tropical Saigon morning sky
        .add_plugins((
            DefaultPlugins
                .set(TaskPoolPlugin { task_pool_options })
                .set(WindowPlugin {
                    primary_window: Some(Window {
                        title: "NaviCity — TP.HCM 3D Open-World & Digital Twin (Wave 1)".into(),
                        resolution: WindowResolution::new(1600, 900),
                        ..default()
                    }),
                    ..default()
                }),
            FrameTimeDiagnosticsPlugin::default(),
        ))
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
    // 1. Chunk (0, 0) reference ground plane (256m x 256m) centered around Ben Thanh datum
    let chunk_size = CHUNK_SIZE_M as f32;
    commands.spawn((
        Mesh3d(meshes.add(Plane3d::default().mesh().size(chunk_size, chunk_size))),
        MeshMaterial3d(materials.add(StandardMaterial {
            base_color: Color::srgb(0.24, 0.25, 0.27), // Asphalt base
            perceptual_roughness: 0.85,
            ..default()
        })),
        Transform::from_xyz(0.0, 0.0, 0.0),
    ));

    // 2. Ben Thanh Datum Landmark Marker at (0, 0, 0) (1:1 scale placeholder massing)
    commands.spawn((
        Mesh3d(meshes.add(Cuboid::new(28.0, 14.0, 28.0))),
        MeshMaterial3d(materials.add(StandardMaterial {
            base_color: Color::srgb(0.88, 0.78, 0.56), // Warm Saigon ochre facade
            perceptual_roughness: 0.75,
            ..default()
        })),
        Transform::from_xyz(0.0, 7.0, 0.0),
    ));

    // 3. Sample Saigon Shophouse ("Nhà ống") row along East axis (+X) — 4.2m frontage each
    let shophouse_mesh = meshes.add(Cuboid::new(4.0, 13.5, 16.0));
    let palette = [
        Color::srgb(0.84, 0.81, 0.73),
        Color::srgb(0.75, 0.82, 0.78),
        Color::srgb(0.86, 0.75, 0.68),
        Color::srgb(0.78, 0.79, 0.83),
    ];
    for i in 0..10 {
        let color = palette[i % palette.len()];
        commands.spawn((
            Mesh3d(shophouse_mesh.clone()),
            MeshMaterial3d(materials.add(StandardMaterial {
                base_color: color,
                perceptual_roughness: 0.8,
                ..default()
            })),
            Transform::from_xyz(35.0 + i as f32 * 4.3, 6.75, -24.0),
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
