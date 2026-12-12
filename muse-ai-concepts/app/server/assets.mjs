import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { authenticate } from './auth.mjs';
import { HttpError } from './http.mjs';

const MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const notFound = () => new HttpError(404, 'ASSET_NOT_FOUND', 'Asset not found.');
const within = (root, candidate) => candidate.startsWith(`${root}${sep}`);

export async function assetContent(req, res, ctx, params) {
  const auth = authenticate(req, ctx.db);
  const asset = ctx.db.prepare('SELECT * FROM assets WHERE id = ? AND user_id = ?').get(params.id, auth.user.id);
  if (!asset || !asset.storage_path || !MIME_TYPES.has(asset.mime_type)) throw notFound();
  const match = /^assets[\\/](.+)$/.exec(asset.storage_path);
  if (!match) throw notFound();
  const root = resolve(ctx.dataDir, 'assets');
  const candidate = resolve(root, match[1]);
  if (!within(root, candidate)) throw notFound();

  let realRoot;
  let file;
  let info;
  try {
    [realRoot, file] = await Promise.all([realpath(root), realpath(candidate)]);
    if (!within(realRoot, file)) throw notFound();
    info = await stat(file);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw notFound();
  }
  if (!info.isFile()) throw notFound();
  res.writeHead(200, {
    'Content-Type': asset.mime_type,
    'Content-Length': info.size,
    'Cache-Control': 'private, max-age=31536000, immutable',
    'Content-Disposition': `inline; filename="${asset.id}.${asset.mime_type === 'image/png' ? 'png' : asset.mime_type === 'image/jpeg' ? 'jpg' : 'webp'}"`,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(file);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}
