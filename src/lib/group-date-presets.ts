export type DatePreset = "all" | "today" | "yesterday" | "last7" | "thisMonth" | "custom";

export const PRESETS: { id: DatePreset; label: string }[] = [
  { id: "all", label: "All time" },
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "last7", label: "Last 7 days" },
  { id: "thisMonth", label: "This month" },
  { id: "custom", label: "Custom range" },
];
