#!/usr/bin/env node
/**
 * 将前端 dist/ 目录打包为 src/frontend-assets.js（内联资源表）。
 *
 * 产物形如：
 *   export const frontendAssets = {
 *     "/index.html": { type: "text/html", content: "..." },
 *     "/assets/index-xxx.js": { type: "application/javascript", content: "...", encoding: "base64" },
 *     ...
 *   };
 *
 * 文本资源（html/css/js/svg/json/ico 等）以 UTF-8 字符串存储；二进制资源（图片/字体）
 * 以 base64 存储。这样 esbuild 打包进 Worker 后，运行时按需解码返回。
 */
import { readdirSync, statSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, extname, relative, sep } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIST = join(__dirname, '..', 'frontend-dist');
const OUT_FILE = join(__dirname, '..', 'src', 'frontend-assets.js');

// 文本 MIME 类型映射
const TEXT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

// 二进制 MIME 类型映射
const BIN_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject',
  '.otf': 'font/otf',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
};

function walk(dir, base = '') {
  const results = [];
  if (!existsSync(dir)) return results;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const rel = join(base, entry);
    if (statSync(full).isDirectory()) {
      results.push(...walk(full, rel));
    } else {
      results.push(rel.split(sep).join('/'));
    }
  }
  return results;
}

function main() {
  if (!existsSync(FRONTEND_DIST)) {
    console.error(`[build-frontend] 未找到 frontend-dist/ 目录，请先构建前端（scripts/prepare.sh 或 CI 流程会处理）。`);
    console.error(`[build-frontend] 生成空的 frontend-assets.js 占位文件。`);
    writeFileSync(OUT_FILE, `export const frontendAssets = {};\n`, 'utf8');
    return;
  }

  const files = walk(FRONTEND_DIST);
  const assets = {};

  for (const rel of files) {
    const full = join(FRONTEND_DIST, rel.split('/').join(sep));
    const ext = extname(rel).toLowerCase();
    const key = '/' + rel;
    const raw = readFileSync(full);

    if (TEXT_TYPES[ext]) {
      assets[key] = {
        type: TEXT_TYPES[ext],
        content: raw.toString('utf8'),
      };
    } else {
      const type = BIN_TYPES[ext] || 'application/octet-stream';
      assets[key] = {
        type,
        content: raw.toString('base64'),
        encoding: 'base64',
      };
    }
  }

  // 生成 JS 模块。文本内容用 JSON.stringify 转义，避免特殊字符破坏语法。
  const lines = ['export const frontendAssets = {'];
  for (const [key, v] of Object.entries(assets)) {
    const entry = v.encoding === 'base64'
      ? `{ type: ${JSON.stringify(v.type)}, content: ${JSON.stringify(v.content)}, encoding: "base64" }`
      : `{ type: ${JSON.stringify(v.type)}, content: ${JSON.stringify(v.content)} }`;
    lines.push(`  ${JSON.stringify(key)}: ${entry},`);
  }
  lines.push('};');
  lines.push('');

  writeFileSync(OUT_FILE, lines.join('\n'), 'utf8');
  console.log(`[build-frontend] 已生成 ${OUT_FILE}（${files.length} 个资源）`);
}

main();
