"use client";

import { DotMap, type MapMarker } from "@/components/dot-map";

export function HomeMap({ markers }: { markers: MapMarker[] }) {
  return <DotMap markers={markers} label="Map of your trip cities" />;
}
