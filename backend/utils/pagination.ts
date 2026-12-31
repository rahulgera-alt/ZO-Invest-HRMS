import type { Request } from "express";

export interface PageParams {
  pageNumber: number;
  pageSize: number;
  skip: number;
}

export interface KekaPagedResponse<T> {
  succeeded: true;
  message: string;
  errors: string[];
  data: T[];
  pageNumber: number;
  pageSize: number;
  firstPage: string;
  lastPage: string;
  totalPages: number;
  totalRecords: number;
  nextPage: string | null;
  previousPage: string | null;
}

export function parsePageParams(query: Record<string, unknown>, defaultSize = 100, maxSize = 200): PageParams {
  const rawPage = Number(query.pageNumber ?? query.page ?? 1);
  const rawSize = Number(query.pageSize ?? query.limit ?? defaultSize);
  const pageNumber = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const pageSize = Number.isFinite(rawSize) && rawSize >= 1 ? Math.min(maxSize, Math.floor(rawSize)) : defaultSize;
  return { pageNumber, pageSize, skip: (pageNumber - 1) * pageSize };
}

function buildPageUrl(req: Request, pageNumber: number, pageSize: number): string {
  const url = new URL(`${req.protocol}://${req.get("host") ?? "localhost"}${req.originalUrl}`);
  url.searchParams.set("pageNumber", String(pageNumber));
  url.searchParams.set("pageSize", String(pageSize));
  return url.toString();
}

/** Formats paginated results in the exact envelope Keka v1 APIs return. */
export function kekaPaged<T>(
  req: Request,
  data: T[],
  totalRecords: number,
  params: PageParams,
  message = "Success"
): KekaPagedResponse<T> {
  const totalPages = Math.max(1, Math.ceil(totalRecords / params.pageSize));
  return {
    succeeded: true,
    message,
    errors: [],
    data,
    pageNumber: params.pageNumber,
    pageSize: params.pageSize,
    firstPage: buildPageUrl(req, 1, params.pageSize),
    lastPage: buildPageUrl(req, totalPages, params.pageSize),
    totalPages,
    totalRecords,
    nextPage: params.pageNumber < totalPages ? buildPageUrl(req, params.pageNumber + 1, params.pageSize) : null,
    previousPage: params.pageNumber > 1 ? buildPageUrl(req, params.pageNumber - 1, params.pageSize) : null,
  };
}

export function kekaSingle<T>(data: T, message = "Success") {
  return {
    succeeded: true,
    message,
    errors: [],
    data,
  };
}

export function parseCsvParam(value: unknown): string[] {
  if (typeof value !== "string") return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
