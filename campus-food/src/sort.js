const rank = { free: 0, moderate: 1, high: 2, unknown: 3 };
const lunchDish = /^(борщ|суп|котлет[аы]|паста|сэндвич|ролл|бургер|стрипсы|твистер|донер|шаурма|самса|лаваш с)(?:[\s,]|$)/iu;

export function cheapestLunch(menu) {
  let cheapest = null;
  for (const dish of menu ?? []) {
    if (lunchDish.test(dish.name) && (!cheapest || dish.price < cheapest.price)) {
      cheapest = dish;
    }
  }
  return cheapest;
}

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
    const name = () => a.name.localeCompare(b.name, "ru");
    if (mode === "price") {
      const byPrice = (a.lunch?.price ?? Infinity) - (b.lunch?.price ?? Infinity);
      return byPrice || name();
    }
    return (mode === "distance" ? distance || load : load || distance) || name();
  });
}

export function fitsLunchBudget(lunch, budget) {
  return budget === null || (lunch !== null && lunch.price <= budget);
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
