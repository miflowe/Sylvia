import { CosmosClient, BulkOperationType, type JSONObject, type OperationInput } from "@azure/cosmos";
import { recordRun, type FeedHealth, type FeedId, type Observation } from "@sylvia/core";

let client: CosmosClient | undefined;
const db = () => (client ??= new CosmosClient({ endpoint: process.env.COSMOS_ENDPOINT!, key: process.env.COSMOS_KEY! })).database("sylvia");
const observations = () => db().container("observations");
const health = () => db().container("feedHealth");

/** Upserts in batches of 100 (Cosmos DB bulk limit). Returns how many failed. */
export async function upsertObservations(items: Observation[]): Promise<number> {
  let failed = 0;
  for (let i = 0; i < items.length; i += 100) {
    const ops: OperationInput[] = items.slice(i, i + 100).map((o) => ({
      operationType: BulkOperationType.Upsert,
      partitionKey: o.cellId,
      resourceBody: o as unknown as JSONObject,
    }));
    const res = await observations().items.bulk(ops, { continueOnError: true });
    failed += res.filter((r) => r.statusCode >= 300).length;
  }
  return failed;
}

export async function readHealth(id: FeedId): Promise<FeedHealth | undefined> {
  return (await health().item(id, id).read<FeedHealth>()).resource;
}

export async function allHealth(): Promise<FeedHealth[]> {
  return (await health().items.query<FeedHealth>("SELECT * FROM c").fetchAll()).resources;
}

/** Records whether a feed run really worked. Never throws: a logging problem must not stop the data. */
export async function saveRun(id: FeedId, run: { ok: boolean; items: number; note?: string }): Promise<void> {
  try {
    const prev = await readHealth(id).catch(() => undefined);
    await health().items.upsert(recordRun(prev, id, run, new Date().toISOString()));
  } catch (e) {
    console.error(`feed health ${id} not saved`, e);
  }
}

/** True when an official air quality station near these boxes reads 4 (Moderate) or worse. */
export async function poorAirIn(boxes: readonly (readonly [number, number, number, number])[]): Promise<boolean> {
  const { resources } = await observations()
    .items.query<{ location: { coordinates: [number, number] } }>("SELECT c.location FROM c WHERE c.kind = 'aqhi' AND c['value'] >= 3.5")
    .fetchAll();
  return resources.some(({ location: { coordinates: [x, y] } }) => boxes.some(([w, s, e, n]) => x >= w - 0.5 && x <= e + 0.5 && y >= s - 0.5 && y <= n + 0.5));
}
