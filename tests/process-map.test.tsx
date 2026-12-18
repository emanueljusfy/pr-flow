import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { SidebarProvider } from "@/components/ui/sidebar";
import { ProcessMapPage } from "@/modules/process-map/components/process-map-page";
import { messageSpan, PROCESS_FLOWS } from "@/modules/process-map/lib/process-flows";

vi.mock("next/navigation", () => ({
  usePathname: () => "/processes"
}));

vi.mock("@/modules/prs/hooks/use-github-login", () => ({
  useGithubLogin: () => "dev"
}));

vi.mock("@/modules/vacation-countdown/components/sidebar-ambient-panel", () => ({
  SidebarAmbientPanel: () => null
}));

vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => false
}));

describe("process flows", () => {
  it("covers the AI review and PR care routines", () => {
    const ids = PROCESS_FLOWS.map((flow) => flow.id);
    expect(ids).toEqual(expect.arrayContaining(["ai-review", "pr-care", "pr-decisions"]));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("only sends messages between declared actors", () => {
    for (const flow of PROCESS_FLOWS) {
      const actors = new Set(flow.actors.map((actor) => actor.id));
      for (const step of flow.steps) {
        if (step.kind === "message") {
          expect(actors, `${flow.id}: ${step.label}`).toContain(step.from);
          expect(actors, `${flow.id}: ${step.label}`).toContain(step.to);
        }
      }
    }
  });

  it("spans an arrow between lifeline centers in either direction", () => {
    expect(messageSpan(0, 2, 4)).toEqual({ left: 0.125, width: 0.5, direction: "right" });
    expect(messageSpan(3, 1, 4)).toEqual({ left: 0.375, width: 0.5, direction: "left" });
    expect(messageSpan(1, 1, 4)).toEqual({ left: 0.375, width: 0, direction: "self" });
  });
});

describe("ProcessMapPage", () => {
  it("shows the first flow and switches to another from the list", () => {
    render(<ProcessMapPage />);

    expect(screen.getByRole("figure", { name: "Diagrama de sequência: Revisor IA" })).toBeInTheDocument();

    const list = screen.getByRole("tablist", { name: "Processos do app" });
    fireEvent.click(within(list).getByRole("tab", { name: /Cuidar dos PRs/ }));

    const diagram = screen.getByRole("figure", { name: "Diagrama de sequência: Cuidar dos PRs (rodada)" });
    expect(within(diagram).getByText("Higiene: assignee e revisor")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Abrir tela/ })).toHaveAttribute("href", "/prs/cuidar");
  });
});

describe("AppSidebar processes navigation", () => {
  it("renders the Processos nav link", () => {
    render(
      <SidebarProvider>
        <AppSidebar />
      </SidebarProvider>
    );

    expect(screen.getByRole("link", { name: /^processos$/i })).toHaveAttribute("href", "/processes");
  });
});
