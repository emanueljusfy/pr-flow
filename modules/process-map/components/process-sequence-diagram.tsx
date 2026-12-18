import type { CSSProperties } from "react";
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  Clock,
  Database,
  GitBranch,
  MessageSquare,
  Sparkles,
  Split,
  Ticket,
  UserRound,
  Workflow,
  type LucideIcon
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ptBR } from "@/modules/messages/pt-BR";
import {
  messageSpan,
  type ProcessActorKind,
  type ProcessFlow,
  type ProcessStep
} from "@/modules/process-map/lib/process-flows";

const ACTOR_ICONS: Record<ProcessActorKind, LucideIcon> = {
  person: UserRound,
  trigger: Clock,
  app: Workflow,
  store: Database,
  github: GitBranch,
  agent: Bot,
  slack: MessageSquare,
  jira: Ticket,
  llm: Sparkles
};

const LABEL_COLUMN = "16rem";
const ACTOR_MIN_WIDTH_REM = 6;

function percent(fraction: number): string {
  return `${fraction * 100}%`;
}

function Lifelines({ count }: { count: number }) {
  return (
    <>
      {Array.from({ length: count }, (_, index) => (
        <span
          key={index}
          aria-hidden
          className="absolute inset-y-0 w-px bg-[var(--app-border-strong)]"
          style={{ left: percent((index + 0.5) / count) }}
        />
      ))}
    </>
  );
}

function Arrow({ fromIndex, toIndex, count, reply }: { fromIndex: number; toIndex: number; count: number; reply: boolean }) {
  const span = messageSpan(fromIndex, toIndex, count);
  const stroke = reply ? "border-dashed border-[var(--app-text-muted)]" : "border-[var(--app-text)]";
  const head = reply ? "text-[var(--app-text-muted)]" : "text-[var(--app-text)]";

  if (span.direction === "self") {
    return (
      <span aria-hidden className="absolute top-1/2 -translate-y-1/2" style={{ left: percent(span.left) }}>
        <span className={cn("block h-4 w-7 rounded-r-md border border-l-0", stroke)} />
        <ChevronLeft className={cn("absolute -bottom-[7px] -left-[3px] size-3.5", head)} />
      </span>
    );
  }

  return (
    <span
      aria-hidden
      className="absolute top-1/2"
      style={{ left: percent(span.left), width: percent(span.width) }}
    >
      <span className={cn("block border-t", stroke)} />
      <span
        className={cn(
          "absolute top-0 size-1.5 -translate-y-1/2 rounded-full bg-[var(--app-text-muted)]",
          span.direction === "right" ? "-left-[3px]" : "-right-[3px]"
        )}
      />
      {span.direction === "right" ? (
        <ChevronRight className={cn("absolute -right-[6px] top-0 size-3.5 -translate-y-1/2", head)} />
      ) : (
        <ChevronLeft className={cn("absolute -left-[6px] top-0 size-3.5 -translate-y-1/2", head)} />
      )}
    </span>
  );
}

function StepRow({
  step,
  number,
  actorIndex,
  count,
  gridStyle
}: {
  step: ProcessStep;
  number: number;
  actorIndex: Map<string, number>;
  count: number;
  gridStyle: CSSProperties;
}) {
  if (step.kind === "note") {
    return (
      <li className="grid" style={gridStyle} data-step-kind="note">
        <div className="flex items-center gap-2 py-1.5 pr-3 text-xs italic text-[var(--app-text-muted)]">
          <Split className="size-3.5 shrink-0" aria-hidden />
          <span>{step.label}</span>
        </div>
        <div className="relative min-h-8">
          <span aria-hidden className="absolute inset-x-1 inset-y-1.5 rounded-md bg-[var(--app-surface-inset)]" />
          <Lifelines count={count} />
        </div>
      </li>
    );
  }

  const from = actorIndex.get(step.from) ?? 0;
  const to = actorIndex.get(step.to) ?? 0;
  return (
    <li className="group grid" style={gridStyle} data-step-kind="message">
      <div className="flex gap-2 py-2 pr-3 text-[13px] leading-snug text-[var(--app-text)] group-hover:text-[var(--brand-bright)]">
        <span className="w-5 shrink-0 text-right tabular-nums text-[var(--app-text-muted)]">{number}.</span>
        <span className={cn(step.reply && "text-[var(--app-text-muted)]")}>{step.label}</span>
      </div>
      <div className="relative min-h-10 group-hover:bg-[var(--app-surface-inset)]/40">
        <Lifelines count={count} />
        <Arrow fromIndex={from} toIndex={to} count={count} reply={Boolean(step.reply)} />
      </div>
    </li>
  );
}

export function ProcessSequenceDiagram({ flow }: { flow: ProcessFlow }) {
  const count = flow.actors.length;
  const actorIndex = new Map(flow.actors.map((actor, index) => [actor.id, index]));
  const gridStyle: CSSProperties = { gridTemplateColumns: `${LABEL_COLUMN} minmax(0, 1fr)` };
  const numbers = flow.steps.reduce<number[]>((acc, step) => {
    const previous = acc.at(-1) ?? 0;
    acc.push(step.kind === "message" ? previous + 1 : previous);
    return acc;
  }, []);

  return (
    <div className="overflow-x-auto">
      <div
        role="figure"
        aria-label={ptBR.processMap.diagramLabel(flow.title)}
        style={{ minWidth: `calc(${LABEL_COLUMN} + ${count * ACTOR_MIN_WIDTH_REM}rem)` }}
      >
        <div className="grid pb-1" style={gridStyle}>
          <div />
          <div className="grid" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
            {flow.actors.map((actor) => {
              const Icon = ACTOR_ICONS[actor.kind];
              return (
                <div key={actor.id} className="flex justify-center px-1">
                  <span
                    className="panel-inset inline-flex max-w-full items-center gap-1.5 px-2 py-1 text-xs font-medium text-[var(--app-text)]"
                    data-actor={actor.id}
                  >
                    <Icon className="size-3.5 shrink-0 text-[var(--app-text-muted)]" aria-hidden />
                    <span className="truncate">{actor.label}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
        <ol>
          {flow.steps.map((step, index) => (
            <StepRow
              key={index}
              step={step}
              number={numbers[index]}
              actorIndex={actorIndex}
              count={count}
              gridStyle={gridStyle}
            />
          ))}
        </ol>
      </div>
    </div>
  );
}
