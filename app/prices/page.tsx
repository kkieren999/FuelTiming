import PriceBoard from "../../components/prices";
import { mode } from "../../server/config";

export const metadata = { title: "Station prices · FuelTiming" };
export const dynamic = "force-dynamic";

export default function Prices() {
  return <PriceBoard demoAlerts={mode() === "demo"} />;
}
