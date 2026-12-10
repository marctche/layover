"use client";

import { DotMap, type MapMarker } from "@/components/dot-map";

/** The hero map: clicking a highlighted country or a city marker jumps to it in the Cities section. */
export function WorkspaceMap({ markers, origin }: { markers: MapMarker[]; origin: { code: string; lat: number; lng: number } | null }) {
  const go = (id: string) => {
    window.location.hash = id;
    // A hash that is already set does not fire hashchange, so nudge the listener as well.
    window.dispatchEvent(new Event("layover:focus"));
  };
  return (
    <div id="trip-map">
      <DotMap
        markers={markers}
        origin={origin}
        label="Map of the trip's cities"
        onCountryClick={(code) => go(`country-${code || "other"}`)}
        onMarkerClick={(id) => go(`city-${id}`)}
      />
    </div>
  );
}
