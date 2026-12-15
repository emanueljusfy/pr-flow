"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { CareAgentFlowNodeData, CareOrchestratorNodeData } from "@/modules/pr-care/lib/to-flow-elements";
import { ptBR } from "@/modules/messages/pt-BR";

const copy = ptBR.prCare.flow;

export function CareOrchestratorNode({ data }: NodeProps & { data: CareOrchestratorNodeData }) {
  return (
    <div className="min-w-[180px] rounded-md border border-[var(--brand-border)] bg-[var(--brand-dim)] px-3 py-2 shadow-none">
      <p className="text-xs font-medium text-[var(--brand-bright)]">{data.label}</p>
      <p className="mt-1 text-[11px] text-[var(--app-text)]">{copy.phase(data.phase)}</p>
      <Handle type="source" position={Position.Bottom} className="!bg-[var(--brand)] !size-2 !border-0" />
    </div>
  );
}

export function CareAgentNode({ data }: NodeProps & { data: CareAgentFlowNodeData }) {
  return (
    <div className="min-w-[200px] rounded-md border border-[var(--app-border)] bg-[var(--app-surface)] px-3 py-2">
      <Handle type="target" position={Position.Top} className="!bg-[var(--app-text-muted)] !size-2 !border-0" />
      <p className="text-xs font-medium text-[var(--app-text)]">{data.label}</p>
      <p className="mt-0.5 text-[11px] text-[var(--app-text-muted)]">
        {data.repo} · {copy.agentStatus(data.status)}
      </p>
      {data.pending.length > 0 ? (
        <p className="mt-1 text-[10px] text-[var(--app-text-muted)]">{data.pending.join(", ")}</p>
      ) : null}
      {data.summary ? <p className="mt-1 line-clamp-2 text-[10px] text-[var(--app-text)]">{data.summary}</p> : null}
      {data.error ? <p className="mt-1 line-clamp-2 text-[10px] text-red-400">{data.error}</p> : null}
      <Handle type="source" position={Position.Bottom} className="!bg-[var(--app-text-muted)] !size-2 !border-0" />
    </div>
  );
}
