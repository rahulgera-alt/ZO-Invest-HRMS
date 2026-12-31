import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import { connectDatabase, disconnectDatabase } from "./config/database";
import { env } from "./config/env";
import { errorHandler, notFoundHandler } from "./middlewares/errorMiddleware";
import routes from "./routes";

export function createApp() {
  const app = express();
  app.set("etag", false);
  if (env.trustProxyHops) app.set("trust proxy", env.trustProxyHops);

  app.use(helmet());
  app.use(
    cors({
      origin: env.corsOrigins,
      credentials: true,
    })
  );

  if (!env.isTest) {
    morgan.token("path", (req) => req.url?.split("?")[0]);
    app.use(morgan(":method :path :status :response-time ms"));
  }

  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ extended: true }));

  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  app.use(routes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

async function bootstrap() {
  await connectDatabase();
  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`[server] ZOInvest HRMS backend listening on http://localhost:${env.port}`);
    console.log(`[server] Keka-compatible API ready at http://localhost:${env.port}/api/v1`);
  });

  const shutdown = async () => {
    server.close();
    await disconnectDatabase();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

if (require.main === module) {
  void bootstrap().catch((err) => {
    console.error("[server] Failed to start:", env.isProd ? (err as Error)?.name : err);
    process.exit(1);
  });
}
