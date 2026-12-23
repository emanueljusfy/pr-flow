import { PageHeader } from "@/components/layout/page-header";
import { ptBR } from "@/modules/messages/pt-BR";
import { PrCareAgentFlowLoader } from "@/modules/pr-care/components/pr-care-agent-flow-loader";
import { PrCarePanel } from "@/modules/pr-care/components/pr-care-panel";

export default function PrCareRoutePage() {
  return (
    <div className="app-shell flex min-h-0 flex-1 flex-col overflow-hidden pb-4">
      <PageHeader
        className="mb-3 shrink-0"
        title={ptBR.prCare.title}
        description={ptBR.prCare.description}
      />
      <PrCarePanel />
      <PrCareAgentFlowLoader />
    </div>
  );
}
