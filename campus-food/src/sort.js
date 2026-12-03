const rank = { free: 0, moderate: 1, high: 2, unknown: 3 };

export function sortPlaces(places, mode) {
  return [...places].sort((a, b) => {
    const status = (place) =>
      rank[
        mode === "arrival"
          ? place.arrivalStatus ?? place.status
          : place.status
      ];
    const load = status(a) - status(b);
    const distance = a.distance - b.distance;
    return (mode === "distance" ? distance || load : load || distance)
      || a.name.localeCompare(b.name, "ru");
  });
}

const metersLabel = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const kilometersLabel = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });

export function formatRouteDistance({ distance, directionOnly }) {
  const rounded = Math.round(distance);
  const label = rounded < 1000
    ? metersLabel.format(rounded) + " м"
    : kilometersLabel.format(rounded / 1000) + " км";
  return `${directionOnly ? "По прямой" : "Пешком"} ≈ ${label}`;
}
