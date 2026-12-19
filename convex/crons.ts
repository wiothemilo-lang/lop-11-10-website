import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";
const crons = cronJobs();
crons.interval("cleanup-abandoned-uploads", { hours: 24 }, internal.files.cleanupAbandoned, { cursor: null });
crons.interval("Clear expired signup checks", { minutes: 15 }, internal.auth.clearExpiredSignupChecks, {});
export default crons;
