import type { GroupRef } from "../api.ts";

/** A group the press names as author, not one it only mentions. */
export const isAccused = ({ role }: GroupRef): boolean =>
  role.endsWith("autor");
