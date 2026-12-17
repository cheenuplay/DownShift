import type { CarSpec } from './car-presets';
import {
  buildCarModel,
  buildGenericPlayerModel,
  buildTrafficModel,
  type TrafficBodyType,
  VEHICLE_RIDE_HEIGHT,
} from './car-models';

export { VEHICLE_RIDE_HEIGHT };

export function createVehicleModel(color: number, truck = false) {
  return buildTrafficModel(
    truck ? 'truck' : 'sedan',
    color,
    truck ? 8 : 4.25,
    truck ? 2 : 1.82,
  );
}

export function createPlayerModel(spec?: CarSpec, color = spec?.color ?? 0xe4a544) {
  return spec ? buildCarModel(spec, color) : buildGenericPlayerModel(color);
}

export type { TrafficBodyType };
