import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultData } from "../src/lib/data.ts";
import { createApp } from "./app.ts";
import { setPassword } from "./auth.ts";

const withBalance = (initial: number) => ({
  ...defaultData(),
  accounts: [{ id: "compte-principal", name: "Compte courant", initial }],
});

const PASSWORD = "un mot de passe";
let dir: string;
let url: string;
let close: () => void;

async function start() {
  const { server } = await createApp({ dataDir: dir, backupDir: join(dir, "bak"), distDir: join(dir, "dist") });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => {
    server.closeAllConnections();
    server.close();
  };
}

const send = (method: string, path: string, body: unknown, cookie = "") =>
  fetch(url + path, {
    method,
    headers: { "Content-Type": "application/json", cookie },
    body: JSON.stringify(body),
  });

async function login() {
  const res = await send("POST", "/api/login", { password: PASSWORD });
  return res.headers.get("set-cookie")!.split(";")[0]!;
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "finance-"));
  await setPassword(dir, PASSWORD);
  await start();
});
afterEach(async () => {
  close();
  await rm(dir, { recursive: true });
});

describe("accès", () => {
  it("refuse sans session, avec un mauvais mot de passe ou un cookie falsifié", async () => {
    expect((await fetch(`${url}/api/data`)).status).toBe(401);
    expect((await send("PUT", "/api/data", { revision: 0, data: defaultData() })).status).toBe(401);
    expect((await send("POST", "/api/login", { password: "faux" })).status).toBe(401);
    const forged = `session=${Date.now() + 1e9}.${"0".repeat(64)}`;
    expect((await fetch(`${url}/api/data`, { headers: { cookie: forged } })).status).toBe(401);
  });

  it("bloque après 10 essais, même simultanés", async () => {
    const tries = await Promise.all(Array.from({ length: 14 }, () => send("POST", "/api/login", { password: "x" })));
    expect(tries.filter((r) => r.status === 429)).toHaveLength(4);
    expect((await send("POST", "/api/login", { password: PASSWORD })).status).toBe(429);
  });

  it("changer le mot de passe ferme les sessions ouvertes", async () => {
    const cookie = await login();
    close();
    await setPassword(dir, "un autre mot de passe");
    await start();
    expect((await fetch(`${url}/api/data`, { headers: { cookie } })).status).toBe(401);
  });

  it("ne sert aucun fichier hors de dist", async () => {
    expect((await fetch(`${url}/..%2fauth.json`)).status).toBe(404);
    expect((await fetch(`${url}/%2e%2e/auth.json`)).status).toBe(404);
  });
});

describe("données", () => {
  it("enregistre, relit après redémarrage et refuse une révision dépassée", async () => {
    const cookie = await login();
    const data = withBalance(123);
    expect((await send("PUT", "/api/data", { revision: 0, data }, cookie)).status).toBe(200);
    const late = await send("PUT", "/api/data", { revision: 0, data: defaultData() }, cookie);
    expect(late.status).toBe(409);
    expect(await late.json()).toMatchObject({ revision: 1, data });
    close();
    await start();
    expect(await (await fetch(`${url}/api/data`, { headers: { cookie } })).json()).toMatchObject({ revision: 1, data });
  });

  it("de deux écritures simultanées, une seule passe", async () => {
    const cookie = await login();
    const put = () => send("PUT", "/api/data", { revision: 0, data: defaultData() }, cookie);
    const statuses = (await Promise.all([put(), put()])).map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
  });

  it("refuse des données invalides", async () => {
    const cookie = await login();
    expect((await send("PUT", "/api/data", { revision: 0, data: { version: 1 } }, cookie)).status).toBe(400);
  });

  it("copie l'état du jour avant de le modifier et conserve 60 copies", async () => {
    const cookie = await login();
    await send("PUT", "/api/data", { revision: 0, data: withBalance(1) }, cookie);
    await send("PUT", "/api/data", { revision: 1, data: withBalance(2) }, cookie);
    await send("PUT", "/api/data", { revision: 2, data: withBalance(3) }, cookie);
    const [today] = await readdir(join(dir, "bak"));
    expect(JSON.parse(await readFile(join(dir, "bak", today!), "utf8")).data.accounts[0].initial).toBe(1);

    await rm(join(dir, "bak", today!));
    for (let i = 0; i < 70; i++) {
      await writeFile(join(dir, "bak", `donnees-2020-01-${i + 10}.json`), "{}");
    }
    close();
    await start();
    const kept = await readdir(join(dir, "bak"));
    expect(kept).toHaveLength(60);
    expect(kept).toContain(today);
  });

  it("convertit au démarrage les données d'avant les comptes multiples", async () => {
    const t = { id: "1", date: "2026-02-01", label: "Pain", amount: -100, kind: "expense" };
    const v1 = { version: 1, initialBalance: 500, transactions: [t], goals: [] };
    await writeFile(join(dir, "donnees.json"), JSON.stringify({ revision: 7, data: v1 }));
    close();
    await start();
    const res = await fetch(`${url}/api/data`, { headers: { cookie: await login() } });
    expect(await res.json()).toMatchObject({
      revision: 7,
      data: {
        version: 3,
        savings: [],
        accounts: [{ id: "compte-principal", initial: 500 }],
        transactions: [{ ...t, accountId: "compte-principal" }],
      },
    });
  });

  it("refuse de démarrer sur un fichier abîmé", async () => {
    await writeFile(join(dir, "donnees.json"), '{"revision":1,"data":{}}');
    await expect(createApp({ dataDir: dir, backupDir: join(dir, "bak"), distDir: join(dir, "dist") })).rejects.toThrow(
      /illisible/,
    );
  });
});
