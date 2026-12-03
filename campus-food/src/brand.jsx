import React from "react";
import { UserRound } from "lucide-react";

export const BRAND_TAGLINE = "Все места для обеда на одной карте";

export function BrandName() {
  return <span className="brand-name">Обед<span>Рядом</span></span>;
}

export function RoleButton({ onClick }) {
  return (
    <button type="button" className="role-exit" onClick={onClick}>
      <UserRound size={15} aria-hidden="true" />
      Сменить роль
    </button>
  );
}
