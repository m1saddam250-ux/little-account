# المحاسب الصغير — مشروع EXE وAPK مع العمل دون إنترنت

هذا مشروع تحويل للملف HTML المرفق إلى تطبيق واحد بواجهة عربية RTL، مع الاحتفاظ بوظائف الحسابات والتصنيفات والعمليات وكشوف الحساب والتقارير والنسخ الاحتياطي.

## ما هو موجود في المشروع

- واجهة HTML الأصلية بعد إزالة تحميل Tailwind والخطوط والأيقونات من الإنترنت.
- بناء CSS محلي عبر Tailwind CLI حتى لا يحتاج التطبيق إلى CDN عند التشغيل.
- SQLite WASM محلي؛ ملف قاعدة البيانات الثنائية محفوظ في IndexedDB على الجهاز، ولا يحتاج الاتصال بالإنترنت لقراءة البيانات أو تعديلها.
- مزامنة سحابية قائمة على سجل أحداث append-only عبر Supabase، مع طابور محلي للأحداث التي تنتظر الاتصال، وسجل إصدار لكل سجل لتقليل الكتابة فوق التعديلات المتزامنة.
- هدف Windows EXE عبر Electron Builder.
- هدف Android APK عبر Capacitor وAndroid Studio.
- لا يتم إنشاء حسابات أو عمليات تجريبية تلقائياً في أول تشغيل.

> ملاحظة فنية: قاعدة SQLite في هذه النسخة تعمل عبر sql.js/WebAssembly وتُحفظ محلياً في IndexedDB. هي قاعدة SQLite حقيقية لكنها ليست ملف SQLite أصلياً مكشوفاً في مجلد المستخدم. يلزم اختبار أداء التخزين والنسخ الاحتياطي على أجهزة الاستخدام الفعلية قبل الاعتماد التجاري.

## إعداد المزامنة السحابية (مرة واحدة)

1. أنشئ مشروعاً في Supabase.
2. افتح SQL Editor وشغّل محتويات `backend/schema.sql`.
3. انسخ Project URL وanon/publishable key إلى `www/config.js`:

```js
window.APP_CONFIG = {
  SUPABASE_URL: 'https://YOUR-PROJECT.supabase.co',
  SUPABASE_ANON_KEY: 'YOUR-ANON-OR-PUBLISHABLE-KEY'
};
```

4. لا تضع `service_role` key داخل التطبيق مطلقاً.
5. شغّل التطبيق واضغط أيقونة السحابة، ثم سجّل الدخول بالبريد وكلمة المرور نفسيهما على الكمبيوتر والهاتف.
6. إذا كان تفعيل تأكيد البريد مطلوباً في إعدادات Supabase، أكّد البريد قبل تسجيل الدخول.

كل جهاز يحتفظ بنسخته المحلية. التعديلات تُسجل محلياً أولاً، ثم تُرفع عند توفر الإنترنت. المزامنة تُجلب أحداث الأجهزة الأخرى وتطبقها حسب وقت التعديل ومعرّف الجهاز. لا تحذف سجلات `sync_events` يدوياً؛ فهي سجل التغييرات الذي تعتمد عليه الأجهزة التي كانت غير متصلة.

## متطلبات البناء

- Node.js 20 أو أحدث وnpm.
- لبناء Windows: Windows 10/11.
- لبناء Android: Android Studio مع Android SDK وJDK متوافق مع إصدار Android Gradle Plugin الذي ينشئه Capacitor.
- بناء APK يتطلب Android SDK/Gradle؛ لا يكفي نسخ ملفات HTML إلى الهاتف.

## بناء نسخة Windows EXE

من مجلد المشروع:

```bash
npm install
npm run build:web
npm run desktop:build
```

الناتج المتوقع في `release/` باسم `Little-Accountant-Setup-1.0.0.exe`.

## بناء نسخة Android APK

```bash
npm install
npm run android:init
npm run android:sync
npm run android:open
```

من Android Studio اختر Build > Generate Signed Bundle / APK > APK لإنشاء APK موقّع. بعد إنشاء مجلد `android` لأول مرة يمكن استخدام:

```bash
npm run android:build
```

الناتج المعتاد: `android/app/build/outputs/apk/release/app-release.apk` بعد إعداد مفتاح التوقيع في Gradle/Android Studio.

## تشغيل نسخة الكمبيوتر للتطوير

```bash
npm install
npm run desktop:dev
```

## ملاحظات مهمة قبل الاستخدام الفعلي

- يجب وضع بيانات Supabase الحقيقية قبل اختبار المزامنة.
- النسخ الاحتياطي JSON الموجود في الواجهة ما زال متاحاً.
- مشاركة واتساب تحتاج إنترنت لأنها تفتح رابط wa.me.
- اختبر سيناريو جهازين يعدلان الحساب نفسه دون اتصال ثم يتصلان؛ آلية فض التعارض تعتمد أحدث `changed_at`، وعند التطابق تستخدم `device_id` لكسر التعادل.
- هذا المشروع هو مصدر البناء والإعداد، وليس ملفات EXE/APK موقعة جاهزة. إنشاء ملفات APK/EXE النهائية يحتاج بيئة Windows/Android SDK ومفاتيح توقيع وبيانات مشروع السحابة.
