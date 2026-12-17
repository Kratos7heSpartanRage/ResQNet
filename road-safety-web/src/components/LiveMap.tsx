import { useEffect, useRef } from 'react';
import L from 'leaflet';
import {
  type Coordinates,
  type GridCoverageItem,
  type ResponderSummary,
  BENGALURU_DEFAULT_CENTER,
} from '@samplewave-51bit/dispatch-core';
import type { RepositioningRecommendation } from '../types/optimization';

interface LiveMapProps {
  center?: Coordinates;
  zoom?: number;
  grids?: GridCoverageItem[];
  responders?: ResponderSummary[];
  incidentLocation?: Coordinates | null;
  approximateLocation?: Coordinates | null;
  repositioningVectors?: RepositioningRecommendation[];
  allowPinDrop?: boolean;
  onPinDrop?: (coords: Coordinates) => void;
  ariaLabel?: string;
  heightClassName?: string;
}

export function LiveMap({
  center = BENGALURU_DEFAULT_CENTER,
  zoom = 12,
  grids = [],
  responders = [],
  incidentLocation = null,
  approximateLocation = null,
  repositioningVectors = [],
  allowPinDrop = false,
  onPinDrop,
  ariaLabel = 'Interactive emergency response map',
  heightClassName = 'h-72 md:h-96',
}: LiveMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const onPinDropRef = useRef(onPinDrop);
  onPinDropRef.current = onPinDrop;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    try {
      const map = L.map(el, {
        center: [center.latitude, center.longitude],
        zoom,
        zoomControl: true,
        attributionControl: false,
      });

      const tileUrl =
        import.meta.env.VITE_MAP_TILE_URL ??
        'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

      L.tileLayer(tileUrl, {
        maxZoom: 19,
      }).addTo(map);

      const group = L.layerGroup().addTo(map);
      mapRef.current = map;
      layerGroupRef.current = group;
    } catch {
      // Gracefully handle non-layout environments such as jsdom tests
    }

    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerGroupRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handleClick = (e: L.LeafletMouseEvent) => {
      if (!allowPinDrop || !onPinDropRef.current) return;
      onPinDropRef.current({
        latitude: Number(e.latlng.lat.toFixed(6)),
        longitude: Number(e.latlng.lng.toFixed(6)),
        accuracyMeters: 15,
      });
    };

    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
    };
  }, [allowPinDrop]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    for (const grid of grids) {
      if (grid.boundaryGeoJson.length < 3) continue;
      const color = grid.isUnderstaffed ? '#C62828' : '#2E7D32';
      const fillOpacity = grid.isUnderstaffed ? 0.25 : 0.14;
      const polygon = L.polygon(grid.boundaryGeoJson, {
        color,
        weight: grid.isUnderstaffed ? 2.5 : 1.5,
        fillColor: color,
        fillOpacity,
      });
      polygon.bindTooltip(
        `${grid.name ?? grid.gridId}: ${grid.availableAmbulances}/${grid.minAmbulances} AVAILABLE${
          grid.isUnderstaffed ? ' (UNDERSTAFFED)' : ''
        }`,
      );
      polygon.addTo(group);
    }

    for (const vec of repositioningVectors) {
      const line = L.polyline([vec.fromCoords, vec.toCoords], {
        color: '#0277BD',
        weight: 3,
        dashArray: '8 6',
      });
      line.bindTooltip(
        `Move ${vec.ambulanceName}: ${vec.fromZoneName} → ${vec.toZoneName} (-${vec.expectedResponseGainSec}s ETA)`,
      );
      line.addTo(group);
    }

    for (const r of responders) {
      if (!r.currentLocation) continue;
      const isAvail = r.operationalStatus === 'AVAILABLE';
      const isBusy =
        r.operationalStatus === 'DISPATCHED' ||
        r.operationalStatus === 'EN_ROUTE_TO_SCENE' ||
        r.operationalStatus === 'ON_SCENE' ||
        r.operationalStatus === 'TRANSPORTING';
      const fill = isAvail ? '#2E7D32' : isBusy ? '#0277BD' : '#ED6C02';
      const marker = L.circleMarker(
        [r.currentLocation.latitude, r.currentLocation.longitude],
        {
          radius: r.responderType === 'AMBULANCE' ? 7 : 5,
          color: '#FFFFFF',
          weight: 2,
          fillColor: fill,
          fillOpacity: 0.95,
        },
      );
      marker.bindTooltip(`${r.name} • ${r.operationalStatus}`);
      marker.addTo(group);
    }

    if (approximateLocation && !incidentLocation) {
      L.circle([approximateLocation.latitude, approximateLocation.longitude], {
        radius: 450,
        color: '#ED6C02',
        weight: 2,
        fillColor: '#ED6C02',
        fillOpacity: 0.18,
      })
        .bindTooltip('Approximate SOS H3 Zone')
        .addTo(group);
    }

    if (incidentLocation) {
      const pin = L.circleMarker([incidentLocation.latitude, incidentLocation.longitude], {
        radius: 10,
        color: '#FFFFFF',
        weight: 3,
        fillColor: '#C62828',
        fillOpacity: 1,
      });
      pin.bindTooltip('Crash Incident Pin');
      pin.addTo(group);
    }
  }, [grids, responders, incidentLocation, approximateLocation, repositioningVectors]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const target = incidentLocation ?? approximateLocation ?? center;
    map.setView([target.latitude, target.longitude], map.getZoom(), { animate: false });
  }, [center.latitude, center.longitude, incidentLocation?.latitude, incidentLocation?.longitude]);

  return (
    <div className="relative isolate z-0 overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-sm)]">
      <div
        ref={containerRef}
        role="region"
        aria-label={ariaLabel}
        className={`w-full ${heightClassName}`}
      />
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-xs text-[var(--color-text-secondary)]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#C62828]" />
            SOS / Understaffed (&lt;2)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#2E7D32]" />
            Ready Grid (&ge;2) / Available Unit
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-[#0277BD]" />
            Dispatched / En Route
          </span>
          {repositioningVectors.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 bg-[#0277BD]" />
              MILP Rebalance
            </span>
          )}
        </div>
        {allowPinDrop && (
          <span className="font-semibold text-[var(--color-primary)]">
            Tap map to adjust SOS pin
          </span>
        )}
      </div>
    </div>
  );
}
