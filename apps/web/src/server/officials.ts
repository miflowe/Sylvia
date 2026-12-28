import "server-only";
import { pointInArea, type HomeNotice, type LatLon, type OfficialNoticeDoc } from "@sylvia/core";
import { container } from "./cosmos";

/** Official evacuation orders and alerts whose area covers this point. Orders first. */
export async function noticesFor(at: LatLon): Promise<HomeNotice[]> {
  const { resources } = await container("officialAlerts")
    .items.query<OfficialNoticeDoc>({
      query: "SELECT * FROM c WHERE c.bbox[0] <= @lon AND c.bbox[2] >= @lon AND c.bbox[1] <= @lat AND c.bbox[3] >= @lat AND (NOT IS_DEFINED(c.expiresAt) OR c.expiresAt > @now)",
      parameters: [{ name: "@lon", value: at.lon }, { name: "@lat", value: at.lat }, { name: "@now", value: new Date().toISOString() }],
    })
    .fetchAll();
  return resources
    .filter((d) => pointInArea(at, d.area))
    .map(({ kind, agency, areaName, issuedAt, url, source }) => ({ kind, agency, areaName, issuedAt, url, source }))
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "order" ? -1 : 1));
}
