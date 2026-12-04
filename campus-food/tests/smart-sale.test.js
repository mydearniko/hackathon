import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSaleData, discountFor, saleOffers } from "../src/smart-sale.js";

const day = "2026-11-20";
const at = (hour, minute = 0) => hour * 60 + minute;
const source = (name) =>
  readFileSync(
    new URL("../public/data/" + name + ".csv", import.meta.url),
    "utf8",
  );

function fixture(dishes) {
  return { points: { canteen: { days: { [day]: { dishes } } } } };
}

test("предлагает скидку блюду, которое иначе уйдёт в списание", () => {
  const data = fixture({
    Борщ: {
      prepared: 60,
      closing: at(15),
      sales: [
        { minute: at(11), quantity: 10, price: 120 },
        { minute: at(13, 50), quantity: 5, price: 120 },
      ],
    },
  });
  const offers = saleOffers(data, "canteen", day, at(14, 30));
  assert.equal(offers.length, 1);
  assert.equal(offers[0].dish, "Борщ");
  assert.equal(offers[0].discount, 40);
  assert.ok(offers[0].predictedWriteoff > 0);
});

test("не сбрасывает цену, пока обеденный поток ещё идёт", () => {
  const data = fixture({
    Борщ: {
      prepared: 60,
      closing: at(15),
      sales: [{ minute: at(11), quantity: 10, price: 120 }],
    },
  });
  assert.deepEqual(saleOffers(data, "canteen", day, at(13)), []);
});

test("не предлагает скидку блюду, которое уже распродано", () => {
  const data = fixture({
    Котлета: {
      prepared: 20,
      closing: at(15),
      sales: [{ minute: at(13, 40), quantity: 20, price: 180 }],
    },
  });
  assert.deepEqual(saleOffers(data, "canteen", day, at(14, 30)), []);
});

test("не предлагает скидку без данных о производстве или продажах", () => {
  const data = fixture({
    Борщ: { prepared: 60, closing: at(15), sales: [] },
  });
  assert.deepEqual(saleOffers(data, "canteen", day, at(14, 30)), []);
  assert.deepEqual(saleOffers(data, "buffet2", day, at(14, 30)), []);
});

test("не учитывает продажи после выбранного времени", () => {
  const data = fixture({
    Борщ: {
      prepared: 20,
      closing: at(15),
      sales: [{ minute: at(14, 50), quantity: 20, price: 120 }],
    },
  });
  const offers = saleOffers(data, "canteen", day, at(14, 30));
  assert.equal(offers.length, 1);
  assert.equal(offers[0].remaining, 20);
});

test("скидка растёт по мере приближения списания", () => {
  assert.equal(discountFor(0.2, 90), 20);
  assert.equal(discountFor(0.4, 90), 30);
  assert.equal(discountFor(0.6, 90), 40);
  assert.equal(discountFor(0.2, 55), 30);
  assert.equal(discountFor(0.2, 25), 40);
});

test("реальные данные: вечером скидка есть только у остатков", () => {
  const data = buildSaleData([
    {
      pointId: "canteen",
      production: source("cafeteria_production"),
      transactions: source("cafeteria_transactions"),
    },
  ]);
  assert.deepEqual(saleOffers(data, "canteen", day, at(13)), []);
  const offers = saleOffers(data, "canteen", day, at(14, 30));
  assert.ok(offers.length > 0);
  const offer = offers.find(({ dish }) => dish === "Котлета с пюре");
  assert.ok(offer);
  assert.equal(offer.discount, 40);
  assert.ok(offer.predictedWriteoff >= 20);
});
