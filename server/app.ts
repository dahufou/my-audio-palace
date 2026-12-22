import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { isFinanceData } from "../src/lib/data.ts";
import { loadAuth } from "./auth.ts";
import { openStore } from "./store.ts";

const MAX_BODY = 20 * 1024 * 1024;
const MAX_ATTEMPTS = 10;
const ATTEMPTS_WINDOW = 15 * 60 * 1000;

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function createApp(options: { dataDir: string; backupDir: string; distDir: string }) {
  const auth = await loadAuth(options.dataDir);
  const store = await openStore(options.dataDir, options.backupDir);
  const distDir = resolve(options.distDir);
  const attempts = new Map<string, { count: number; until: number }>();

  /** Compte l'essai avant de vérifier le mot de passe, pour qu'une rafale ne passe pas. */
  function limitAttempts(ip: string) {
    const now = Date.now();
    for (const [key, a] of attempts) if (a.until <= now) attempts.delete(key);
    const entry = attempts.get(ip) ?? { count: 0, until: now + ATTEMPTS_WINDOW };
    if (entry.count >= MAX_ATTEMPTS) throw new HttpError(429, "Trop d'essais");
    entry.count++;
    attempts.set(ip, entry);
  }

  async function api(req: IncomingMessage, res: ServerResponse, path: string) {
    const route = `${req.method} ${path}`;
    if (route === "POST /api/login") {
      const ip = req.socket.remoteAddress ?? "";
      const body = await readJson(req);
      limitAttempts(ip);
      if (typeof body.password !== "string" || !(await auth.checkPassword(body.password)))
        throw new HttpError(401, "Mot de passe incorrect");
      attempts.delete(ip);
      res.setHeader("Set-Cookie", auth.sessionCookie());
      return sendJson(res, 200, {});
    }
    if (route === "POST /api/logout") {
      res.setHeader("Set-Cookie", auth.clearCookie());
      return sendJson(res, 200, {});
    }
    if (!auth.isLoggedIn(req.headers.cookie)) throw new HttpError(401, "Connexion requise");
    if (route === "GET /api/data") {
      res.setHeader("Set-Cookie", auth.sessionCookie()); // Prolonge la session à chaque visite.
      return sendJson(res, 200, store.snapshot());
    }
    if (route === "PUT /api/data") {
      const { revision, data } = await readJson(req);
      if (typeof revision !== "number" || !isFinanceData(data)) throw new HttpError(400, "Données invalides");
      if (!(await store.save(revision, data))) return sendJson(res, 409, store.snapshot());
      const { revision: saved, backupFailed } = store.snapshot();
      return sendJson(res, 200, { revision: saved, backupFailed });
    }
    throw new HttpError(404, "Introuvable");
  }

  async function page(req: IncomingMessage, res: ServerResponse, path: string) {
    if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "Méthode refusée");
    const file = resolve(join(distDir, path === "/" ? "index.html" : path));
    if (!file.startsWith(distDir + sep)) throw new HttpError(404, "Introuvable");
    const content = await readFile(file).catch(() => {
      throw new HttpError(404, "Introuvable");
    });
    res.writeHead(200, {
      "Content-Type": MIME[extname(file)] ?? "application/octet-stream",
      // Les fichiers de assets/ changent de nom à chaque version.
      "Cache-Control": path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
    });
    res.end(req.method === "HEAD" ? undefined : content);
  }

  const server = createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    try {
      let path: string;
      try {
        path = decodeURIComponent((req.url ?? "/").split("?")[0]!);
      } catch {
        throw new HttpError(400, "Adresse invalide");
      }
      await (path.startsWith("/api/") ? api(req, res, path) : page(req, res, path));
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      if (res.headersSent) return res.destroy();
      const [status, message] = error instanceof HttpError ? [error.status, error.message] : [500, "Erreur du serveur"];
      if (!req.complete) res.setHeader("Connection", "close");
      sendJson(res, status, { error: message });
    }
  });

  return { server, backup: store.backup };
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!req.headers["content-type"]?.startsWith("application/json")) throw new HttpError(415, "JSON attendu");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "Contenu trop volumineux");
    chunks.push(chunk);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (typeof body === "object" && body !== null) return body as Record<string, unknown>;
  } catch {
    // Même réponse qu'un JSON valide mais inattendu.
  }
  throw new HttpError(400, "JSON invalide");
}
