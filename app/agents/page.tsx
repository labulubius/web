import { Bot } from "lucide-react";
import type { Metadata } from "next";
import { OwnerGate } from "@/app/owner-access";
import { SiteShell } from "@/app/site-shell";
import { AgentWorkbench } from "./workbench";

export const metadata: Metadata = {
  title: "Agents · Labulubius Workspace",
  description: "Unified multi-agent workbench and interactive Mac mini terminal.",
};

export default function AgentsPage() {
  return (
    <SiteShell active="/agents" title="Agents" hasSidebar>
      <OwnerGate icon={<Bot size={28} />} title="Agent Workbench">
        <AgentWorkbench />
      </OwnerGate>
    </SiteShell>
  );
}
