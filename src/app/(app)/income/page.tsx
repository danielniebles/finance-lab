export const dynamic = "force-dynamic";

import { IncomeDashboard } from "@/components/income/income-dashboard";
import { getIncomePlan } from "@/lib/queries/income";

// Declared income and its split (ADR-069).
export default async function IncomePage() {
  const plan = await getIncomePlan();
  return <IncomeDashboard plan={plan} />;
}
