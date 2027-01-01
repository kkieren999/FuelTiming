import { createRoot } from "react-dom/client";
import "../app/globals.css";
import PriceBoard from "../components/prices";
import { MobileDemo } from "../components/mobile-demo";
import Archive from "../components/archive";

createRoot(document.getElementById("app")!).render(
  location.pathname.startsWith("/FuelTiming/replay") ? <Archive/> :
  new URLSearchParams(location.search).get("view") === "board" ? <PriceBoard demoAlerts={false}/> :
  <MobileDemo hostedDemo={false}/>,
);
