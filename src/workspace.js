import fs from 'fs';
import path from 'path';

// Standard directories to ignore
const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.github',
  '.vscode',
  '.venv',
  'venv',
  'env',
  'dist',
  'build',
  'out',
  'target',
  'bin',
  'obj',
  'temp',
  'tmp',
  'coverage',
  '.next',
  '.nuxt',
  '.cache'
]);

// Ignored exact file names
const IGNORED_FILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'Cargo.lock',
  'poetry.lock',
  'mix.lock',
  '.DS_Store'
]);

// Common text file extensions
const TEXT_EXTENSIONS = new Set([
  '.js', '.jsx', '.ts', '.tsx', '.json', '.md', '.py', '.rs', '.go', 
  '.html', '.css', '.scss', '.yaml', '.yml', '.ini', '.cfg', '.toml', 
  '.sh', '.bat', '.ps1', '.txt', '.c', '.cpp', '.h', '.java', '.xml', 
  '.gradle', '.properties', '.sql', '.sol', '.config', '.setup', '.env'
]);

/**
 * Recursively scans a directory and returns a list of file paths.
 * @param {string} dir Directory path to scan.
 * @param {string} baseDir Base directory for relative paths.
 * @returns {Array<{path: string, relativePath: string, size: number}>}
 */
export function scanDirectory(dir, baseDir = dir) {
  let results = [];
  
  if (!fs.existsSync(dir)) {
    return results;
  }

  const list = fs.readdirSync(dir);

  for (const file of list) {
    const fullPath = path.join(dir, file);
    const relativePath = path.relative(baseDir, fullPath);
    const stat = fs.statSync(fullPath);

    if (stat.isDirectory()) {
      if (IGNORED_DIRS.has(file)) continue;
      results = results.concat(scanDirectory(fullPath, baseDir));
    } else {
      if (IGNORED_FILES.has(file)) continue;
      
      // Filter by text file extensions to avoid reading binary data
      const ext = path.extname(file).toLowerCase();
      // Keep files without extensions if they are small (often scripts/configs) or if they are text
      const isText = TEXT_EXTENSIONS.has(ext) || (!ext && stat.size < 50000);
      
      if (isText) {
        results.push({
          path: fullPath,
          relativePath: relativePath.replace(/\\/g, '/'), // normalize to forward slashes
          size: stat.size
        });
      }
    }
  }

  return results;
}

/**
 * Returns a formatted text summary of the workspace files.
 * @param {string} dir Directory path.
 * @returns {string}
 */
export function getWorkspaceSummary(dir = process.cwd()) {
  const files = scanDirectory(dir);
  if (files.length === 0) {
    return 'The directory is currently empty or contains no readable text files.';
  }

  let summary = 'Current workspace files:\n';
  files.forEach(file => {
    summary += `- ${file.relativePath} (${(file.size / 1024).toFixed(2)} KB)\n`;
  });
  return summary;
}

/**
 * Reads the content of a file.
 * @param {string} relativePath Relative path to the file.
 * @param {string} baseDir Base directory.
 * @returns {string}
 */
export function readFileContent(relativePath, baseDir = process.cwd()) {
  const fullPath = path.resolve(baseDir, relativePath);
  if (!fullPath.startsWith(baseDir)) {
    throw new Error('Access denied: path is outside workspace.');
  }
  if (!fs.existsSync(fullPath)) {
    throw new Error(`File not found: ${relativePath}`);
  }
  return fs.readFileSync(fullPath, 'utf8');
}

/**
 * Writes or updates file content.
 * @param {string} relativePath Relative path.
 * @param {string} content Content to write.
 * @param {string} baseDir Base directory.
 */
export function writeFileContent(relativePath, content, baseDir = process.cwd()) {
  const fullPath = path.resolve(baseDir, relativePath);
  if (!fullPath.startsWith(baseDir)) {
    throw new Error('Access denied: path is outside workspace.');
  }
  
  // Ensure directories exist
  const dir = path.dirname(fullPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  fs.writeFileSync(fullPath, content, 'utf8');
}
