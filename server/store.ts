import { access, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { readFinanceData } from "../src/lib/data.ts";
import { today } from "../src/lib/format.ts";
import type { FinanceData } from "../src/lib/types.ts";
import { writeAtomic } from "./files.ts";

const KEPT_BACKUPS = 60;
const BACKUP_NAME = /^donnees-\d{4}-\d{2}-\d{2}\.json$/;

interface Saved {
  revision: number;
  data: FinanceData | null;
}

export async function openStore(dataDir: string, backupDir: string) {
  const path = join(dataDir, "donnees.json");
  let current = await read(path);
  let backupFailed = false;
  let queue: Promise<unknown> = Promise.resolve();

  /** Les écritures passent une par une, pour que le contrôle de révision reste fiable. */
  function exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  }

  async function backup() {
    if (current.data === null) return;
    try {
      await mkdir(backupDir, { recursive: true, mode: 0o700 });
      const target = join(backupDir, `donnees-${today()}.json`);
      const exists = await access(target).then(
        () => true,
        () => false,
      );
      if (!exists) {
        await writeAtomic(target, JSON.stringify(current));
        const old = (await readdir(backupDir)).filter((f) => BACKUP_NAME.test(f)).sort();
        await Promise.all(old.slice(0, -KEPT_BACKUPS).map((f) => rm(join(backupDir, f))));
      }
      backupFailed = false;
    } catch (error) {
      backupFailed = true;
      console.error("Copie de sauvegarde impossible :", error);
    }
  }

  await exclusive(backup);

  return {
    snapshot: () => ({ ...current, backupFailed }),
    /** Copie du jour, si elle n'existe pas encore. */
    backup: () => exclusive(backup),
    /** Renvoie false si un autre appareil a écrit depuis la révision indiquée. */
    save: (revision: number, data: FinanceData) =>
      exclusive(async () => {
        if (revision !== current.revision) return false;
        await backup(); // L'état du début de journée est mis de côté avant d'être modifié.
        const next = { revision: revision + 1, data };
        await writeAtomic(path, JSON.stringify(next));
        current = next;
        return true;
      }),
  };
}

async function read(path: string): Promise<Saved> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { revision: 0, data: null };
    throw error;
  }
  const saved = JSON.parse(text) as { revision: number; data: unknown };
  const data = readFinanceData(saved.data);
  // Mieux vaut refuser de démarrer que repartir de zéro et écraser un fichier abîmé.
  if (!Number.isSafeInteger(saved.revision) || data === null) {
    throw new Error(`${path} est illisible. Remplacez-le par une copie du dossier de sauvegarde.`);
  }
  return { revision: saved.revision, data };
}
