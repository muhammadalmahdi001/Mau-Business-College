import type { Feature } from "./kit";
import { SCREEN_BY_ID } from "./screens";
import { SPECS_A } from "./specs-a";
import { SPECS_B } from "./specs-b";
import { SPECS_C } from "./specs-c";
import { SPECS_D } from "./specs-d";
import { SPECS_E1 } from "./specs-e1";
import { SPECS_E2 } from "./specs-e2";
import { SPECS_E3 } from "./specs-e3";
import { SPECS_E4 } from "./specs-e4";
import { SPECS_E5 } from "./specs-e5";
import { SPECS_E6 } from "./specs-e6";
import { SPECS_E7 } from "./specs-e7";
import { SPECS_E8 } from "./specs-e8";
import { SPECS_E9 } from "./specs-e9";
import { SPECS_E10 } from "./specs-e10";
import { SPECS_E11 } from "./specs-e11";
import { applyRecordSaves } from "./records-on-save";

/** Every F5 feature by service code. Building the map also checks the table is sound, so a typo fails at start-up, not in front of a learner. */
export const ALL_SPECS: Feature[] = [
  ...SPECS_A,
  ...SPECS_B,
  ...SPECS_C,
  ...SPECS_D,
  ...SPECS_E1,
  ...SPECS_E2,
  ...SPECS_E3,
  ...SPECS_E4,
  ...SPECS_E5,
  ...SPECS_E6,
  ...SPECS_E7,
  ...SPECS_E8,
  ...SPECS_E9,
  ...SPECS_E10,
  ...SPECS_E11,
];

function build(): Map<string, Feature> {
  const m = new Map<string, Feature>();
  for (const f of ALL_SPECS) {
    if (m.has(f.code)) throw new Error(`feature ${f.code} is defined twice`);
    const screen = SCREEN_BY_ID.get(f.screen);
    if (!screen) throw new Error(`feature ${f.code} is on an unknown screen ${f.screen}`);
    if (!screen.groups.some((g) => g.id === f.group))
      throw new Error(`feature ${f.code} is in an unknown group ${f.screen}/${f.group}`);
    if (!f.personas.length) throw new Error(`feature ${f.code} has no role`);
    m.set(f.code, f);
  }
  return m;
}
applyRecordSaves(ALL_SPECS);
export const FEATURES = build();
