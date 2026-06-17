import fs from 'node:fs';
import path from 'node:path';

function ensureTrailingSeparator(input) {
  return input.endsWith(path.sep) ? input : `${input}${path.sep}`;
}

export function normalizeLocalReferencePath(sourcePath, storageConfig) {
  if (!sourcePath || typeof sourcePath !== 'string') {
    throw Object.assign(new Error('sourcePath is required'), { status: 400 });
  }

  const trimmed = sourcePath.trim();
  if (!path.isAbsolute(trimmed)) {
    throw Object.assign(new Error('local_ref requires an absolute Windows path'), { status: 400 });
  }

  if (!storageConfig.AllowUncLocalReferences && trimmed.startsWith('\\\\')) {
    throw Object.assign(new Error('UNC paths are not allowed by configuration'), { status: 400 });
  }

  const fullPath = path.resolve(trimmed);
  if (!isPathUnderAllowedRoots(fullPath, storageConfig.LocalReferenceRoots ?? [])) {
    throw Object.assign(new Error('sourcePath is outside LocalReferenceRoots'), { status: 403 });
  }

  let stat;
  try {
    stat = fs.statSync(fullPath);
  } catch {
    throw Object.assign(new Error('Source file does not exist or is not accessible'), { status: 404 });
  }

  if (!stat.isFile()) {
    throw Object.assign(new Error('sourcePath must point to a file'), { status: 400 });
  }

  return { fullPath, stat };
}

export function isPathUnderAllowedRoots(fullPath, allowedRoots) {
  const normalizedFile = path.resolve(fullPath);
  const fileForCompare = process.platform === 'win32'
    ? normalizedFile.toLowerCase()
    : normalizedFile;

  return allowedRoots.some((root) => {
    if (!root || typeof root !== 'string') return false;
    const normalizedRoot = path.resolve(root);
    const rootForCompare = process.platform === 'win32'
      ? normalizedRoot.toLowerCase()
      : normalizedRoot;
    const rootWithSep = ensureTrailingSeparator(rootForCompare);
    return fileForCompare === rootForCompare || fileForCompare.startsWith(rootWithSep);
  });
}

export function assertManagedPathSafe(managedRoot, relativePath) {
  const fullPath = path.resolve(managedRoot, relativePath);
  if (!isPathUnderAllowedRoots(fullPath, [managedRoot])) {
    throw Object.assign(new Error('Managed file path is invalid'), { status: 500 });
  }
  return fullPath;
}
