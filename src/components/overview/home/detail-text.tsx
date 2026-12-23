import { Money } from "@/components/ds";
import type { DetailPart } from "@/lib/home-plan";

/** A line whose numbers are pesos. */
export function DetailText({ parts }: { parts: DetailPart[] }) {
  return parts.map((p, i) => (typeof p === "number" ? <Money key={i} value={p} /> : <span key={i}>{p}</span>));
}
