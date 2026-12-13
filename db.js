/* SQLite WASM local store. The database file is persisted in IndexedDB, so no network is needed. */
(function () {
  const DB_NAME = 'little-accountant-sqlite-v1';
  const STORE = 'files';
  let db;
  let sqlReady = false;
  let queue = Promise.resolve();
  const deviceId = localStorage.getItem('la_device_id') || (() => {
    const id = (crypto.randomUUID ? crypto.randomUUID() : 'dev-' + Date.now() + '-' + Math.random().toString(16).slice(2));
    localStorage.setItem('la_device_id', id); return id;
  })();

  function idb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function idbGet(key) {
    const d = await idb();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, 'readonly'); const req = tx.objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result || null); req.onerror = () => reject(req.error);
    });
  }
  async function idbSet(key, value) {
    const d = await idb();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    });
  }
  function sql(sql, params = []) { return db.run(sql, params); }
  function one(sqlText, params = []) {
    const stmt = db.prepare(sqlText, params);
    try { return stmt.step() ? stmt.getAsObject() : null; } finally { stmt.free(); }
  }
  function all(sqlText, params = []) {
    const stmt = db.prepare(sqlText, params); const rows = [];
    try { while (stmt.step()) rows.push(stmt.getAsObject()); } finally { stmt.free(); }
    return rows;
  }
  async function persist() { await idbSet('database', db.export()); }
  function safeJson(value) { return JSON.stringify(value); }
  function entityMap(state, type) { return new Map((state[type] || []).map(item => [String(item.id), item])); }

  async function init() {
    if (sqlReady) return;
    const SQL = await initSqlJs({ locateFile: file => './vendor/' + file });
    const bytes = await idbGet('database');
    db = bytes ? new SQL.Database(new Uint8Array(bytes)) : new SQL.Database();
    sql(`CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL)`);
    sql(`CREATE TABLE IF NOT EXISTS entity_clock (entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, changed_at TEXT NOT NULL, device_id TEXT NOT NULL, seq INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(entity_type, entity_id))`);
    sql(`CREATE TABLE IF NOT EXISTS outbox (seq INTEGER PRIMARY KEY, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, operation TEXT NOT NULL, payload TEXT, changed_at TEXT NOT NULL, device_id TEXT NOT NULL)`);
    sql(`CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    if (!one('SELECT value FROM metadata WHERE key=?', ['device_seq'])) sql('INSERT INTO metadata(key,value) VALUES(?,?)', ['device_seq','0']);
    if (!one('SELECT value FROM metadata WHERE key=?', ['remote_cursor'])) sql('INSERT INTO metadata(key,value) VALUES(?,?)', ['remote_cursor','0']);
    await persist(); sqlReady = true;
  }

  function getState() {
    const row = one('SELECT payload FROM app_state WHERE id=1');
    return row ? JSON.parse(row.payload) : null;
  }
  function getMeta(key) { const r = one('SELECT value FROM metadata WHERE key=?', [key]); return r ? r.value : '0'; }
  function setMeta(key, value) {
    sql('INSERT INTO metadata(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [key, String(value)]);
  }
  function nextSeq() { const n = Number(getMeta('device_seq')) + 1; setMeta('device_seq', n); return n; }

  async function saveState(nextState) {
    queue = queue.then(async () => {
      const previous = getState() || { categories: [], accounts: [], transactions: [] };
      const changedAt = new Date().toISOString();
      for (const type of ['categories', 'accounts', 'transactions']) {
        const before = entityMap(previous, type), after = entityMap(nextState, type);
        const ids = new Set([...before.keys(), ...after.keys()]);
        for (const id of ids) {
          const oldItem = before.get(id), newItem = after.get(id);
          const operation = !newItem ? 'delete' : (!oldItem || safeJson(oldItem) !== safeJson(newItem) ? 'upsert' : null);
          if (!operation) continue;
          const seq = nextSeq();
          sql('INSERT INTO outbox(seq,entity_type,entity_id,operation,payload,changed_at,device_id) VALUES(?,?,?,?,?,?,?)',
            [seq, type, id, operation, newItem ? safeJson(newItem) : null, changedAt, deviceId]);
          sql('INSERT INTO entity_clock(entity_type,entity_id,changed_at,device_id,seq) VALUES(?,?,?,?,?) ON CONFLICT(entity_type,entity_id) DO UPDATE SET changed_at=excluded.changed_at,device_id=excluded.device_id,seq=excluded.seq', [type,id,changedAt,deviceId,seq]);
        }
      }
      sql('INSERT INTO app_state(id,payload) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload', [safeJson(nextState)]);
      await persist();
    });
    return queue;
  }

  async function seedOutbox() {
    queue = queue.then(async () => {
      const state = getState() || { categories: [], accounts: [], transactions: [] };
      const changedAt = new Date().toISOString();
      for (const type of ['categories', 'accounts', 'transactions']) {
        for (const item of (state[type] || [])) {
          const seq = nextSeq();
          sql('INSERT INTO outbox(seq,entity_type,entity_id,operation,payload,changed_at,device_id) VALUES(?,?,?,?,?,?,?)',
            [seq, type, String(item.id), 'upsert', safeJson(item), changedAt, deviceId]);
        }
      }
      await persist();
    });
    return queue;
  }

  async function getOutbox() {
    await queue;
    return all('SELECT seq,entity_type,entity_id,operation,payload,changed_at,device_id FROM outbox ORDER BY seq').map(r => ({
      seq: Number(r.seq), entity_type: r.entity_type, entity_id: r.entity_id,
      operation: r.operation, payload: r.payload ? JSON.parse(r.payload) : null,
      changed_at: r.changed_at, device_id: r.device_id
    }));
  }
  async function acknowledgeOutbox(seqs) {
    if (!seqs.length) return;
    queue = queue.then(async () => {
      const stmt = db.prepare('DELETE FROM outbox WHERE seq=?');
      try { for (const seq of seqs) stmt.run([seq]); } finally { stmt.free(); }
      await persist();
    }); return queue;
  }
  async function applyRemoteEvents(events, cursor) {
    queue = queue.then(async () => {
      let state = getState() || { categories: [], accounts: [], transactions: [] };
      for (const event of events) {
        const type = event.entity_type;
        if (!['categories','accounts','transactions'].includes(type)) continue;
        const current = one('SELECT changed_at,device_id,seq FROM entity_clock WHERE entity_type=? AND entity_id=?', [type, event.entity_id]);
        const incoming = [String(event.changed_at), String(event.device_id), Number(event.seq || 0)];
        const existing = current ? [String(current.changed_at), String(current.device_id), Number(current.seq || 0)] : ['', '', 0];
        const newer = incoming[0] > existing[0] || (incoming[0] === existing[0] && (incoming[1] > existing[1] || (incoming[1] === existing[1] && incoming[2] > existing[2])));
        if (current && !newer) continue;
        const rows = new Map((state[type] || []).map(item => [String(item.id), item]));
        if (event.operation === 'delete') rows.delete(String(event.entity_id));
        else if (event.operation === 'upsert' && event.payload) rows.set(String(event.entity_id), event.payload);
        state[type] = Array.from(rows.values());
        sql('INSERT INTO entity_clock(entity_type,entity_id,changed_at,device_id,seq) VALUES(?,?,?,?,?) ON CONFLICT(entity_type,entity_id) DO UPDATE SET changed_at=excluded.changed_at,device_id=excluded.device_id,seq=excluded.seq', [type,event.entity_id,event.changed_at,event.device_id,Number(event.seq || 0)]);
      }
      sql('INSERT INTO app_state(id,payload) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload', [safeJson(state)]);
      if (cursor !== undefined && cursor !== null) setMeta('remote_cursor', cursor);
      await persist();
      return state;
    });
    await queue;
    return getState();
  }
  async function getRemoteCursor() { await queue; return Number(getMeta('remote_cursor')); }

  window.LocalDB = { init, seedOutbox, loadState: async () => { await queue; return getState(); }, saveState, getOutbox, acknowledgeOutbox, applyRemoteEvents, getRemoteCursor, deviceId };
})();
