const rank = { free: 0, moderate: 1, high: 2 };
const sortValues = {
  price: (point) => point.averageCheck,
  distance: (point) => point.distance,
  load: (point) => rank[point.status],
};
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

export function sortPlaces(places, criteria, direction = "asc") {
  const rules = Array.isArray(criteria) ? criteria : [{ mode: criteria, direction }];
  return [...places].sort((a, b) => {
    for (const rule of rules) {
      const value = sortValues[rule.mode];
      const first = value(a);
      const second = value(b);
      const firstKnown = Number.isFinite(first);
      const secondKnown = Number.isFinite(second);
      if (firstKnown !== secondKnown) return firstKnown ? -1 : 1;
      if (firstKnown && first !== second) {
        return rule.direction === "desc" ? second - first : first - second;
      }
    }
    return a.name.localeCompare(b.name, "ru");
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
