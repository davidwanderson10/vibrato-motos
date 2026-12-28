// Distância em km entre dois pontos geográficos (fórmula de haversine).

const R_KM = 6371;
const PI_180 = Math.PI / 180;

export function distanciaKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = (lat2 - lat1) * PI_180;
  const dLng = (lng2 - lng1) * PI_180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * PI_180) * Math.cos(lat2 * PI_180) * Math.sin(dLng / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}
