import type {
  AssetHealth,
  AssetStatus,
  AssetType,
  RunStatus,
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from "./types";

export const STATUS_LABEL: Record<TicketStatus, string> = {
  new: "New",
  open: "Open",
  in_progress: "In progress",
  pending: "Pending",
  resolved: "Resolved",
  closed: "Closed",
};

export const PRIORITY_LABEL: Record<TicketPriority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
};

export const CATEGORY_LABEL: Record<TicketCategory, string> = {
  network: "Network",
  account_access: "Account & access",
  email_collaboration: "Email & collaboration",
  hardware: "Hardware",
  software: "Software",
  printing: "Printing",
  security: "Security",
  other: "Other",
};

export const ASSET_TYPE_LABEL: Record<AssetType, string> = {
  laptop: "Laptop",
  desktop: "Desktop",
  server: "Server",
  printer: "Printer",
  network_device: "Network device",
  mobile: "Mobile",
};

export const ASSET_STATUS_LABEL: Record<AssetStatus, string> = {
  active: "Active",
  in_repair: "In repair",
  in_storage: "In storage",
  retired: "Retired",
};

export const HEALTH_LABEL: Record<AssetHealth, string> = {
  healthy: "Healthy",
  warning: "Warning",
  critical: "Critical",
  unknown: "Unknown",
};

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  pending_approval: "Awaiting approval",
  running: "Running",
  succeeded: "Succeeded",
  failed: "Failed",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

export const OPEN_STATUSES: readonly TicketStatus[] = ["new", "open", "in_progress", "pending"];
export const isOpenStatus = (s: TicketStatus) => OPEN_STATUSES.includes(s);
