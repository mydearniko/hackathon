from datetime import date

import altair as alt
import pandas as pd
import streamlit as st

from report import WEEK, build


def date_label(iso):
    return date.fromisoformat(iso).strftime("%d.%m.%Y")


def peak_timing(minutes):
    if minutes == 0:
        return "В то же время"
    direction = "раньше" if minutes < 0 else "позже"
    return f"На {abs(minutes):g} мин {direction}"


st.set_page_config(page_title="ОбедРядом · Аналитика", layout="wide")
st.title("ОбедРядом · Аналитика спроса")
data = build()
start, end = map(date_label, data["period"])
st.caption(f"Учебные чеки за {start} – {end}")
compare, manager = st.tabs(["Сравнение заведений", "Рекомендации для управляющего"])
with compare:
    venue = st.selectbox("Сравнить со столовой 1 корпуса", list(data["venues"]),
                         format_func=lambda key: data["venues"][key]["name"])
    view = data["venues"][venue]
    if view["synthetic"]:
        st.info("У выбранного заведения смоделированные чеки.")

    st.subheader("Когда начинается наплыв")
    st.write(f"**{peak_timing(view['medianLag'])}** по сравнению с самым загруженным временем столовой 1 корпуса. По чекам за {len(view['lags'])} дней.")
    with st.expander("Посмотреть время по дням"):
        st.dataframe(pd.DataFrame([
            {"Дата": date_label(row["date"]), "Самое людное время в столовой": row["canteen"],
             "Начало наплыва в выбранной точке": row["cafe"], "Разница": peak_timing(row["lag"])}
            for row in view["lags"]
        ]), hide_index=True)
        st.caption("Считаем чеки по 15 минут. Для столовой берём время с наибольшим числом чеков. Для выбранной точки ищем начало наплыва вокруг её самого загруженного времени. В сводке показываем медиану — середину списка дневных разниц.")

    st.subheader("Сколько заказов по дням и часам")
    st.caption("В каждой ячейке — среднее число чеков за час. Чем темнее цвет, тем больше чеков.")
    max_count = max(v for matrix in view["heat"].values() for row in matrix for v in row if v is not None)
    for col, (name, matrix) in zip(st.columns(2), view["heat"].items()):
        with col:
            st.subheader(name)
            cells = [{"День": day, "Час": f"{hour}:00", "Чеки": value}
                     for day, line in zip(WEEK, matrix) for hour, value in zip(data["hours"], line)]
            base = alt.Chart(pd.DataFrame(cells)).encode(
                x=alt.X("Час:O"), y=alt.Y("День:O", sort=WEEK), tooltip=["День", "Час", "Чеки"])
            chart = base.mark_rect().encode(color=alt.Color("Чеки:Q", scale=alt.Scale(
                domain=[0, max_count], range=["#f2f7f5", "#69a69a"])))
            st.altair_chart(chart + base.mark_text().encode(text="Чеки:Q"), width="stretch")

    st.subheader("Какие блюда берут, когда столовая загружена")
    if not view["dishes"]:
        st.info("В архиве пока нет списка похожих блюд для этого заведения.")
    else:
        st.caption(f"Средние продажи за 15 минут. В столовой считаем время загруженным, если за этот отрезок было от {data['threshold']} чеков.")
        dishes = pd.DataFrame(view["dishes"]).rename(columns={
            "dish": "Что можно предложить", "source": "Блюдо в столовой", "other": "Обычно",
            "high": "Когда столовая загружена", "delta": "Разница в порциях", "r": "Корреляция Пирсона",
        }).round(2)
        sales = dishes.drop(columns=["Корреляция Пирсона"])
        st.altair_chart(alt.Chart(sales).mark_bar(color="#398d83").encode(
            x=alt.X("Разница в порциях:Q", title="Разница в порциях за 15 минут"),
            y=alt.Y("Что можно предложить:N", sort="-x"), tooltip=list(sales.columns)), width="stretch")
        st.dataframe(sales, hide_index=True)
        with st.expander("Как сравнивали продажи"):
            busy, quieter = view["samples"]
            st.caption(f"Сравнили {busy} загруженных отрезков и {quieter} более спокойных. Продажи могли вырасти и из-за общего обеденного времени.")
            st.dataframe(dishes[["Что можно предложить", "Корреляция Пирсона"]], hide_index=True)
with manager:
    rules = data["rules"]
    start, end = date_label(rules[0]["date"]), date_label(rules[-1]["date"])
    st.subheader("Что делать на неделе")
    st.caption(f"Учебный план на {start} – {end}")
    st.write(f"Если в столовой 1 корпуса за 15 минут набралось от **{data['threshold']} чеков**, предложите гостям указанное блюдо в другом заведении. Сначала убедитесь, что блюдо есть в наличии и заведение может принять гостей.")
    plan = pd.DataFrame([
        {
            "День и время": f"{rule['weekday']} {date_label(rule['date'])} {rule.get('window', '')}".strip(),
            "Куда направить": rule.get("venue", "Работайте в обычном режиме"),
            "Что предложить": rule.get("dish", "—"),
            "Сколько гостей": rule["transfers"] or None,
            "Выручка от этих заказов, ₽": rule["revenue"] if rule["transfers"] else None,
            "Ожидаемые списания столовой за день, порций": round(rule["waste"]) if rule["waste"] is not None else None,
        }
        for rule in rules
    ])
    st.dataframe(plan, hide_index=True)
    total_revenue = sum(rule["revenue"] for rule in rules)
    if total_revenue > 0:
        st.write(f"Если гости закажут по одной предложенной порции, принимающие заведения получат **около {total_revenue:g} ₽ выручки за неделю**.")
    st.caption("Списания показывают, сколько порций обычно остаётся в столовой в этот день недели при обычной работе.")
    with st.expander("Как составлен план"):
        st.write("По архивным чекам ищем время, когда в столовой много заказов, а другое заведение обычно менее загружено и продаёт похожее блюдо. Предлагаем перевести до 20% заказов столовой и выбираем одно подходящее время в день. Сумму считаем по средним ценам из чеков.")
