import { randomUUID } from "node:crypto";
import { Storage } from "@google-cloud/storage";
import sharp from "sharp";
import type { Context } from "./operation-types";
import { assert, readAccess } from "./operation-store";
import { lostActor, lostStore } from "./lost-found";

const REPLIT_SIDECAR_ENDPOINT = "http://127.0.0.1:1106";
// Replit's standard sidecar authentication, shared by development and publishing.
const objectStorageClient = new Storage({
  credentials: {
    audience: "replit",
    subject_token_type: "access_token",
    token_url: `${REPLIT_SIDECAR_ENDPOINT}/token`,
    type: "external_account",
    credential_source: {
      url: `${REPLIT_SIDECAR_ENDPOINT}/credential`,
      format: { type: "json", subject_token_field_name: "access_token" },
    },
    universe_domain: "googleapis.com",
  },
  projectId: "",
});
function fileFor(path: string) {
  const match = /^\/([^/]+)\/(.+)$/.exec(path);
  assert(match, "Invalid private photo path.", 500);
  return objectStorageClient.bucket(match[1]!).file(match[2]!);
}
export async function requestLostUpload(ctx: Context, input: { name: string; size: number; contentType: string }) {
  const user = lostActor(ctx), store = lostStore(ctx), directory = process.env.PRIVATE_OBJECT_DIR;
  assert(directory, "Photo storage is not available. You can still log this item without photographs.", 503);
  store.uploads = store.uploads.filter(u => u.expiresAt > Date.now());
  assert(store.uploads.filter(u => u.staffId === user.id).length < 20, "Too many pending photographs. Wait before uploading more.", 429);
  const id = randomUUID(), path = `${directory}/lost-found/pending/${id}`;
  const parts = /^\/?([^/]+)\/(.+)$/.exec(path);
  assert(parts, "Private photo storage is not configured correctly.", 503);
  const signed = await fetch(`${REPLIT_SIDECAR_ENDPOINT}/object-storage/signed-object-url`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bucket_name: parts[1], object_name: parts[2], method: "PUT", expires_at: new Date(Date.now() + 900000).toISOString() }),
    signal: AbortSignal.timeout(30000),
  });
  assert(signed.ok, "Photo upload could not start. Please retry or save without photographs.", 503);
  const response = await signed.json() as { signed_url: string };
  store.uploads.push({ id, path: path.startsWith("/") ? path : `/${path}`, ...input, staffId: user.id, expiresAt: Date.now() + 3600000 });
  return { uploadId: id, uploadURL: response.signed_url };
}
export async function completeLostUpload(ctx: Context, uploadId: string) {
  const user = lostActor(ctx), store = lostStore(ctx), upload = store.uploads.find(u => u.id === uploadId);
  assert(upload && upload.staffId === user.id && upload.expiresAt > Date.now(), "This photo upload is unavailable or expired.", 404);
  const source = fileFor(upload.path);
  const [exists] = await source.exists();
  assert(exists, "Upload the image before confirming it.");
  const [metadata] = await source.getMetadata();
  assert(Number(metadata.size) > 0 && Number(metadata.size) <= 5242880 && Number(metadata.size) === upload.size, "Image must be 5 MB or smaller and match the declared size.");
  assert(metadata.contentType === upload.contentType, "Image format does not match its upload.");
  // Bind validation and download to one generation: a still-valid PUT URL must
  // not let a client replace a checked small image with different/oversized bytes.
  const checkedSource = source.bucket.file(source.name, { generation: metadata.generation });
  const [bytes] = await checkedSource.download();
  assert(bytes.length === Number(metadata.size) && bytes.length <= 5242880, "Uploaded image changed. Please upload it again.");
  let jpeg: Buffer;
  try {
    const image = sharp(bytes, { limitInputPixels: 40000000, animated: false });
    const info = await image.metadata();
    assert(["jpeg", "png", "webp"].includes(info.format ?? ""), "Use a JPEG, PNG or WebP photograph.");
    // Re-encoding validates bytes, limits dimensions, strips EXIF/private metadata,
    // and copies to a different key that the client cannot overwrite with its PUT URL.
    jpeg = await image.rotate().resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 84 }).toBuffer();
  } catch {
    assert(false, "This file could not be read as a supported photograph.");
  }
  const id = randomUUID(), path = `${process.env.PRIVATE_OBJECT_DIR}/lost-found/photos/${id}.jpg`;
  await fileFor(path).save(jpeg!, { resumable: false, metadata: { contentType: "image/jpeg", cacheControl: "private, no-store" } });
  await source.delete({ ignoreNotFound: true });
  const photo = {
    id, name: upload.name, size: jpeg!.length, contentType: "image/jpeg", url: `/api/lost-found/photos/${id}`,
    path, staffId: user.id, createdAt: new Date().toISOString(),
  };
  store.photos.push(photo); store.uploads = store.uploads.filter(u => u.id !== uploadId);
  return { id, name: photo.name, size: photo.size, contentType: photo.contentType, url: photo.url };
}
export function lostPhotoFile(ctx: Context, id: string) {
  readAccess(ctx);
  const photo = lostStore(ctx).photos.find(p => p.id === id);
  assert(photo, "Photo not found.", 404);
  if (ctx.session.kiosk) {
    const selected = ctx.state.staff.find(s => s.id === ctx.session.selectedStaffId && s.active && s.onShift);
    assert(selected && Date.now() - ctx.session.selectedAt < 60000 && !photo.itemId && photo.staffId === selected.id,
      "Inventory photos are unavailable in kiosk mode.", 403);
  }
  return fileFor(photo.path);
}
