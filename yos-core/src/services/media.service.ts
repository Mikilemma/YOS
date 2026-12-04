import { randomUUID } from 'crypto';
import { createWriteStream } from 'fs';
import { mkdir, unlink } from 'fs/promises';
import path from 'path';
import { Request } from 'express';
import { Transform } from 'stream';
import { pipeline } from 'stream/promises';

const MIME_BY_EXTENSION: Record<string, string[]> = {
  jpg: ['image/jpeg'], jpeg: ['image/jpeg'], png: ['image/png'], webp: ['image/webp'],
  gif: ['image/gif'], bmp: ['image/bmp'], tif: ['image/tiff'], tiff: ['image/tiff'],
  avif: ['image/avif'], heic: ['image/heic', 'image/heif'], heif: ['image/heif', 'image/heic'],
  mp4: ['video/mp4', 'application/mp4'], m4v: ['video/x-m4v', 'video/mp4'],
  mov: ['video/quicktime'], webm: ['video/webm'], avi: ['video/x-msvideo', 'video/avi'],
  mkv: ['video/x-matroska'], wmv: ['video/x-ms-wmv'],
};

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'tif', 'tiff', 'avif', 'heic', 'heif']);
const VIDEO_EXTENSIONS = new Set(['mp4', 'm4v', 'mov', 'webm', 'avi', 'mkv', 'wmv']);
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_BYTES = 150 * 1024 * 1024;

export type StoredMedia = {
  fileName: string;
  mimeType: string;
  storagePath: string;
  url: string;
  byteSize: number;
};

const uploadRoot = () => path.resolve(process.cwd(), 'uploads');

function safeDisplayName(value: string) {
  return path.basename(value).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 180) || 'upload';
}

export async function storeIncomingMedia(
  req: Request,
  originalName: string,
  area: 'reports' | 'profiles' | 'requests',
  imageOnly = false
): Promise<StoredMedia> {
  const fileName = safeDisplayName(originalName);
  const extension = path.extname(fileName).slice(1).toLowerCase();
  const supportedTypes = area === 'requests' && extension === 'pdf' ? ['application/pdf'] : MIME_BY_EXTENSION[extension];
  if (!supportedTypes || (imageOnly && !IMAGE_EXTENSIONS.has(extension))) {
    throw new Error(imageOnly ? 'Choose a supported image file.' : 'Choose a supported image or video file.');
  }

  const headerType = String(req.headers['content-type'] || '').split(';')[0].toLowerCase();
  const mimeType = headerType && headerType !== 'application/octet-stream' ? headerType : supportedTypes[0];
  if (!supportedTypes.includes(mimeType)) throw new Error('The file type does not match its extension.');

  const isVideo = VIDEO_EXTENSIONS.has(extension);
  const byteLimit = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
  const storageName = `${randomUUID()}.${extension}`;
  const storagePath = `${area}/${storageName}`;
  const absolutePath = path.join(uploadRoot(), storagePath);
  await mkdir(path.dirname(absolutePath), { recursive: true });

  let byteSize = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      byteSize += chunk.length;
      if (byteSize > byteLimit) {
        callback(new Error(`File is too large. Maximum ${isVideo ? 'video' : 'image'} size is ${isVideo ? '150 MB' : '20 MB'}.`));
        return;
      }
      callback(null, chunk);
    },
  });

  try {
    await pipeline(req, limiter, createWriteStream(absolutePath, { flags: 'wx' }));
    if (!byteSize) throw new Error('The uploaded file is empty.');
  } catch (error) {
    await unlink(absolutePath).catch(() => undefined);
    throw error;
  }

  return { fileName, mimeType, storagePath, url: `/media/${storagePath}`, byteSize };
}

export async function removeStoredMedia(storagePath: string) {
  const root = uploadRoot();
  const filePath = path.resolve(root, storagePath);
  if (!filePath.startsWith(`${root}${path.sep}`)) return;
  await unlink(filePath).catch(() => undefined);
}
