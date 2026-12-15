import { defineApp } from "convex/server";
import { v } from "convex/values";
import auth from "@convex-dev/auth/convex.config.js";
import authGoogle from "@convex-dev/auth/components/google/convex.config.js";
import authPassword from "@convex-dev/auth/components/password/convex.config.js";
import authUsername from "@convex-dev/auth/components/username/convex.config.js";
import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";
const app = defineApp({ env: {
  AUTH_GOOGLE_CLIENT_ID: v.string(),
  AUTH_GOOGLE_CLIENT_SECRET: v.string(),
  SITE_URL: v.optional(v.string()),
  ADMIN_EMAIL: v.optional(v.string()),
  ADMIN_USERNAME: v.optional(v.string()),
  SEED_SECRET: v.optional(v.string()),
} });
app.use(auth);
app.use(authGoogle, { httpPrefix: "/oauth/google", env: {
  CLIENT_ID: app.env.AUTH_GOOGLE_CLIENT_ID,
  CLIENT_SECRET: app.env.AUTH_GOOGLE_CLIENT_SECRET,
} });
app.use(authPassword);
app.use(authUsername);
app.use(rateLimiter);
export default app;
