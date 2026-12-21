import { afterEach, expect, it, vi } from "vitest";
import { defaultData } from "./data";
import { SyncStore, type Change } from "./sync";
import type { FinanceData } from "./types";

/** Serveur simulé : mêmes règles de révision que le vrai. */
function fakeServer() {
  const server = { revision: 0, data: null as FinanceData | null, mode: "ok" as "ok" | "down" | "lose-reply" };
  vi.stubGlobal("fetch", async (_: string, init?: RequestInit) => {
    if (server.mode === "down") throw new TypeError("réseau");
    const reply = (status: number, body: object) => new Response(JSON.stringify(body), { status });
    if (init?.method !== "PUT") return reply(200, { ...server, backupFailed: false });
    const body = JSON.parse(init.body as string);
    if (body.revision !== server.revision) return reply(409, { ...server, backupFailed: false });
    server.revision++;
    server.data = body.data;
    if (server.mode === "lose-reply") {
      server.mode = "ok";
      throw new TypeError("réseau");
    }
    return reply(200, { revision: server.revision, backupFailed: false });
  });
  return server;
}

const addGoal =
  (id: string): Change =>
  (d) =>
    d.goals.some((g) => g.id === id) ? d : { ...d, goals: [...d.goals, { id, name: id, target: 1, initial: 0 }] };
const ids = (d: FinanceData | null) => d?.goals.map((g) => g.id).filter((id) => id.length === 1);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("fusionne les ajouts de deux appareils", async () => {
  const server = fakeServer();
  const [a, b] = [new SyncStore(), new SyncStore()];
  await Promise.all([a.load(), b.load()]);
  a.update(addGoal("a"));
  await vi.waitFor(() => expect(server.revision).toBe(1));
  b.update(addGoal("b"));
  await vi.waitFor(() => expect(ids(server.data)).toEqual(["a", "b"]));
  await vi.waitFor(() => expect(b.hasPending()).toBe(false));
  expect(ids(b.getState().data)).toEqual(["a", "b"]);
});

it("garde les changements hors ligne puis les envoie", async () => {
  vi.useFakeTimers();
  const server = fakeServer();
  const store = new SyncStore();
  await store.load();
  server.mode = "down";
  store.update(addGoal("a"));
  await vi.advanceTimersByTimeAsync(10);
  expect(store.getState().offline).toBe(true);
  expect(ids(store.getState().data)).toEqual(["a"]);
  server.mode = "ok";
  await vi.advanceTimersByTimeAsync(5000);
  expect(ids(server.data)).toEqual(["a"]);
  expect(store.getState().offline).toBe(false);
});

it("n'ajoute pas deux fois si la réponse du serveur se perd", async () => {
  vi.useFakeTimers();
  const server = fakeServer();
  const store = new SyncStore();
  await store.load();
  server.mode = "lose-reply";
  store.update(addGoal("a"));
  await vi.advanceTimersByTimeAsync(6000);
  expect(ids(server.data)).toEqual(["a"]);
  expect(store.hasPending()).toBe(false);
});

it("part des objectifs par défaut quand le serveur est vide", async () => {
  fakeServer();
  const store = new SyncStore();
  await store.load();
  expect(store.getState()).toMatchObject({ status: "ready", data: defaultData() });
});
