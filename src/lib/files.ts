import "server-only";
import { randomUUID } from "crypto";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";

const ALLOWED = new Map<string, string>([
  ["pdf", "application/pdf"],
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["webp", "image/webp"],
  ["txt", "text/plain"],
  ["csv", "text/csv"],
  ["doc", "application/msword"],
  ["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ["xls", "application/vnd.ms-excel"],
  ["xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
]);
// fixes
export function uploadRoot() {
  return path.resolve(
    /*turbopackIgnore: true*/ process.env.UPLOAD_DIR || path.join(process.cwd(), "storage", "uploads"),
  );
}

export async function saveUpload(file: File) {
  if (!(file instanceof File) || file.size <= 0 || file.size > 10 * 1024 * 1024) {
    throw new Error("Files must be between 1 byte and 10 MB.");
  }
  const cleaned = path.basename(file.name).replace(/[^\w.\- ]+/g, "");
  const extension = cleaned.split(".").pop()?.toLowerCase() || "";
  if (!ALLOWED.has(extension)) throw new Error("This file type is not allowed.");
  const storedName = `${randomUUID()}.${extension}`;
  const root = uploadRoot();
  await mkdir(root, { recursive: true });
  const fullPath = path.resolve(root, storedName);
  if (!fullPath.startsWith(`${root}${path.sep}`)) throw new Error("Invalid file path.");
  await writeFile(fullPath, Buffer.from(await file.arrayBuffer()));
  return {
    originalName: cleaned.slice(0, 180) || `file.${extension}`,
    storedName,
    mimeType: ALLOWED.get(extension)!,
    size: file.size,
  };
}

export async function readStoredFile(storedName: string) {
  if (!/^[\w.-]+$/.test(storedName)) throw new Error("Invalid file.");
  const root = uploadRoot();
  const fullPath = path.resolve(root, storedName);
  if (!fullPath.startsWith(`${root}${path.sep}`)) throw new Error("Invalid file.");
  return readFile(/*turbopackIgnore: true*/ fullPath);
}
