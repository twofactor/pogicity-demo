import type { Metadata } from "next";
import ChairScene from "../components/chair/ChairScene";

export const metadata: Metadata = {
  title: "Wooden Chair · Pogicity",
  description: "A procedural Three.js model of a simple wooden chair",
};

export default function ChairPage() {
  return <ChairScene />;
}
