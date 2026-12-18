import { getSetting, setSetting } from "./store";
import {
  DEF_BACKUP,
  DEF_RETENTION,
  DEF_TG,
  type BackupCfg,
  type RetentionCfg,
  type SchedState,
  type TgSettings,
} from "./maintenance-types";

export async function getTg(): Promise<TgSettings> {
  return { ...DEF_TG, ...(await getSetting<Partial<TgSettings>>("telegram", {})) };
}
export const saveTg = (v: TgSettings) => setSetting("telegram", v);

export async function getBackupCfg(): Promise<BackupCfg> {
  return { ...DEF_BACKUP, ...(await getSetting<Partial<BackupCfg>>("backup", {})) };
}
export const saveBackupCfg = (v: BackupCfg) => setSetting("backup", v);

export async function getRetentionCfg(): Promise<RetentionCfg> {
  return { ...DEF_RETENTION, ...(await getSetting<Partial<RetentionCfg>>("retention", {})) };
}
export const saveRetentionCfg = (v: RetentionCfg) => setSetting("retention", v);

export const getSched = () => getSetting<SchedState>("sched", { backup: 0, cleanup: 0 });
export const saveSched = (v: SchedState) => setSetting("sched", v);
