import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";
const crons = cronJobs();
crons.interval("cleanup-abandoned-uploads", { hours: 24 }, internal.files.cleanupAbandoned, { cursor: null });
export default crons;
