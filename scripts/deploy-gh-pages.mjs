import fs from 'node:fs';
import path from 'node:path';

const SOURCE_DIR = path.resolve('dist', 'hybrid-athlete', 'browser');
const DEFAULT_TARGET_DIR = 'E:\\Users\\batz\\code\\web\\batz8191.github.io\\hybrid-atp';
const targetDir = path.resolve(process.argv[2] || DEFAULT_TARGET_DIR);

if (!fs.existsSync(SOURCE_DIR)) {
  console.error(`Build output not found at: ${SOURCE_DIR}`);
  console.error('Run "npm run build:gh-pages" first.');
  process.exit(1);
}

// Clear old hashed bundle files so stale chunks do not accumulate in the target folder
if (fs.existsSync(targetDir)) {
  for (const entry of fs.readdirSync(targetDir)) {
    fs.rmSync(path.join(targetDir, entry), { recursive: true, force: true });
  }
} else {
  fs.mkdirSync(targetDir, { recursive: true });
}

fs.cpSync(SOURCE_DIR, targetDir, { recursive: true });

const copiedCount = fs.readdirSync(targetDir).length;
console.log(`Deployed ${copiedCount} items from ${SOURCE_DIR} -> ${targetDir}`);
