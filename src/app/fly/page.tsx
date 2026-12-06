import { Flight } from "@/components/fly/flight";
import { pageMetadata } from "@/lib/metadata";
import "./cockpit.css";
import "./fly.css";

export const metadata = pageMetadata({
  title: "The Flight — London Zade",
  description:
    "Ride along from the flight line to the flight deck: KJAX, the 125th Fighter Wing, Skydive Amelia, ZADE Aviation, Wheels Up and Slate — five airplanes, one career.",
  path: "/fly",
});

export default function FlyPage() {
  return <Flight />;
}
