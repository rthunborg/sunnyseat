import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { StrictMode, type ReactNode } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import type * as maplibregl from 'maplibre-gl';
import { MapInstanceProvider, useMapInstance } from '@/lib/contexts/MapInstanceContext';
import { MapSelectionProvider } from '@/lib/contexts/MapSelectionContext';
import { VenuePinLayer } from '@/components/custom/map/VenuePinLayer';
import { UserLocationLayer } from '@/components/custom/map/UserLocationLayer';

const messages = {
  map: {
    tileLoadFailed: 'Kunde inte ladda kartan.',
    zoomIn: 'Zooma in',
    zoomOut: 'Zooma ut',
    myLocation: 'Min plats',
  },
};

type Listeners = {
  load: Array<() => void>;
  error: Array<(e: maplibregl.ErrorEvent) => void>;
  sourcedata: Array<(e: maplibregl.MapSourceDataEvent) => void>;
};

function makeListeners(): Listeners {
  return { load: [], error: [], sourcedata: [] };
}

let activeListeners: Listeners = makeListeners();
let rendererReady = true;
const constructMap = vi.fn();
const removeMap = vi.fn();
const constructMarker = vi.fn();
const releaseProbe = vi.fn();
// Records every basemap-recolour call (layerId, paintProperty, value) so the
// recolour test can assert the water/green layers were retinted on load.
let paintPropertyCalls: Array<{ layerId: string; name: string; value: unknown }> = [];
// Layer ids the mocked style "has" — MapContainer only recolours layers that
// exist (resilient skip). Includes the real positron water/green ids.
const MOCK_STYLE_LAYER_IDS = new Set(['water', 'waterway', 'park', 'landcover_wood']);

vi.mock('@/lib/maplibre', () => {
  class MockMap {
    painter = rendererReady ? {} : undefined;
    constructor() {
      constructMap();
      activeListeners = makeListeners();
      paintPropertyCalls = [];
    }
    on(event: keyof Listeners, handler: () => void) {
      activeListeners[event].push(handler as never);
    }
    // The basemap recolour binds `map.once('load', …)` when the style is not
    // yet loaded; mirror `on` so the test can fire it via `activeListeners`.
    once(event: keyof Listeners, handler: () => void) {
      activeListeners[event].push(handler as never);
    }
    off() {}
    remove() { removeMap(); }
    getCanvas() {
      return document.createElement('canvas');
    }
    // Story 1.6 review P21: real maplibregl.Map exposes `areTilesLoaded()`;
    // any code path that checks "do we already have tiles?" before binding
    // a load listener (MapView.tsx) needs the method present on the mock.
    areTilesLoaded() {
      return false;
    }
    // Basemap recolour (2026-07-06): the style is not yet loaded at mount, so
    // MapContainer binds `once('load', …)` and recolours when it fires.
    isStyleLoaded() {
      return false;
    }
    getLayer(id: string) {
      return MOCK_STYLE_LAYER_IDS.has(id) ? { id } : undefined;
    }
    setPaintProperty(layerId: string, name: string, value: unknown) {
      paintPropertyCalls.push({ layerId, name, value });
    }
  }
  return {
    getMapLibre: () => ({ Map: MockMap, Marker: class { constructor() { constructMarker(); } } }),
  };
});

vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));

import { MapContainer } from '@/components/custom/map/MapContainer';

function makeWrapper() {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <NextIntlClientProvider locale="sv" messages={messages}>
        <MapInstanceProvider><MapSelectionProvider>
          {children}
        </MapSelectionProvider></MapInstanceProvider>
      </NextIntlClientProvider>
    );
  };
}

function fireLoad(): void {
  activeListeners.load.forEach((h) => h());
}

function fireTileError(): void {
  const errorEvent = {
    tile: {},
    error: { message: 'tile load failed' },
  } as unknown as maplibregl.ErrorEvent;
  activeListeners.error.forEach((h) => h(errorEvent));
}

// Story 1.6 review P30: MapContainer scopes `sourcedata` recovery to
// real tile sources only (sourceId in {openmaptiles, osm, tiles}) so
// successful style-source events don't zero the tile-failure counter.
// Tests must include the sourceId to exercise the recovery branch.
function fireSourceLoaded(sourceId: string = 'openmaptiles'): void {
  const event = {
    isSourceLoaded: true,
    sourceDataType: 'content',
    sourceId,
  } as unknown as maplibregl.MapSourceDataEvent;
  activeListeners.sourcedata.forEach((h) => h(event));
}

// Story 1.6 review P22: real MapLibre fires `sourcedata` with
// `sourceDataType: 'metadata'` first; the production handler skips that
// branch. Helper here exercises the metadata-skip path so a regression
// (e.g. metadata events accidentally clearing the failure count) gets
// caught.
function fireSourceMetadata(): void {
  const event = {
    isSourceLoaded: true,
    sourceDataType: 'metadata',
    sourceId: 'openmaptiles',
  } as unknown as maplibregl.MapSourceDataEvent;
  activeListeners.sourcedata.forEach((h) => h(event));
}

// Story 1.6 review P30: helper for "non-tile" source events (style /
// sprite / glyphs) — these MUST NOT clear the failure latch.
function fireStyleSourceLoaded(): void {
  const event = {
    isSourceLoaded: true,
    sourceDataType: 'content',
    sourceId: 'composite',
  } as unknown as maplibregl.MapSourceDataEvent;
  activeListeners.sourcedata.forEach((h) => h(event));
}

describe('<MapContainer />', () => {
  beforeEach(() => {
    activeListeners = makeListeners();
    rendererReady = true;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      getExtension: () => ({ loseContext: releaseProbe }),
    } as unknown as WebGL2RenderingContext);
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  function ContextProbe() {
    const { mapInstance, mapRef } = useMapInstance();
    return <span data-testid="map-context">{mapInstance || mapRef.current ? 'ready' : 'unavailable'}</span>;
  }

  it.each(['missing', 'throwing', 'partial', 'constructor'] as const)('fails closed for %s WebGL2 without attaching either marker layer or calling remove', (failure) => {
    const context = vi.mocked(HTMLCanvasElement.prototype.getContext);
    if (failure === 'missing') context.mockReturnValue(null);
    if (failure === 'throwing') context.mockImplementation(() => { throw new Error('WebGL unavailable'); });
    if (failure === 'partial') rendererReady = false;
    if (failure === 'constructor') {
      constructMap.mockImplementationOnce(() => { throw new Error('Renderer startup failed'); });
      vi.spyOn(console, 'error').mockImplementation(() => {});
    }
    const unavailable = vi.fn();
    const { getByTestId, getByRole, unmount } = render(<>
      <MapContainer onRendererUnavailable={unavailable} />
      <ContextProbe />
      <VenuePinLayer venues={[{ id: 'seed', slug: 'seed', name: 'Seed venue', lat: 57.7, lng: 11.97, sunStatus: 'Sunny', sunExposurePercent: 95, weatherGateState: 'not_gated', isPartner: false }]} />
      <UserLocationLayer status="success" coords={{ lat: 57.7, lng: 11.97 }} />
    </>, { wrapper: makeWrapper() });
    expect(getByRole('status')).toHaveTextContent('Kunde inte ladda kartan.');
    expect(getByTestId('map-container')).toHaveAttribute('inert');
    expect(getByTestId('map-context')).toHaveTextContent('unavailable');
    expect(unavailable).toHaveBeenCalledOnce();
    expect(constructMap).toHaveBeenCalledTimes(failure === 'partial' || failure === 'constructor' ? 1 : 0);
    expect(constructMarker).not.toHaveBeenCalled();
    expect(() => unmount()).not.toThrow();
    expect(removeMap).not.toHaveBeenCalled();
  });

  it('publishes the healthy map after releasing the probe and removes it on unmount', () => {
    const unavailable = vi.fn();
    const { getByTestId, unmount } = render(<><MapContainer onRendererUnavailable={unavailable} /><ContextProbe /></>, { wrapper: makeWrapper() });
    expect(releaseProbe).toHaveBeenCalledOnce();
    expect(releaseProbe.mock.invocationCallOrder[0]).toBeLessThan(constructMap.mock.invocationCallOrder[0]);
    expect(getByTestId('map-context')).toHaveTextContent('ready');
    expect(unavailable).not.toHaveBeenCalled();
    unmount();
    expect(removeMap).toHaveBeenCalledOnce();
  });
  it('does not repeat partial construction during StrictMode effect replay', () => {
    rendererReady = false;
    const unavailable = vi.fn();
    const { getByRole, unmount } = render(<StrictMode><MapContainer onRendererUnavailable={unavailable} /></StrictMode>, { wrapper: makeWrapper() });
    expect(getByRole('status')).toHaveTextContent('Kunde inte ladda kartan.');
    expect(constructMap).toHaveBeenCalledOnce();
    expect(unavailable).toHaveBeenCalledOnce();
    unmount();
    expect(removeMap).not.toHaveBeenCalled();
  });
  it('still checks the actual renderer after the temporary context release throws', () => {
    releaseProbe.mockImplementationOnce(() => { throw new Error('probe already lost'); });
    const { getByTestId, queryByRole } = render(<><MapContainer /><ContextProbe /></>, { wrapper: makeWrapper() });
    expect(getByTestId('map-context')).toHaveTextContent('ready');
    expect(queryByRole('status')).toBeNull();
  });
  it('does not render the live-region status fallback while tiles are loading', () => {
    const { queryByRole } = render(<MapContainer />, { wrapper: makeWrapper() });
    expect(queryByRole('status')).toBeNull();
  });

  it('recolours the water and green basemap layers on style load (blue water, green parks/woods)', () => {
    // Maintainer design review (2026-07-06): the positron basemap is too grey,
    // so MapContainer overrides the water/green style layers toward a friendly
    // blue/green once the style loads. Assert the recolour reaches the present
    // water/green layers (skipping absent ones) and does NOT touch neutral
    // road/building/label layers.
    render(<MapContainer />, { wrapper: makeWrapper() });
    expect(paintPropertyCalls).toHaveLength(0); // nothing before load

    act(() => {
      fireLoad();
    });

    const byLayer = new Map(paintPropertyCalls.map((c) => [c.layerId, c]));
    // Water fill → clearly-blue blue.
    expect(byLayer.get('water')).toMatchObject({ name: 'fill-color' });
    expect(String(byLayer.get('water')?.value)).toMatch(/^#/);
    // Waterway line → blue.
    expect(byLayer.get('waterway')).toMatchObject({ name: 'line-color' });
    // Parks + woods → green fills.
    expect(byLayer.get('park')).toMatchObject({ name: 'fill-color' });
    expect(byLayer.get('landcover_wood')).toMatchObject({ name: 'fill-color' });
    // Only the four present layers were recoloured (absent variants skipped).
    expect(paintPropertyCalls).toHaveLength(4);
    // Neutral surfaces are never recoloured.
    expect(byLayer.has('building')).toBe(false);
    expect(byLayer.has('background')).toBe(false);
  });

  it('shows the live-region fallback after 4 tile errors', () => {
    const { queryByRole } = render(<MapContainer />, { wrapper: makeWrapper() });

    act(() => {
      // Need 4 tile errors to cross the failure threshold.
      for (let i = 0; i < 4; i += 1) fireTileError();
    });

    const status = queryByRole('status');
    expect(status).not.toBeNull();
    expect(status?.textContent).toContain('Kunde inte ladda kartan.');
  });

  it('does NOT clear the live-region fallback when only a metadata source event fires', () => {
    const { queryByRole } = render(<MapContainer />, { wrapper: makeWrapper() });

    act(() => {
      for (let i = 0; i < 4; i += 1) fireTileError();
    });
    expect(queryByRole('status')).not.toBeNull();

    // A metadata-only source event must not be mistaken for tile success;
    // the failure latch should stay set.
    act(() => {
      fireSourceMetadata();
    });
    expect(queryByRole('status')).not.toBeNull();
  });

  it('does NOT clear the live-region fallback when a non-tile (style / sprite / glyph) source loads', () => {
    // Story 1.6 review (P30): the failure-counter recovery is scoped to
    // tile-source IDs only. Successful loads of unrelated style or sprite
    // sources must NOT zero the counter; otherwise transient tile errors
    // never reach the threshold of 4.
    const { queryByRole } = render(<MapContainer />, { wrapper: makeWrapper() });

    act(() => {
      for (let i = 0; i < 4; i += 1) fireTileError();
    });
    expect(queryByRole('status')).not.toBeNull();

    act(() => {
      fireStyleSourceLoaded();
    });
    expect(queryByRole('status')).not.toBeNull();
  });

  it('remounts the live region on a second failure so SR re-announces', () => {
    const { queryByRole } = render(<MapContainer />, { wrapper: makeWrapper() });

    // First failure cycle.
    act(() => {
      for (let i = 0; i < 4; i += 1) fireTileError();
    });
    const firstStatus = queryByRole('status') as HTMLElement | null;
    expect(firstStatus).not.toBeNull();

    // Auto-recover, then fail again — the live region must remount,
    // not just stay mounted with the same DOM identity.
    act(() => {
      fireSourceLoaded();
    });
    expect(queryByRole('status')).toBeNull();

    act(() => {
      for (let i = 0; i < 4; i += 1) fireTileError();
    });
    const secondStatus = queryByRole('status') as HTMLElement | null;
    expect(secondStatus).not.toBeNull();
    // Different React key forces a fresh DOM node — the SR re-announces.
    expect(secondStatus).not.toBe(firstStatus);
  });
});
