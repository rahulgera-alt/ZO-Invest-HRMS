import { Setting } from "../../models/Settings";
import { asyncHandler } from "../../utils/asyncHandler";

export const getAllSettings = asyncHandler(async (_req, res) => {
  const rows = await Setting.find().lean();
  res.json({ succeeded: true, data: Object.fromEntries(rows.map((s) => [s.key, s.value])) });
});

export const putSetting = asyncHandler(async (req, res) => {
  const key = String(req.params.key);
  const value = req.body?.value !== undefined ? req.body.value : req.body;
  const doc = await Setting.findOneAndUpdate({ key }, { key, value }, { upsert: true, returnDocument: "after" });
  res.json({ succeeded: true, data: doc.value });
});
