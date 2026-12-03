import React from "react";
import { Coffee, Croissant, Pizza, Store, Utensils } from "lucide-react";

function Burger(props) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M4 9a8 6 0 0 1 16 0H4Z" />
      <path d="m4 12 3 1.5 3-1.5 3 1.5 3-1.5 4 1.5M4 16h16v1a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-1ZM10 6h.01M14 6h.01" />
    </svg>
  );
}

function Baguette(props) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeLinecap="round" strokeLinejoin="round" {...props}>
      <rect x="1" y="8" width="22" height="8" rx="4" transform="rotate(-45 12 12)" />
      <path d="m7 13 3 1m.5-4.5 3 1M14 6l3 1" />
    </svg>
  );
}

const icons = {
  "Столовая": Utensils,
  "Буфет": Croissant,
  "Кофейня": Coffee,
  "Пиццерия": Pizza,
  "Фастфуд": Burger,
  "Пекарня": Baguette,
  "Ресторан": Utensils,
  "Кафе": Coffee,
};

const nearbyTypes = {
  "Донер": "Фастфуд",
  "Хлебница": "Пекарня",
  "Rostic’s": "Фастфуд",
};

export function VenueIcon({ venue, size = 24 }) {
  const Icon = icons[venue?.type ?? nearbyTypes[venue?.name]] ?? Store;
  return <Icon width={size} height={size} strokeWidth={1.8} aria-hidden="true" />;
}
