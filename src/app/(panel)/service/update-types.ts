export interface UpdateJobStep {
  key: string;
  title: string;
  status: "pending" | "running" | "ok" | "error";
  detail?: string;
}
