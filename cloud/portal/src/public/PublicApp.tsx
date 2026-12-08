import { useEffect } from "react";
import { TablePage } from "./TablePage";
import { DemoCheckout } from "./DemoCheckout";
import { MenuPage } from "./MenuPage";
import { OrderPage } from "./OrderPage";
import "./public.css";

export type PublicRoute =
  | { page: "table"; token: string }
  | { page: "demo"; paymentId: string }
  | { page: "menu"; slug: string; embed: boolean }
  | { page: "order"; token: string };

export function PublicApp({ route }: { route: PublicRoute }) {
  useEffect(() => {
    document.documentElement.lang = "es";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#f6f3ee");
  }, []);

  return (
    <div className="customer">
      {route.page === "table" ? (
        <TablePage token={route.token} paymentId={new URLSearchParams(window.location.search).get("pago")} />
      ) : route.page === "demo" ? (
        <DemoCheckout paymentId={route.paymentId} />
      ) : route.page === "menu" ? (
        <MenuPage slug={route.slug} embed={route.embed} />
      ) : (
        <OrderPage token={route.token} />
      )}
    </div>
  );
}
