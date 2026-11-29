import type { z } from "zod";
import type * as V from "@workspace/api-zod";

export type LostRecord = Omit<z.infer<typeof V.GetLostItemResponse>, "photos" | "ageDays">;
export type LostPhotoRecord = z.infer<typeof V.CompleteLostPhotoUploadResponse> & {
  path: string;
  staffId: string;
  createdAt: string;
  itemId?: string;
};
export type LostUpload = {
  id: string; path: string; name: string; size: number; contentType: string;
  staffId: string; expiresAt: number;
};
export type LostStore = {
  nextNumber: number;
  retentionDays: number;
  items: LostRecord[];
  photos: LostPhotoRecord[];
  uploads: LostUpload[];
};
