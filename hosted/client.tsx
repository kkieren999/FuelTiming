import { createRoot } from "react-dom/client";
import "../app/globals.css";
import PriceBoard from "../components/prices";
import Archive from "../components/archive";

createRoot(document.getElementById("app")!).render(
  location.pathname.startsWith("/replay") ? <Archive /> : <PriceBoard demoAlerts hostedDemo />,
);
