import { createRoot } from "react-dom/client";
import "../app/globals.css";
import PriceBoard from "../components/prices";
import Archive from "../components/archive";
import ValidationLab from "../components/validation-lab";

createRoot(document.getElementById("app")!).render(
  location.pathname==="/validation"||location.pathname==="/validation/" ? <ValidationLab/> : location.pathname.startsWith("/replay") ? <Archive /> : <PriceBoard demoAlerts hostedDemo />,
);
