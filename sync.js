/* Append-only cloud event sync. Local SQLite remains the source of truth while offline. */
(function () {
  let client = null, busy = false, timer = null;
  function configured() {
    const c = window.APP_CONFIG || {};
    return !!(c.SUPABASE_URL && c.SUPABASE_ANON_KEY);
  }
  function getClient() {
    if (!configured()) throw new Error('أضف رابط Supabase ومفتاح anon في ملف www/config.js أولاً.');
    if (!client) client = window.supabase.createClient(window.APP_CONFIG.SUPABASE_URL, window.APP_CONFIG.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
    });
    return client;
  }
  async function authenticate() {
    const sb = getClient();
    const { data: { session } } = await sb.auth.getSession();
    if (session) return session;
    const email = prompt('أدخل البريد الإلكتروني لحساب المزامنة:');
    if (!email) return null;
    const password = prompt('أدخل كلمة المرور (8 أحرف على الأقل):');
    if (!password) return null;
    let result = await sb.auth.signInWithPassword({ email, password });
    if (result.error && /invalid login credentials/i.test(result.error.message)) {
      const create = confirm('لا يوجد حساب بهذه البيانات. هل تريد إنشاء حساب سحابي جديد؟');
      if (create) result = await sb.auth.signUp({ email, password });
    }
    if (result.error) throw result.error;
    if (!result.data.session) throw new Error('تم إنشاء الحساب. تحقق من بريدك الإلكتروني ثم سجّل الدخول للمزامنة.');
    return result.data.session;
  }
  async function sync(showMessage = true) {
    if (busy || !navigator.onLine) {
      if (showMessage && !navigator.onLine) showToast('لا يوجد اتصال بالإنترنت؛ بياناتك محفوظة محلياً.');
      return;
    }
    busy = true;
    try {
      const sb = getClient();
      const { data: { session } } = await sb.auth.getSession();
      if (!session) { if (showMessage) showToast('اضغط مزامنة وسجّل الدخول أولاً.'); return; }
      const pending = await LocalDB.getOutbox();
      if (pending.length) {
        const rows = pending.map(e => ({
          user_id: session.user.id, device_id: e.device_id, seq: e.seq,
          entity_type: e.entity_type, entity_id: e.entity_id,
          operation: e.operation, payload: e.payload, changed_at: e.changed_at
        }));
        const { error } = await sb.from('sync_events').upsert(rows, { onConflict: 'user_id,device_id,seq', ignoreDuplicates: true });
        if (error) throw error;
        await LocalDB.acknowledgeOutbox(pending.map(e => e.seq));
      }
      let cursor = await LocalDB.getRemoteCursor();
      let latest = cursor;
      while (true) {
        const { data, error } = await sb.from('sync_events').select('id,device_id,seq,entity_type,entity_id,operation,payload,changed_at')
          .eq('user_id', session.user.id).gt('id', cursor).order('id', { ascending: true }).limit(500);
        if (error) throw error;
        if (!data || !data.length) break;
        const state = await LocalDB.applyRemoteEvents(data, data[data.length - 1].id);
        latest = Number(data[data.length - 1].id);
        cursor = latest;
        if (window.appState && state) {
          window.appState.categories = state.categories || [];
          window.appState.accounts = state.accounts || [];
          window.appState.transactions = state.transactions || [];
          if (typeof window.updateUI === 'function') window.updateUI();
        }
        if (data.length < 500) break;
      }
      if (showMessage) showToast('اكتملت المزامنة السحابية بنجاح.');
      setStatus('متصل - تمت المزامنة');
    } catch (err) {
      console.error('Cloud sync:', err);
      setStatus('بانتظار المزامنة');
      if (showMessage) showToast('تعذرت المزامنة: ' + (err.message || 'خطأ غير معروف'));
    } finally { busy = false; }
  }
  async function connectAndSync() {
    try { await authenticate(); await sync(true); }
    catch (e) { showToast('تعذر تسجيل الدخول: ' + (e.message || e)); }
  }
  function setStatus(message) {
    const el = document.getElementById('sync-status');
    if (el) el.textContent = message;
  }
  function startAutoSync() {
    if (timer) clearInterval(timer);
    timer = setInterval(() => sync(false), 60000);
    window.addEventListener('online', () => sync(false));
    window.addEventListener('offline', () => setStatus('دون اتصال - حفظ محلي'));
    if (navigator.onLine) sync(false);
  }
  window.SyncEngine = { connectAndSync, sync, startAutoSync };
  window.startCloudSync = connectAndSync;
})();
