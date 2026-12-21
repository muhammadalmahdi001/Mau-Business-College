import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import {
  listAll,
  rateArticle,
  readArticle,
  removeArticle,
  saveArticle,
  searchPublished,
  weakArticles,
} from "../lib/support-kb-service.js";

export const supportKbRouter = Router();

function sendError(res: any, err: unknown) {
  const status = (err as { status?: number }).status ?? 500;
  res
    .status(status)
    .json({
      message: status === 500 ? "Something went wrong on our side." : (err as Error).message,
    });
}

const STAFF = ["COUNSELLOR", "REGISTRAR", "SUPER_ADMIN", "ICT_ADMIN"] as const;

// Any signed-in user can search published help.
supportKbRouter.get("/search", requireAuth, async (req, res) => {
  try {
    res.json(
      await searchPublished(
        String(req.query.q ?? ""),
        req.query.category ? String(req.query.category) : undefined,
      ),
    );
  } catch (e) {
    sendError(res, e);
  }
});
supportKbRouter.get("/articles/:id", requireAuth, async (req, res) => {
  try {
    res.json(await readArticle(req.params.id));
  } catch (e) {
    sendError(res, e);
  }
});
supportKbRouter.post("/articles/:id/feedback", requireAuth, async (req, res) => {
  const parsed = z.object({ helpful: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Say whether the article helped." });
  try {
    res.json(await rateArticle(req.params.id, parsed.data.helpful));
  } catch (e) {
    sendError(res, e);
  }
});

// Staff management.
supportKbRouter.get("/manage", requireAuth, requireRole(...STAFF), async (_req, res) => {
  try {
    res.json({ articles: await listAll(), weak: await weakArticles() });
  } catch (e) {
    sendError(res, e);
  }
});
const saveSchema = z.object({
  id: z.string().optional(),
  title: z.string(),
  body: z.string(),
  category: z.string().optional(),
  tags: z.array(z.string()).optional(),
  published: z.boolean().optional(),
});
supportKbRouter.post(
  "/manage",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    const parsed = saveSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Complete the article form." });
    try {
      res.status(parsed.data.id ? 200 : 201).json(await saveArticle(parsed.data, req.user!.id));
    } catch (e) {
      sendError(res, e);
    }
  },
);
supportKbRouter.delete(
  "/manage/:id",
  requireAuth,
  requireRole(...STAFF),
  async (req: AuthedRequest, res) => {
    try {
      await removeArticle(req.params.id, req.user!.id);
      res.status(204).end();
    } catch (e) {
      sendError(res, e);
    }
  },
);

// A30 SUP001 — shared support-service bridge. Raw JSON body is needed to verify the HMAC.
import { receive } from "../lib/support-bridge-service.js";
import { bridgeConfig } from "../lib/support-bridge-rules.js";

supportKbRouter.post("/bridge/inbound", async (req, res) => {
  try {
    res.json(
      await receive(Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "", {
        timestamp: req.header("x-bridge-timestamp"),
        signature: req.header("x-bridge-signature"),
      }),
    );
  } catch (e) {
    sendError(res, e);
  }
});
supportKbRouter.get("/bridge/status", requireAuth, requireRole(...STAFF), (_req, res) => {
  res.json(bridgeConfig());
});
