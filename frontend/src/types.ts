export type Role = "worker" | "contractor";
export type EntryType = "Work" | "Overtime" | "Advance" | "Payment";
export type ShareStatus = "Private" | "Pending" | "Acknowledged" | "Disputed";

export interface DiaryEntry {
  id: string;
  date: string;
  type: EntryType;
  title: string;
  hours?: number;
  amount?: number;
  expectedAmount?: number;
  site: string;
  notes: string;
  ownerRole: Role;
  shareStatus: ShareStatus;
  sharedWith?: string;
}

export interface WorkOpportunity {
  id: string;
  title: string;
  area: string;
  wage: string;
  date: string;
  status: "New" | "Accepted" | "Declined";
}