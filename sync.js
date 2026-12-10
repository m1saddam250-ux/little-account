/* Append-only cloud event sync. Local SQLite remains the source of truth while offline. */
(function () {
  let client = null, busy = false, timer = null;

  function configured() {
    const c = window.APP_CONFIG || {};
    return !!(c.SUPABASE_URL && c.SUPABASE_ANON_KEY);
  }
  function getClient() {
    if (!configured()) throw new Error('أضف إعدادات Supabase في ملف config.js أولاً.');
    if (!client) client = window.supabase.createClient(window.APP_CONFIG.SUPABASE_URL, window.APP_CONFIG.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'pkce' }
    });
    return client;
  }

  // HTML dialog is used instead of window.prompt/confirm, which Electron does not support reliably.
  function askUser(title, label, type, initialValue) {
    return new Promise(resolve => {
      const old = document.getElementById('cloud-auth-dialog');
      if (old) old.remove();
      const wrap = document.createElement('div');
      wrap.id = 'cloud-auth-dialog';
      wrap.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,.72);display:flex;align-items:center;justify-content:center;padding:18px;direction:rtl;font-family:inherit';
      const box = document.createElement('form');
      box.style.cssText = 'width:min(100%,420px);background:white;color:#0f172a;border-radius:18px;padding:22px;box-shadow:0 20px 60px rgba(0,0,0,.3)';
      const heading = document.createElement('h2');
      heading.textContent = title;
      heading.style.cssText = 'font-size:19px;font-weight:700;margin:0 0 14px';
      const caption = document.createElement('label');
      caption.textContent = label;
      caption.style.cssText = 'display:block;font-size:14px;margin-bottom:8px';
      const input = document.createElement('input');
      input.type = type || 'text';
      input.value = initialValue || '';
      input.autocomplete = type === 'password' ? 'current-password' : 'username';
      input.required = true;
      input.style.cssText = 'box-sizing:border-box;width:100%;padding:12px;border:1px solid #cbd5e1;border-radius:10px;font-size:16px;outline-color:#059669;direction:ltr;text-align:left';
      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex;gap:10px;margin-top:18px';
      const cancel = document.createElement('button');
      cancel.type = 'button'; cancel.textContent = 'إلغاء';
      cancel.style.cssText = 'flex:1;padding:11px;border-radius:10px;background:#e2e8f0;color:#334155;font-weight:600';
      const submit = document.createElement('button');
      submit.type = 'submit'; submit.textContent = 'متابعة';
      submit.style.cssText = 'flex:1;padding:11px;border-radius:10px;background:#059669;color:white;font-weight:700';
      actions.append(cancel, submit); box.append(heading, caption, input, actions); wrap.append(box); document.body.append(wrap);
      const finish = value => { wrap.remove(); resolve(value); };
      cancel.addEventListener('click', () => finish(null));
      wrap.addEventListener('click', e => { if (e.target === wrap) finish(null); });
      box.addEventListener('submit', e => { e.preventDefault(); finish(input.value.trim()); });
      input.focus();
    });
  }
  function askChoice(message) {
    return new Promise(resolve => {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,.72);display:flex;align-items:center;justify-content:center;padding:18px;direction:rtl';
      const box = document.createElement('div');
      box.style.cssText = 'width:min(100%,420px);background:white;color:#0f172a;border-radius:18px;padding:22px;box-shadow:0 20px 60px rgba(0,0,0,.3)';
      const p = document.createElement('p'); p.textContent = message; p.style.cssText = 'font-size:15px;line-height:1.7;margin:0 0 18px';
      const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:10px';
      const no = document.createElement('button'); no.textContent = 'ليس الآن'; no.style.cssText = 'flex:1;padding:11px;border-radius:10px;background:#e2e8f0';
      const yes = document.createElement('button'); yes.textContent = 'إنشاء حساب'; yes.style.cssText = 'flex:1;padding:11px;border-radius:10px;background:#059669;color:white;font-weight:700';
      row.append(no, yes); box.append(p, row); wrap.append(box); document.body.append(wrap);
      no.onclick = () => { wrap.remove(); resolve(false); };
      yes.onclick = () => { wrap.remove(); resolve(true); };
    });
  }

  async function authenticate() {
    const sb = getClient();
    const { data: { session }, error: sessionError } = await sb.auth.getSession();
    if (sessionError) throw sessionError;
    if (session) return session;
    const email = await askUser('تسجيل الدخول للمزامنة', 'البريد الإلكتروني', 'email');
    if (!email) return null;
    const password = await askUser('كلمة مرور الحساب', 'كلمة المرور', 'password');
    if (!password) return null;
    let result = await sb.auth.signInWithPassword({ email, password });
    if (result.error && /invalid login credentials/i.test(result.error.message)) {
      if (await askChoice('بيانات الدخول غير صحيحة أو الحساب غير موجود. هل تريد إنشاء حساب جديد بهذا البريد؟')) {
        result = await sb.auth.signUp({ email, password });
      }
    }
    if (result.error) throw result.error;
    if (!result.data.session) throw new Error('تم إرسال رسالة تحقق إلى بريدك الإلكتروني. أكّد الحساب ثم سجّل الدخول.');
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
      if (!session) { if (showMessage) showToast('سجّل الدخول أولاً لبدء المزامنة.'); return; }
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
      while (true) {
        const { data, error } = await sb.from('sync_events').select('id,device_id,seq,entity_type,entity_id,operation,payload,changed_at')
          .eq('user_id', session.user.id).gt('id', cursor).order('id', { ascending: true }).limit(500);
        if (error) throw error;
        if (!data || !data.length) break;
        const state = await LocalDB.applyRemoteEvents(data, data[data.length - 1].id);
        cursor = Number(data[data.length - 1].id);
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
    try {
      const session = await authenticate();
      if (session) await sync(true);
    } catch (e) {
      console.error('Cloud sign-in:', e);
      showToast('تعذر تسجيل الدخول: ' + (e.message || e));
    }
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