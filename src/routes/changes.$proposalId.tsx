import { createFileRoute } from "@tanstack/react-router";
import { ProposalDetail } from "@/components/buddy/ProposalDetail";

export const Route = createFileRoute("/changes/$proposalId")({
  head: () => ({
    meta: [
      { title: "Proposal Review — Handover" },
      { name: "description", content: "Review a Buddy agent proposal before approving or dismissing." },
    ],
  }),
  component: ProposalDetailPage,
});

function ProposalDetailPage() {
  const { proposalId } = Route.useParams();
  return <ProposalDetail proposalId={proposalId} />;
}
