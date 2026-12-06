// Azure Blob Storage, replacing @vercel/blob. Same blob paths: registrations/<id>.json and docs/<id>/<kind>.<ext>.
// Auth, in order of preference:
//   1. AZURE_STORAGE_CONNECTION_STRING
//   2. AzureWebJobsStorage when it holds a connection string
//   3. AZURE_STORAGE_ACCOUNT_NAME (or AzureWebJobsStorage__accountName) with DefaultAzureCredential (managed identity)
// Container: AZURE_STORAGE_CONTAINER (default "deltabridge-www"). Nothing is hard-coded.
const DEFAULT_CONTAINER = 'deltabridge-www';

function settings(env) {
  const isConn = (s) => /(^|;)\s*(DefaultEndpointsProtocol|AccountName|UseDevelopmentStorage)=/i.test(s || '');
  const conn = env.AZURE_STORAGE_CONNECTION_STRING || (isConn(env.AzureWebJobsStorage) ? env.AzureWebJobsStorage : '');
  const account = env.AZURE_STORAGE_ACCOUNT_NAME || env.AzureWebJobsStorage__accountName || '';
  return { conn, account, container: env.AZURE_STORAGE_CONTAINER || DEFAULT_CONTAINER };
}

const isConfigured = (env) => { const s = settings(env); return Boolean(s.conn || s.account); };

function createStorage(env = process.env) {
  const s = settings(env);
  let containerP;
  const container = () => {
    if (!containerP) {
      containerP = (async () => {
        const { BlobServiceClient } = require('@azure/storage-blob');
        let svc;
        if (s.conn) svc = BlobServiceClient.fromConnectionString(s.conn);
        else {
          const { DefaultAzureCredential } = require('@azure/identity');
          svc = new BlobServiceClient(`https://${s.account}.blob.core.windows.net`, new DefaultAzureCredential());
        }
        const c = svc.getContainerClient(s.container);
        await c.createIfNotExists().catch(() => {}); // fine if it exists or we lack permission to create
        return c;
      })();
      containerP.catch(() => { containerP = null; });
    }
    return containerP;
  };
  const notFound = (e) => e && (e.statusCode === 404 || e.code === 'BlobNotFound');

  return {
    async getBuffer(path) {
      try { return await (await container()).getBlockBlobClient(path).downloadToBuffer(); } catch (e) { if (notFound(e)) return null; throw e; }
    },
    async getBlob(path) {
      const b = (await container()).getBlockBlobClient(path);
      try {
        const props = await b.getProperties();
        return { buffer: await b.downloadToBuffer(), contentType: props.contentType };
      } catch (e) { if (notFound(e)) return null; throw e; }
    },
    async readJson(path) {
      const buf = await this.getBuffer(path);
      return buf ? JSON.parse(buf.toString('utf8')) : null;
    },
    async put(path, buf, contentType) {
      await (await container()).getBlockBlobClient(path).uploadData(buf, { blobHTTPHeaders: { blobContentType: contentType } });
    },
    async writeJson(path, obj) { await this.put(path, Buffer.from(JSON.stringify(obj)), 'application/json'); },
    async list(prefix) {
      const out = [];
      for await (const b of (await container()).listBlobsFlat({ prefix })) out.push(b.name);
      return out;
    },
  };
}

module.exports = { createStorage, isConfigured };
