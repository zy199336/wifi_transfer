import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLanTransferServer } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..', '..');
const config = loadConfig(rootDir);
const db = openDatabase(config);
const staticRoot = path.resolve(rootDir, 'frontend', 'dist');
const { server } = createLanTransferServer({ db, config, staticRoot });

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error('');
    console.error(`Port ${config.Server.Port} is already in use.`);
    console.error(`The LAN File Transfer server may already be running: http://127.0.0.1:${config.Server.Port}/app`);
    console.error('Close the existing server window, or use the already running page.');
    process.exit(0);
  }

  console.error(error);
  process.exit(1);
});

server.listen(config.Server.Port, config.Server.Host, () => {
  console.log(`LAN File Transfer server listening on http://${config.Server.Host}:${config.Server.Port}`);
  console.log(`Managed storage: ${config.Storage.ManagedRoot}`);
  console.log(`Local reference roots: ${(config.Storage.LocalReferenceRoots ?? []).join(', ')}`);
});
