import { createContext, useContext } from 'react';
import type { SharedValue } from 'react-native-reanimated';
import type { TourState } from './engine/machine';
import type { GuidewayTheme } from './theme';
import type {
  TourController,
  TargetRegistry,
  TargetRect,
  ResolvedCutout,
  TooltipComponent,
  Insets,
  OverlayTapBehavior,
} from './types';

export interface SpotlightShared {
  x: SharedValue<number>;
  y: SharedValue<number>;
  w: SharedValue<number>;
  h: SharedValue<number>;
  r: SharedValue<number>;
  opacity: SharedValue<number>;
}

/** @deprecated Use `GuidewayTheme`. Kept as an alias for back-compat. */
export type ResolvedTheme = GuidewayTheme;

export interface TourContextValue {
  state: TourState;
  controller: TourController;
  registry: TargetRegistry;
  currentRect: TargetRect | null;
  shared: SpotlightShared;
  theme: ResolvedTheme;
  defaultCutout: ResolvedCutout;
  tooltipComponent?: TooltipComponent;
  overlayTapBehavior: OverlayTapBehavior;
  allowTargetInteraction: boolean;
  insets: Insets;
  screen: { width: number; height: number };
}

export const TourContext = createContext<TourContextValue | null>(null);

/**
 * The target registry, on its own context.
 *
 * Every screen that marks a view for the tour calls `useTourTarget`, which needs
 * the registry and nothing else. Putting the registry in the main context meant
 * every one of those screens re-rendered on every step change and on every
 * spotlight move, which is what made the box feel like it was dragging itself
 * across the screen on a phone.
 */
export const TourRegistryContext = createContext<TargetRegistry | null>(null);

export function useTourRegistry(): TargetRegistry {
  const registry = useContext(TourRegistryContext);
  if (!registry) {
    throw new Error('Guideway: hooks and components must be used inside <TourProvider>.');
  }
  return registry;
}

export function useTourContext(): TourContextValue {
  const ctx = useContext(TourContext);
  if (!ctx) {
    throw new Error('Guideway: hooks and components must be used inside <TourProvider>.');
  }
  return ctx;
}
