import multer from "multer";
import path from "path";
import { ApiError } from "../../utils/ApiError";

const ALLOWED_MIME =
  /^(application\/pdf|image\/(png|jpe?g|webp|gif)|application\/(msword|vnd\.openxmlformats-officedocument\.[\w.]+|vnd\.ms-excel|vnd\.ms-powerpoint)|text\/(plain|csv))$/i;

const ALLOWED_EXT = new Set([
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".ppt",
  ".pptx",
  ".txt",
  ".csv",
]);

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED_MIME.test(file.mimetype || "") || (ext && !ALLOWED_EXT.has(ext))) {
      cb(new ApiError(400, "Unsupported file type. Upload a PDF, image, Word, Excel, PowerPoint, or text/CSV file.", "INVALID_FILE_TYPE"));
      return;
    }
    cb(null, true);
  },
});
