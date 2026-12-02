import type { z } from "zod";
import type * as V from "@workspace/api-zod";
import type { Evidence } from "./operational-evidence";
import type { LayoutState } from "./storage-map";
import type { IntelligenceState } from "./operational-alerts";
import type { LostStore } from "./lost-found-types";

export type Bag = z.infer<typeof V.GetBagsResponse>[number];
export type Task = z.infer<typeof V.GetBoardResponse>["tasks"][number];
export type Staff = z.infer<typeof V.GetWorkspaceResponse>["staff"][number] & {
  pinHash: string;
  email: string;
  clerkId?: string;
  failedAttempts: number;
  lockedUntil: number;
};
export type Event = z.infer<typeof V.GetActivityResponse>[number];
export type Report = z.infer<typeof V.GetReportsResponse>[number];
export type Preview = z.infer<typeof V.PreviewImportResponse>;
export type Version = z.infer<typeof V.GetImportsResponse>[number] & {
  rows: Preview["rows"];
};
export type State = {
  regional?: z.infer<typeof V.SaveSettingsBody>["regional"];
  lostFound?: LostStore;
  evidence?: Evidence;
  storageMap?: LayoutState;
  intelligence?: IntelligenceState;
  appearance?: { primaryColor: string; accentColor: string };
  nameAliases?: Record<string, string | null>;
  clubName: string;
  accessHash: string;
  cleaningStandard: string;
  pinEveryAction: boolean;
  columnMapping: Record<string, string>;
  staff: Staff[];
  bags: Bag[];
  tasks: Task[];
  imports: Version[];
  reports: Report[];
  activity: Event[];
};
export type Session = {
  namespace: string;
  userId: string;
  kiosk: boolean;
  selectedStaffId: string;
  selectedAt: number;
  expiresAt: number;
  device?: "phone" | "desktop";
};
export type Context = {
  state: State;
  session: Session;
  demo: boolean;
  clerkId: string;
  actor: Staff | undefined;
};
