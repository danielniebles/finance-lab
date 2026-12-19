import { NextRequest } from "next/server";
import { resolveProposal } from "@/lib/agent/execute-proposal";
import { logProposalResolved } from "@/lib/agent/events";

export async function POST(req: NextRequest): Promise<Response> {
  const body = (await req.json()) as {
    proposalId: string;
    choiceId: "approve" | "dismiss";
  };

  const { proposalId, choiceId } = body;

  if (!proposalId || !choiceId) {
    return Response.json({ ok: false, message: "Missing proposalId or choiceId" }, { status: 400 });
  }

  const result = await resolveProposal({ proposalId, choiceId });

  // No `rule_offer` event here: the web card doesn't show `learnRuleNudge`, and
  // the model would take the user's next "yes" as accepting an offer they never saw.
  if (result.ok) {
    await logProposalResolved(proposalId, choiceId, "web");
  }

  return Response.json(result);
}
