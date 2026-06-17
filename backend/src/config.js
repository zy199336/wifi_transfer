import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const desktopTransferRoot = path.join(os.homedir(), 'Desktop', 'file');

const defaultConfig = {
  Server: {
    Port: 8080,
    Host: '0.0.0.0'
  },
  Storage: {
    ManagedRoot: desktopTransferRoot,
    TempRoot: path.join(desktopTransferRoot, '.temp'),
    LocalReferenceRoots: ['D:\\LanTransferShared', 'C:\\Users\\Public\\Documents'],
    AllowUncLocalReferences: false,
    MaxUploadSizeMb: 2048
  }
};

function mergeConfig(base, override) {
  return {
    ...base,
    ...override,
    Server: { ...base.Server, ...(override.Server ?? {}) },
    Storage: { ...base.Storage, ...(override.Storage ?? {}) },
    Auth: { ...(base.Auth ?? {}), ...(override.Auth ?? {}) }
  };
}

export function loadConfig(rootDir = process.cwd()) {
  const configPath = path.join(rootDir, 'backend', 'config.json');
  const localPath = path.join(rootDir, 'config.json');
  let loaded = {};

  for (const candidate of [configPath, localPath]) {
    if (fs.existsSync(candidate)) {
      loaded = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      break;
    }
  }

  const config = mergeConfig(defaultConfig, loaded);
  config.Storage.ManagedRoot = desktopTransferRoot;
  config.Storage.TempRoot = path.join(desktopTransferRoot, '.temp');
  config.DatabasePath = path.resolve(rootDir, 'data', 'lan-transfer.sqlite');
  return config;
}
