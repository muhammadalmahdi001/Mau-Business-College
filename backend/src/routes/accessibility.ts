import { Router, Request, Response } from "express";
import { requireAuth } from "../middleware/auth.js";
import { prisma } from "../lib/prisma.js";
import { validatePrefsPatch, DEFAULT_PREFS } from "../lib/accessibility-prefs.js"; // A10

const router = Router();

// LMS039 — Accessibility controls and preferences

// Get current user's accessibility preferences
router.get("/preferences", requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;

    let prefs = await prisma.userAccessibilityPreferences.findUnique({
      where: { userId },
    });

    // Return defaults if not yet created
    if (!prefs) {
      prefs = {
        id: "",
        userId,
        fontSize: 16,
        lineHeight: 1.5,
        contrastMode: "normal",
        dyslexiaFriendlyFont: false,
        reducedMotion: false,
        screenReaderOptimized: false,
        // LMS025 — low-bandwidth mode
        lowBandwidthMode: false,
        updatedAt: new Date(),
      };
    }

    res.json(prefs);
  } catch (err: any) {
    res.status(500).json({ message: "Could not load your preferences." });
  }
});

// Save/update accessibility preferences (A10: strict validation, { message } errors, only the keys sent are changed)
router.put("/preferences", requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const v = validatePrefsPatch(req.body);
    if (!v.ok) return res.status(400).json({ message: v.message });
    const prefs = await prisma.userAccessibilityPreferences.upsert({
      where: { userId },
      create: { userId, ...DEFAULT_PREFS, ...v.data },
      update: v.data,
    });
    res.json(prefs);
  } catch {
    res.status(500).json({ message: "Could not save your preferences." });
  }
});

// Reset preferences to defaults
router.post("/preferences/reset", requireAuth, async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;

    const prefs = await prisma.userAccessibilityPreferences.upsert({
      where: { userId },
      create: {
        userId,
      },
      update: {
        fontSize: 16,
        lineHeight: 1.5,
        contrastMode: "normal",
        dyslexiaFriendlyFont: false,
        reducedMotion: false,
        screenReaderOptimized: false,
        lowBandwidthMode: false,
      },
    });

    res.json(prefs);
  } catch (err: any) {
    res.status(500).json({ message: "Could not reset your preferences." });
  }
});

export default router;
