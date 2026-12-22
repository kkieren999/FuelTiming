import { redirect } from "next/navigation";
import { mode } from "../server/config";
import Archive from "../components/archive";

export const dynamic = "force-dynamic";

export default function Home() {
  if (mode() !== "off") redirect("/prices");
  return <Archive />;
}
