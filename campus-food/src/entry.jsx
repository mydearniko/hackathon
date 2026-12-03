import React, { useState } from "react";
import { BRAND_TAGLINE, BrandName } from "./brand.jsx";
import "./entry.css";

export default function EntryScreen({ onEnter }) {
  const [role, setRole] = useState("student");

  function submit(event) {
    event.preventDefault();
    onEnter(role === "student" ? "#/student" : "#/admin/canteen");
  }

  return (
    <main className="entry-page">
      <header className="entry-header">
        <div className="entry-header-inner">
          <a className="entry-brand" href="#/" aria-label="ОбедРядом, на главную">
            <img
              src={import.meta.env.BASE_URL + "logo_small.svg"}
              alt="СГТУ имени Гагарина Ю. А."
            />
            <span className="entry-wordmark">
              <BrandName />
              <small>{BRAND_TAGLINE}</small>
            </span>
          </a>
          <p className="entry-header-note">
            СГТУ им. Гагарина Ю. А.
            <span>Политехническая, 77</span>
          </p>
        </div>
      </header>

      <div className="entry-main">
        <form
          className="entry-form"
          onSubmit={submit}
          aria-labelledby="entry-title"
        >
          <div className="entry-form-head">
            <h1 id="entry-title">Вход</h1>
            <p>Выберите роль, чтобы продолжить.</p>
          </div>

          <fieldset className="entry-roles">
            <legend>Роль</legend>
            <label
              className={
                "entry-role" + (role === "student" ? " is-selected" : "")
              }
            >
              <input
                type="radio"
                name="role"
                value="student"
                checked={role === "student"}
                onChange={() => setRole("student")}
              />
              <span>
                <strong>Студент</strong>
                <small>Места поблизости, меню и загрузка заведений</small>
              </span>
            </label>
            <label
              className={
                "entry-role" + (role === "admin" ? " is-selected" : "")
              }
            >
              <input
                type="radio"
                name="role"
                value="admin"
                checked={role === "admin"}
                onChange={() => setRole("admin")}
              />
              <span>
                <strong>Администратор</strong>
                <small>Выручка, проданные порции и списания</small>
              </span>
            </label>
          </fieldset>


          <button type="submit" className="entry-submit">
            Продолжить
          </button>
          <p className="entry-form-note">
            Учебный архив чеков и производства за 9–27 ноября 2026 года.
            Данные загружаются из CSV в проекте.
          </p>
        </form>
      </div>

      <footer className="entry-footer">
        <span>СГТУ имени Гагарина Ю. А.</span>
        <span>Учебный сервис · 2026</span>
      </footer>
    </main>
  );
}
