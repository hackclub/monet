// Asks HCB how transfers are going and counts new donations, in dry run. Run it every hour.
import { dayInNewYork } from "../src/lib/format";
import { runSync } from "../src/server/jobs";
import { runJob } from "./job";

await runJob("hcb:sync", dayInNewYork(new Date()), runSync);
