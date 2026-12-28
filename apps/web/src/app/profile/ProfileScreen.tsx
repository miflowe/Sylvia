"use client";
import Link from "next/link";
import { checklistProgress } from "@sylvia/core";
import { YardArt } from "@/components/HillArt";
import { HillPage } from "@/components/HillPage";
import { Icon } from "@/components/Icon";
import { useLook } from "@/lib/look";
import { AccountCard } from "./AccountCard";
import { FireSmartChecklist, useChecklist } from "./FireSmartChecklist";
import { SavedScans } from "./SavedScans";
import { Settings } from "./Settings";

export function ProfileScreen() {
  const look = useLook();
  const list = useChecklist();
  const p = checklistProgress(list.done);
  const all = p.done === p.total;
  return (
    <HillPage
      look={look}
      hi="your place"
      title={!list.loaded || p.done === 0 ? "Start with one step." : all ? `All ${p.total} steps done.` : `${p.done} of ${p.total} steps done.`}
      sub={all ? "Look again each spring." : "Tick a step and watch the yard change."}
      art={<YardArt done={list.done} />}
    >
      <FireSmartChecklist {...list} />
      <Settings />
      <SavedScans />
      <AccountCard />
      <section aria-labelledby="more" style={{ display: "grid", gap: "var(--space-2)" }}>
        <h2 id="more" className="sectionTitle">More</h2>
        <ul className="list">
          <li>
            <Link href="/communities/central-okanagan" className="listRow">
              <span className="listIcon"><Icon name="building" size={20} /></span>
              <span className="listText">
                <span className="listTitle">Community view</span>
                <span className="listSub">For towns: see Central Okanagan</span>
              </span>
              <Icon name="chevronRight" size={20} className="chevron" />
            </Link>
          </li>
          <li>
            <Link href="/privacy" className="listRow">
              <span className="listIcon"><Icon name="shieldCheck" size={20} /></span>
              <span className="listText"><span className="listTitle">Privacy</span></span>
              <Icon name="chevronRight" size={20} className="chevron" />
            </Link>
          </li>
          <li>
            <Link href="/terms" className="listRow">
              <span className="listIcon"><Icon name="doc" size={20} /></span>
              <span className="listText"><span className="listTitle">Terms and safety</span></span>
              <Icon name="chevronRight" size={20} className="chevron" />
            </Link>
          </li>
        </ul>
      </section>
    </HillPage>
  );
}
