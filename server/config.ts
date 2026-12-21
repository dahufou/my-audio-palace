import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

export const dataDir = resolve(process.env.DATA_DIR ?? join(root, "data"));
export const backupDir = resolve(process.env.BACKUP_DIR || join(dataDir, "sauvegardes"));
export const distDir = join(root, "dist");
export const port = Number(process.env.PORT ?? 8420);
export const host = process.env.HOST ?? "127.0.0.1";
