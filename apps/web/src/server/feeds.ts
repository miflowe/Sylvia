import "server-only";
import { feedStatuses, type FeedHealth, type FeedStatus } from "@sylvia/core";
import { container } from "./cosmos";

let hit: { at: number; docs: FeedHealth[] } | undefined;

/** Which data sources are working right now (cached for a minute). If this can't be read, nothing is claimed either way. */
export async function feedsNow(): Promise<FeedStatus[]> {
  if (!hit || Date.now() - hit.at > 60_000) {
    try {
      const { resources } = await container("feedHealth").items.query<FeedHealth>("SELECT * FROM c").fetchAll();
      hit = { at: Date.now(), docs: resources };
    } catch (e) {
      console.warn("Feed health unavailable", e instanceof Error ? e.message : e);
      return feedStatuses([], new Date().toISOString());
    }
  }
  return feedStatuses(hit.docs, new Date().toISOString());
}

export const feedsDown = async (): Promise<FeedStatus[]> => (await feedsNow()).filter((f) => f.state === "down");
