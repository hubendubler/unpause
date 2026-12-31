/**
 * Converts places on the route to coordinates. The engine has projected the route to a plane like
 * web maps do. This plane is only true to scale at the centre of the route, where the coordinates
 * are `lat` and `lon`.
 */

import { EARTH_RADIUS, type RouteData } from '../../engine/route';

export interface Point {
  x: number;
  y: number;
}

const RADIANS_PER_DEGREE = Math.PI / 180;

/** The radius of the circle of latitude through the centre of the route. */
const radiusAtCentre = ({ lat }: RouteData) => EARTH_RADIUS * Math.cos(lat * RADIANS_PER_DEGREE);

/** Returns the coordinates of a point on the plane, in degrees. */
export function toCoordinates(route: RouteData, { x, y }: Point): { lat: number; lon: number } {
  const radius = radiusAtCentre(route);
  const mercatorAtCentre = Math.asinh(Math.tan(route.lat * RADIANS_PER_DEGREE));
  return {
    lat: Math.atan(Math.sinh(mercatorAtCentre - y / radius)) / RADIANS_PER_DEGREE,
    lon: route.lon + x / radius / RADIANS_PER_DEGREE,
  };
}

/** Returns the zoom level of web maps. At level 0, the whole world is 512 pixels wide. */
export function toZoomLevel(route: RouteData, pixelsPerMetre: number): number {
  const worldWidth = 2 * Math.PI * radiusAtCentre(route) * pixelsPerMetre;
  return Math.log2(worldWidth / 512);
}

/** Returns how many real metres one metre on the plane stands for at a certain point. */
export function realMetresAt(route: RouteData, point: Point): number {
  const { lat } = toCoordinates(route, point);
  return Math.cos(lat * RADIANS_PER_DEGREE) / Math.cos(route.lat * RADIANS_PER_DEGREE);
}
