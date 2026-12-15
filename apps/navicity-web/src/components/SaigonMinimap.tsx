"use client";

import { useEffect, useRef } from "react";
import type {
  PlayerHudTelemetry,
  SaigonWebScene,
  SidewalkStallDto,
  VehicleAgentDto,
} from "@/types/navicity";

interface SaigonMinimapProps {
  sceneData: SaigonWebScene | null;
  playerHud: PlayerHudTelemetry;
  vehiclesRef: React.MutableRefObject<VehicleAgentDto[]>;
  stallsRef: React.MutableRefObject<SidewalkStallDto[]>;
  waypoint: { x: number; z: number; label: string; color: string } | null;
  routePoints?: [number, number][] | null;
  routeDistanceM?: number | null;
}

/**
 * GTA 5-style live GPS Minimap Radar anchored to player position (heading-up / north-up clean radar).
 * Draws real projected OSM Saigon roads, rivers, nearby traffic, sidewalk stalls & glowing A* Turn-by-Turn GPS route!
 */
export default function SaigonMinimap({
  sceneData,
  playerHud,
  vehiclesRef,
  stallsRef,
  waypoint,
  routePoints = null,
  routeDistanceM = null,
}: SaigonMinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playerRef = useRef(playerHud);
  playerRef.current = playerHud;
  const waypointRef = useRef(waypoint);
  waypointRef.current = waypoint;
  const routePointsRef = useRef(routePoints);
  routePointsRef.current = routePoints;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    const cx = W * 0.5;
    const cy = H * 0.5;
    const RANGE_M = 420; // Show 840m x 840m around player
    const SCALE = (W * 0.5) / RANGE_M;

    let rafId = 0;
    let lastDraw = 0;

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);
      if (now - lastDraw < 50) return; // Smooth 20 Hz radar refresh
      lastDraw = now;

      const p = playerRef.current;
      const px = p.x;
      const pz = p.z;
      const yawRad = (p.headingDeg * Math.PI) / 180;

      // Dark tactical GTA radar background
      ctx.fillStyle = "#0b1324";
      ctx.fillRect(0, 0, W, H);

      // Subtle radar range rings
      ctx.strokeStyle = "rgba(56, 189, 248, 0.12)";
      ctx.lineWidth = 1;
      for (const r of [42, 84]) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }

      const toMapX = (wx: number) => cx + (wx - px) * SCALE;
      const toMapY = (wz: number) => cy + (wz - pz) * SCALE;

      if (sceneData) {
        // 1. Waterways (Saigon River & Nhieu Loc canal)
        ctx.fillStyle = "rgba(14, 116, 144, 0.55)";
        for (const w of sceneData.waterways) {
          if (w.points_xz.length < 3) continue;
          ctx.beginPath();
          let anyIn = false;
          for (let i = 0; i < w.points_xz.length; i++) {
            const mx = toMapX(w.points_xz[i][0]);
            const my = toMapY(w.points_xz[i][1]);
            if (mx > -80 && mx < W + 80 && my > -80 && my < H + 80) anyIn = true;
            if (i === 0) ctx.moveTo(mx, my);
            else ctx.lineTo(mx, my);
          }
          if (anyIn) {
            ctx.closePath();
            ctx.fill();
          }
        }

        // 2. Parks
        ctx.fillStyle = "rgba(34, 197, 94, 0.28)";
        for (const pk of sceneData.parks) {
          if (pk.points_xz.length < 3) continue;
          const fx = pk.points_xz[0][0];
          const fz = pk.points_xz[0][1];
          if (Math.abs(fx - px) > RANGE_M + 250 || Math.abs(fz - pz) > RANGE_M + 250) continue;
          ctx.beginPath();
          for (let i = 0; i < pk.points_xz.length; i++) {
            const mx = toMapX(pk.points_xz[i][0]);
            const my = toMapY(pk.points_xz[i][1]);
            if (i === 0) ctx.moveTo(mx, my);
            else ctx.lineTo(mx, my);
          }
          ctx.closePath();
          ctx.fill();
        }

        // 3. Real OSM Roads & Saigon Alleys within radar radius
        for (let i = 0; i < sceneData.roads.length; i++) {
          const road = sceneData.roads[i];
          const pts = road.points_xz;
          if (pts.length < 2) continue;
          const x0 = pts[0][0];
          const z0 = pts[0][1];
          if (Math.abs(x0 - px) > RANGE_M + 180 || Math.abs(z0 - pz) > RANGE_M + 180) continue;

          if (road.road_class === "C0Arterial") {
            ctx.strokeStyle = "rgba(226, 232, 240, 0.65)";
            ctx.lineWidth = 2.4;
          } else if (road.road_class === "C1UrbanStreet") {
            ctx.strokeStyle = "rgba(148, 163, 184, 0.5)";
            ctx.lineWidth = 1.6;
          } else if (road.road_class === "C2CarAlley" || road.road_class === "C3BikeAlley") {
            ctx.strokeStyle = "rgba(100, 116, 139, 0.35)";
            ctx.lineWidth = 0.9;
          } else {
            continue;
          }

          ctx.beginPath();
          for (let j = 0; j < pts.length; j++) {
            const mx = toMapX(pts[j][0]);
            const my = toMapY(pts[j][1]);
            if (j === 0) ctx.moveTo(mx, my);
            else ctx.lineTo(mx, my);
          }
          ctx.stroke();
        }
      }

      // 4. Open Sidewalk Stalls (warm orange café dots)
      const stalls = stallsRef.current;
      ctx.fillStyle = "#fb923c";
      for (let i = 0; i < stalls.length; i++) {
        const sx = toMapX(stalls[i].x);
        const sy = toMapY(stalls[i].z);
        if (sx < 0 || sx > W || sy < 0 || sy > H) continue;
        ctx.fillRect(sx - 1.5, sy - 1.5, 3, 3);
      }

      // 5. Nearby Live Traffic Dots
      const vehs = vehiclesRef.current;
      ctx.fillStyle = "rgba(250, 204, 21, 0.55)";
      for (let i = 0; i < vehs.length; i += 2) {
        const vx = toMapX(vehs[i].x);
        const vy = toMapY(vehs[i].z);
        if (vx < 0 || vx > W || vy < 0 || vy > H) continue;
        ctx.fillRect(vx - 1, vy - 1, 2, 2);
      }

      // 6. Active GTA V A* Turn-by-Turn Purple GPS Route + Pulsing Target Beacon
      const wp = waypointRef.current;
      const routePts = routePointsRef.current;
      if (wp) {
        const rawX = toMapX(wp.x);
        const rawY = toMapY(wp.z);
        // Clamp marker to radar rim if outside current zoom window
        const dx = rawX - cx;
        const dy = rawY - cy;
        const maxR = Math.min(cx, cy) - 10;
        const distPx = Math.hypot(dx, dy);
        const drawX = distPx > maxR ? cx + (dx / distPx) * maxR : rawX;
        const drawY = distPx > maxR ? cy + (dy / distPx) * maxR : rawY;

        ctx.save();
        if (routePts && routePts.length >= 2) {
          // Real A* road-snapped GTA V purple GPS polyline (outer neon glow + crisp core)
          ctx.lineCap = "round";
          ctx.lineJoin = "round";

          ctx.strokeStyle = "rgba(168, 85, 247, 0.45)";
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          for (let i = 0; i < routePts.length; i++) {
            ctx.lineTo(toMapX(routePts[i][0]), toMapY(routePts[i][1]));
          }
          ctx.stroke();

          ctx.strokeStyle = "#d946ef";
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          for (let i = 0; i < routePts.length; i++) {
            ctx.lineTo(toMapX(routePts[i][0]), toMapY(routePts[i][1]));
          }
          ctx.stroke();
        } else {
          ctx.strokeStyle = wp.color;
          ctx.lineWidth = 2.2;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(drawX, drawY);
          ctx.stroke();
        }
        ctx.restore();

        const pulse = 5 + Math.sin(now * 0.008) * 2.5;
        ctx.beginPath();
        ctx.arc(drawX, drawY, pulse, 0, Math.PI * 2);
        ctx.strokeStyle = wp.color;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(drawX, drawY, 4, 0, Math.PI * 2);
        ctx.fillStyle = wp.color;
        ctx.fill();
      }

      // 7. Player Directional GTA Arrow (Center of Radar)
      // Note: WorldPos +X is East (right), +Z is South (down), heading = atan2(dx, dz) -> forward is (sin(yaw), cos(yaw))
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.atan2(Math.cos(yawRad), Math.sin(yawRad)) + Math.PI / 2);
      ctx.fillStyle = "#38bdf8";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(6, 7);
      ctx.lineTo(0, 4);
      ctx.lineTo(-6, 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // North indicator
      ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
      ctx.fillRect(cx - 8, 3, 16, 13);
      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold 9px monospace";
      ctx.textAlign = "center";
      ctx.fillText("N", cx, 13);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [sceneData, vehiclesRef, stallsRef]);

  const distM = waypoint
    ? routeDistanceM && routeDistanceM > 5
      ? Math.round(routeDistanceM)
      : Math.round(Math.hypot(waypoint.x - playerHud.x, waypoint.z - playerHud.z))
    : null;

  return (
    <div className="pointer-events-auto overflow-hidden rounded-xl border-2 border-slate-600/80 bg-slate-950/90 shadow-2xl backdrop-blur-md">
      <canvas ref={canvasRef} width={186} height={134} className="block" />
      <div className="flex items-center justify-between border-t border-slate-800 bg-slate-900/95 px-2.5 py-1 text-[10px]">
        <span className="truncate font-semibold text-sky-300">
          {waypoint ? waypoint.label : "GPS Tự Do · TP.HCM"}
        </span>
        {distM !== null && (
          <span className="ml-2 shrink-0 font-mono font-bold text-amber-300">
            {distM >= 1000 ? `${(distM / 1000).toFixed(2)}km` : `${distM}m`}
          </span>
        )}
      </div>
    </div>
  );
}
