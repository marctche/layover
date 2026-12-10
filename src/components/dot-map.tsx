"use client";

import { geoContains, geoDistance, geoGraticule, geoMercator, geoPath, type GeoProjection } from "d3-geo";
import type { Feature, FeatureCollection, MultiPolygon, Polygon } from "geojson";
import { useMemo } from "react";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import world from "world-atlas/countries-110m.json";

// A deterministic dot-matrix map: land as a uniform grid of dots, trip countries darker, drawn
// with d3-geo over Natural Earth. The SVG carries only dots and hit areas; labels are HTML laid
// over it by percentage so text stays at a readable size on every screen. Markers are placed
// from real catalog coordinates, and no route line is ever drawn here.

const VIEW_W = 900;
const VIEW_H = 640;
const STEP = 11;

const topology = world as unknown as Topology;
const countries = feature(topology, topology.objects.countries as GeometryCollection) as FeatureCollection<
  Polygon | MultiPolygon,
  { name: string }
>;

type Box = [number, number, number, number]; // minLng, minLat, maxLng, maxLat
interface Part {
  feature: Feature<Polygon | MultiPolygon, { name: string }>;
  polygons: { geometry: Polygon; box: Box }[];
}

function boxOf(rings: number[][][]): Box {
  let a = 180, b = 90, c = -180, d = -90;
  for (const ring of rings) for (const [x, y] of ring as [number, number][]) {
    if (x < a) a = x;
    if (y < b) b = y;
    if (x > c) c = x;
    if (y > d) d = y;
  }
  return [a, b, c, d];
}

const PARTS: Part[] = countries.features.map((f) => {
  const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  return {
    feature: f,
    polygons: polys.map((coordinates) => ({ geometry: { type: "Polygon", coordinates } as Polygon, box: boxOf(coordinates) })),
  };
});

function partAt(lng: number, lat: number): Part | null {
  for (const p of PARTS) {
    for (const poly of p.polygons) {
      const [a, b, c, d] = poly.box;
      if (lng < a || lng > c || lat < b || lat > d) continue;
      if (geoContains(poly.geometry, [lng, lat])) return p;
    }
  }
  return null;
}

export interface MapMarker {
  id: string;
  label: string;
  sub?: string;
  lat: number;
  lng: number;
  tone: "plan" | "waiting" | "pinned";
  countryCode?: string | null;
}

export interface DotMapProps {
  markers: MapMarker[];
  /** Origin airport, drawn as a quiet pointer when it lies outside the frame. */
  origin?: { code: string; lat: number; lng: number } | null;
  onCountryClick?: (code: string) => void;
  onMarkerClick?: (id: string) => void;
  label?: string;
}

function fit(markers: MapMarker[]): GeoProjection {
  const projection = geoMercator();
  const points = markers.map((m) => [m.lng, m.lat] as [number, number]);
  if (points.length === 0) {
    return projection.fitExtent([[40, 40], [VIEW_W - 40, VIEW_H - 40]], { type: "Sphere" });
  }
  // Pad the extent with ghost points so labels have room and a single city is not zoomed to a pixel.
  const lngs = points.map((p) => p[0]);
  const lats = points.map((p) => p[1]);
  const padLng = Math.max(6, (Math.max(...lngs) - Math.min(...lngs)) * 0.18);
  const padLat = Math.max(5, (Math.max(...lats) - Math.min(...lats)) * 0.18);
  const box: [number, number][] = [
    [Math.min(...lngs) - padLng, Math.min(...lats) - padLat],
    [Math.max(...lngs) + padLng, Math.max(...lats) + padLat],
  ];
  return projection.fitExtent([[150, 50], [VIEW_W - 130, VIEW_H - 50]], {
    type: "MultiPoint",
    coordinates: box,
  });
}

export function DotMap({ markers, origin, onCountryClick, onMarkerClick, label = "Trip map" }: DotMapProps) {
  const model = useMemo(() => {
    const projection = fit(markers);
    const path = geoPath(projection);

    // Which countries the trip touches, found from the marker coordinates themselves.
    const tripParts = new Map<Part, string[]>();
    for (const m of markers) {
      const p = partAt(m.lng, m.lat);
      if (p) tripParts.set(p, [...(tripParts.get(p) ?? []), m.id]);
    }

    const dots: { x: number; y: number; trip: boolean }[] = [];
    for (let y = STEP / 2; y < VIEW_H; y += STEP) {
      for (let x = STEP / 2; x < VIEW_W; x += STEP) {
        const ll = projection.invert?.([x, y]);
        if (!ll || Math.abs(ll[1]) > 80) continue;
        const p = partAt(ll[0], ll[1]);
        if (p) dots.push({ x, y, trip: tripParts.has(p) });
      }
    }

    // Place markers. Cities closer than a label height (Hong Kong and Shenzhen, about 30 km
    // apart) are nudged apart vertically so both labels stay readable.
    const placed: { m: MapMarker; x: number; y: number }[] = [];
    for (const m of markers) {
      const pt = projection([m.lng, m.lat]);
      if (!pt) continue;
      const [x] = pt;
      let y = pt[1];
      for (let guard = 0; guard < 8; guard++) {
        const clash = placed.find((q) => Math.abs(q.x - x) < 130 && Math.abs(q.y - y) < 40);
        if (!clash) break;
        y = clash.y - 42;
      }
      placed.push({ m, x, y });
    }

    const hits = [...tripParts.entries()].map(([part, ids]) => {
      const first = markers.find((m) => m.id === ids[0]);
      return { name: part.feature.properties.name, d: path(part.feature) ?? "", code: first?.countryCode ?? "" };
    });

    const graticule = path(geoGraticule().step([10, 10])()) ?? "";

    // 500 km scale bar, measured from the projection at the frame centre.
    const centre = projection.invert?.([VIEW_W / 2, VIEW_H / 2]) ?? [0, 0];
    const a = projection(centre as [number, number]) ?? [0, 0];
    const b = projection([centre[0] + 1, centre[1]]) ?? [0, 0];
    const km = geoDistance(centre as [number, number], [centre[0] + 1, centre[1]]) * 6371;
    const px500 = Math.hypot(b[0] - a[0], b[1] - a[1]) * (500 / km);

    let originPoint: { x: number; y: number; angle: number } | null = null;
    if (origin) {
      const o = projection([origin.lng, origin.lat]);
      if (o) {
        const inside = o[0] > 0 && o[0] < VIEW_W && o[1] > 0 && o[1] < VIEW_H;
        if (!inside) {
          const angle = Math.atan2(o[1] - VIEW_H / 2, o[0] - VIEW_W / 2);
          originPoint = { x: 40, y: 44, angle };
        }
      }
    }
    return { dots, placed, hits, graticule, px500, originPoint };
  }, [markers, origin]);

  const pct = (v: number, total: number) => `${((v / total) * 100).toFixed(3)}%`;

  return (
    <div className="map-panel relative" style={{ aspectRatio: `${VIEW_W} / ${VIEW_H}` }}>
      <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="absolute inset-0 h-full w-full" role="group" aria-label={label}>
        <path d={model.graticule} fill="none" stroke="oklch(0.898 0.005 85)" strokeWidth="1" />
        {model.dots.map((d, i) => (
          <circle key={i} cx={d.x} cy={d.y} r={d.trip ? 1.7 : 1.2} fill={d.trip ? "oklch(0.36 0.003 85)" : "oklch(0.78 0.006 85)"} />
        ))}
        {model.hits.map((h) => (
          <path
            key={h.name}
            d={h.d}
            className="map-hit"
            role="button"
            tabIndex={0}
            aria-label={`Show cities in ${h.name}`}
            onClick={() => onCountryClick?.(h.code)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onCountryClick?.(h.code);
              }
            }}
          />
        ))}
        <g transform={`translate(${VIEW_W - 40 - model.px500}, ${VIEW_H - 36})`}>
          <path d={`M0 0H${model.px500}M0 -4V4M${model.px500} -4V4`} stroke="oklch(0.36 0.003 85)" fill="none" />
        </g>
      </svg>
      <span className="mono label absolute" style={{ right: 40, bottom: 44 }}>500 km</span>

      {model.placed.map(({ m, x, y }) => (
        <button
          key={m.id}
          type="button"
          onClick={() => onMarkerClick?.(m.id)}
          className="absolute flex -translate-y-1/2 items-center gap-1.5 text-left"
          style={{ left: pct(x, VIEW_W), top: pct(y, VIEW_H) }}
          aria-label={`${m.label}${m.sub ? `, ${m.sub}` : ""}`}
        >
          <span
            aria-hidden="true"
            className="-ml-[5px] inline-block h-[10px] w-[10px] shrink-0 rounded-full"
            style={
              m.tone === "waiting"
                ? { border: "2px solid var(--olive)", background: "var(--paper)" }
                : m.tone === "pinned"
                  ? { background: "var(--ink)", boxShadow: "0 0 0 3px var(--paper), 0 0 0 4.5px var(--ink)" }
                  : { background: "var(--ink)" }
            }
          />
          <span className="leading-tight" style={{ textShadow: "0 0 3px var(--vellum), 0 0 3px var(--vellum), 0 0 6px var(--vellum)" }}>
            <span className="block text-[0.9rem] font-medium">{m.label}</span>
            {m.sub ? (
              <span className="block text-xs max-sm:hidden" style={{ color: m.tone === "waiting" ? "var(--olive)" : "var(--ink-muted)" }}>
                {m.sub}
              </span>
            ) : null}
          </span>
        </button>
      ))}

      {origin && model.originPoint ? (
        <p className="absolute left-4 top-3 flex items-center gap-2 text-xs text-ink-muted">
          <svg width="14" height="14" viewBox="-7 -7 14 14" aria-hidden="true" style={{ transform: `rotate(${model.originPoint.angle}rad)` }}>
            <path d="M-5 -4L6 0L-5 4L-3 0Z" fill="currentColor" />
          </svg>
          <span>
            Flies out of <span className="mono font-semibold text-ink">{origin.code}</span>
          </span>
        </p>
      ) : null}
    </div>
  );
}
