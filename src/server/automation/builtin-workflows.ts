import type { Workflow } from "@/lib/types";

export type WorkflowDefinition = Omit<Workflow, "id" | "createdAt" | "updatedAt" | "lastScheduledAt" | "enabled"> & {
  enabled?: boolean;
};

const DEPARTMENTS = ["Finance", "Sales", "Engineering", "Operations", "Human Resources", "Marketing"];

export const BUILTIN_WORKFLOWS: WorkflowDefinition[] = [
  {
    key: "employee-onboarding",
    name: "New employee onboarding",
    description:
      "Creates the directory account, adds department groups, assigns a Microsoft 365 license, opens an equipment preparation ticket and emails the manager.",
    category: "Identity lifecycle",
    trigger: { type: "manual" },
    conditions: null,
    requiresApproval: true,
    inputFields: [
      { key: "fullName", label: "Full name", type: "text", required: true, placeholder: "Jordan Rivera" },
      { key: "email", label: "Work email", type: "email", required: true, placeholder: "jordan.rivera@northwind.example" },
      { key: "department", label: "Department", type: "select", required: true, options: DEPARTMENTS },
      { key: "jobTitle", label: "Job title", type: "text", required: true, placeholder: "Financial Analyst" },
      { key: "managerEmail", label: "Manager email", type: "email", required: true },
      { key: "startDate", label: "Start date", type: "date", required: true },
    ],
    steps: [
      {
        key: "create_account",
        name: "Create directory account",
        action: "directory.create_user",
        params: { displayName: "{{input.fullName}}", email: "{{input.email}}", department: "{{input.department}}", jobTitle: "{{input.jobTitle}}", managerEmail: "{{input.managerEmail}}" },
        retries: 2,
      },
      {
        key: "add_groups",
        name: "Add to standard groups",
        action: "directory.add_to_groups",
        params: { email: "{{input.email}}", groups: ["All Staff", "{{input.department}}", "VPN Users"] },
        retries: 2,
      },
      {
        key: "assign_license",
        name: "Assign Microsoft 365 license",
        action: "m365.assign_license",
        params: { email: "{{input.email}}", sku: "Microsoft 365 E3" },
        retries: 2,
      },
      {
        key: "equipment_ticket",
        name: "Open equipment preparation ticket",
        action: "ticket.create",
        params: {
          title: "Prepare equipment for {{input.fullName}} (starts {{input.startDate}})",
          description:
            "New hire in {{input.department}} as {{input.jobTitle}}. Assign a laptop from stock, enroll in Autopilot, confirm compliance and schedule handover on the start date.",
          priority: "medium",
          category: "hardware",
          requesterName: "Onboarding automation",
          requesterEmail: "{{input.managerEmail}}",
        },
      },
      {
        key: "notify_manager",
        name: "Email manager",
        action: "email.send",
        params: {
          to: "{{input.managerEmail}}",
          subject: "IT setup for {{input.fullName}} is underway",
          body: "Accounts have been created for {{input.fullName}}. Equipment will be ready on {{input.startDate}}.",
        },
      },
    ],
  },
  {
    key: "employee-offboarding",
    name: "Employee offboarding",
    description:
      "Disables sign-in, revokes sessions, converts the mailbox to shared with manager access, removes licenses and opens a device collection ticket.",
    category: "Identity lifecycle",
    trigger: { type: "manual" },
    conditions: null,
    requiresApproval: true,
    inputFields: [
      { key: "fullName", label: "Full name", type: "text", required: true },
      { key: "email", label: "Work email", type: "email", required: true },
      { key: "managerEmail", label: "Manager email (mailbox delegate)", type: "email", required: true },
      { key: "lastDay", label: "Last working day", type: "date", required: true },
    ],
    steps: [
      { key: "disable", name: "Disable sign-in", action: "directory.disable_user", params: { email: "{{input.email}}" }, retries: 2 },
      { key: "revoke", name: "Revoke active sessions", action: "directory.revoke_sessions", params: { email: "{{input.email}}" }, retries: 2 },
      {
        key: "mailbox",
        name: "Convert mailbox to shared",
        action: "m365.convert_mailbox_shared",
        params: { email: "{{input.email}}", delegateEmail: "{{input.managerEmail}}" },
        retries: 1,
      },
      { key: "licenses", name: "Remove licenses", action: "m365.remove_licenses", params: { email: "{{input.email}}" } },
      {
        key: "collect_device",
        name: "Open device collection ticket",
        action: "ticket.create",
        params: {
          title: "Collect equipment from {{input.fullName}} (last day {{input.lastDay}})",
          description: "Collect laptop, badge and peripherals. Wipe the device and set the asset record to In storage.",
          priority: "medium",
          category: "hardware",
          requesterName: "Offboarding automation",
          requesterEmail: "{{input.managerEmail}}",
        },
      },
    ],
  },
  {
    key: "password-reset-request",
    name: "Password reset request processing",
    description:
      "When an account-access ticket asks for a password reset, verifies identity, issues a reset through the directory and updates the ticket. Requires approval.",
    category: "Identity lifecycle",
    trigger: { type: "event", event: "ticket.created" },
    conditions: {
      all: [
        { field: "ticket.category", op: "eq", value: "account_access" },
        { field: "ticket.text", op: "matches", value: "password|reset my|forgot" },
        { not: { field: "ticket.text", op: "matches", value: "locked out|lockout" } },
      ],
    },
    requiresApproval: true,
    inputFields: [],
    steps: [
      {
        key: "verify",
        name: "Verify requester identity",
        action: "directory.verify_identity",
        params: { email: "{{ticket.requesterEmail}}", method: "manager_callback" },
      },
      { key: "reset", name: "Reset password", action: "directory.reset_password", params: { email: "{{ticket.requesterEmail}}" }, retries: 2 },
      {
        key: "reply",
        name: "Update ticket",
        action: "ticket.comment",
        params: {
          ticketId: "{{ticket.id}}",
          internal: false,
          body: "Your password has been reset. A temporary password has been sent to your manager through the secure channel. You will be asked to change it at next sign-in.",
        },
      },
      { key: "pending", name: "Set ticket to pending confirmation", action: "ticket.update", params: { ticketId: "{{ticket.id}}", status: "pending" } },
    ],
  },
  {
    key: "software-installation-request",
    name: "Software installation request",
    description:
      "For software tickets, matches the request against the approved catalog and deploys it. Requests outside the catalog are routed to security review.",
    category: "Endpoint management",
    trigger: { type: "event", event: "ticket.created" },
    conditions: {
      all: [
        { field: "ticket.category", op: "eq", value: "software" },
        { field: "ticket.text", op: "matches", value: "install|need .* (app|software)|request" },
      ],
    },
    requiresApproval: false,
    inputFields: [],
    steps: [
      {
        key: "install",
        name: "Deploy catalog package",
        action: "endpoint.install_software",
        params: { requestText: "{{ticket.title}} {{ticket.description}}", assetId: "{{ticket.assetId}}" },
        continueOnError: true,
      },
      {
        key: "reply_installed",
        name: "Tell the requester",
        action: "ticket.comment",
        when: { field: "steps.install.status", op: "eq", value: "succeeded" },
        params: {
          ticketId: "{{ticket.id}}",
          internal: false,
          body: "{{steps.install.output.package}} has been queued for deployment to your device. It will appear in Company Portal within about 30 minutes.",
        },
      },
      {
        key: "resolve",
        name: "Resolve ticket",
        action: "ticket.update",
        when: { field: "steps.install.status", op: "eq", value: "succeeded" },
        params: { ticketId: "{{ticket.id}}", status: "resolved", resolutionNotes: "Deployed {{steps.install.output.package}} from the approved catalog via automation." },
      },
      {
        key: "route_review",
        name: "Route to security review",
        action: "ticket.comment",
        when: { field: "steps.install.status", op: "eq", value: "failed" },
        params: {
          ticketId: "{{ticket.id}}",
          internal: true,
          body: "Automation could not match this request to the approved catalog ({{steps.install.error}}). Needs security review before installation.",
        },
      },
    ],
  },
  {
    key: "low-disk-space",
    name: "Low disk space notification",
    description: "When an imported diagnostic shows the system drive below 15% free, raises an alert, opens a ticket and queues a safe cleanup.",
    category: "Device health",
    trigger: { type: "event", event: "diagnostic.imported" },
    conditions: { field: "report.systemDriveFreePercent", op: "lt", value: 15 },
    requiresApproval: false,
    inputFields: [],
    steps: [
      {
        key: "ticket",
        name: "Open ticket",
        action: "ticket.create",
        params: {
          title: "Low disk space on {{asset.name}} ({{report.systemDriveFreePercent}}% free)",
          description:
            "Diagnostic report from {{report.collectedAt}} shows {{report.systemDriveFreeGb}} GB free on the system drive. Follow KB 'Low disk space remediation'.",
          priority: "medium",
          category: "hardware",
          requesterName: "Device health automation",
          requesterEmail: "{{asset.ownerEmail}}",
          assetId: "{{asset.id}}",
        },
      },
      { key: "cleanup", name: "Queue safe disk cleanup", action: "endpoint.disk_cleanup", params: { assetName: "{{asset.name}}" }, retries: 1 },
      {
        key: "notify",
        name: "Notify technicians",
        action: "notify",
        params: { audience: "technicians", title: "Low disk space: {{asset.name}}", body: "{{report.systemDriveFreePercent}}% free on the system drive." },
      },
    ],
  },
  {
    key: "unhealthy-device-alert",
    name: "Unhealthy device alert",
    description: "When an imported diagnostic scores below 60, opens a high-priority ticket linked to the device and notifies technicians.",
    category: "Device health",
    trigger: { type: "event", event: "diagnostic.imported" },
    conditions: { field: "report.healthScore", op: "lt", value: 60 },
    requiresApproval: false,
    inputFields: [],
    steps: [
      {
        key: "ticket",
        name: "Open high-priority ticket",
        action: "ticket.create",
        params: {
          title: "Device health critical: {{asset.name}} (score {{report.healthScore}})",
          description: "Findings: {{report.findingSummary}}",
          priority: "high",
          category: "hardware",
          requesterName: "Device health automation",
          requesterEmail: "{{asset.ownerEmail}}",
          assetId: "{{asset.id}}",
        },
      },
      {
        key: "notify",
        name: "Notify technicians",
        action: "notify",
        params: { audience: "technicians", title: "Unhealthy device: {{asset.name}}", body: "Health score {{report.healthScore}}. {{report.findingSummary}}" },
      },
    ],
  },
  {
    key: "account-lockout-resolution",
    name: "Account lockout resolution",
    description: "For lockout tickets, verifies identity, unlocks the account and asks the user to check devices with saved old passwords. Requires approval.",
    category: "Identity lifecycle",
    trigger: { type: "event", event: "ticket.created" },
    conditions: {
      all: [
        { field: "ticket.category", op: "in", value: ["account_access", "security"] },
        { field: "ticket.text", op: "matches", value: "locked out|lockout|account (is )?locked" },
      ],
    },
    requiresApproval: true,
    inputFields: [],
    steps: [
      { key: "verify", name: "Verify requester identity", action: "directory.verify_identity", params: { email: "{{ticket.requesterEmail}}", method: "manager_callback" } },
      { key: "unlock", name: "Unlock account", action: "directory.unlock_account", params: { email: "{{ticket.requesterEmail}}" }, retries: 2 },
      {
        key: "reply",
        name: "Update ticket",
        action: "ticket.comment",
        params: {
          ticketId: "{{ticket.id}}",
          internal: false,
          body: "Your account has been unlocked. If it locks again, a phone or second computer may still be using an old password — update or remove the account on those devices.",
        },
      },
      { key: "pending", name: "Set ticket to pending confirmation", action: "ticket.update", params: { ticketId: "{{ticket.id}}", status: "pending" } },
    ],
  },
  {
    key: "sla-escalation",
    name: "Automatic ticket escalation",
    description: "Hourly: raises the priority of open tickets that have breached SLA or are at risk, adds an internal note and notifies technicians.",
    category: "Service desk",
    trigger: { type: "schedule", schedule: { kind: "interval", minutes: 60 } },
    conditions: null,
    requiresApproval: false,
    inputFields: [],
    steps: [{ key: "escalate", name: "Escalate breaching tickets", action: "ticket.escalate_breaching", params: { maxTickets: 25 } }],
  },
  {
    key: "weekly-it-report",
    name: "AI-generated weekly IT report",
    description: "Mondays 08:00 UTC: compiles ticket, SLA, device and automation figures for the past week and writes an AI summary for IT leadership.",
    category: "Reporting",
    trigger: { type: "schedule", schedule: { kind: "weekly", dayOfWeek: 1, hour: 8 } },
    conditions: null,
    requiresApproval: false,
    inputFields: [],
    steps: [
      { key: "report", name: "Compile report", action: "report.weekly", params: { days: 7 } },
      {
        key: "notify",
        name: "Notify admins",
        action: "notify",
        params: { audience: "admins", title: "Weekly IT report is ready", body: "{{steps.report.output.headline}}" },
      },
    ],
  },
];
