<p align="center">
  <img src="docs/logo.png" alt="شارك — GT-SHARIK" width="220">
</p>

<h1 align="center">شارك — GT-SHARIK</h1>

<p align="center">
  <a href="https://salehgnutux.github.io/GT-SHARIK/">صفحة المشروع</a> ·
  <a href="https://github.com/SalehGNUTUX/GT-SHARIK/releases/latest">التنزيل</a> ·
  <a href="https://codeberg.org/gnutux/GT-SHARIK">Codeberg</a> (<a href="https://gnutux.codeberg.page/GT-SHARIK/">الصفحة</a> · <a href="https://codeberg.org/gnutux/GT-SHARIK/releases">الإصدارات</a>) ·
  <a href="SECURITY.md">الأمان</a> ·
  <a href="LICENSE">AGPL-3.0</a>
</p>

**شارك** (تقريب لكلمتَي *share* و *shark*) تطبيق **مراسلة عائلي يعمل على شبكة البيت فقط**: رسائل، مكالمات صوت وفيديو، رسائل صوتية، صور وملفات، ومجموعة للعائلة — **مشفّرة من طرف إلى طرف، بلا إنترنت، بلا حسابات، بلا خوادم.**

**Sharik** is a **family messenger for your home network only**: messages, voice and video calls, voice messages, photos and files, and a family group — **end-to-end encrypted, with no internet, no accounts and no servers.**

<p align="center"><img src="site/shots/chat-dark.jpg" alt="" width="760"></p>

## الميزات / Features

- **جهات اتصال بصور وأسماء**: كل جهاز يُضاف مرة واحدة؛ صورة من مجموعة جاهزة (12) أو من جهازك؛ اسم خاص لكل جهة عندك.
- **إضافة آمنة برمز**: يظهر الرمز نفسه (6 أرقام) على الجهازين ويؤكد الطرفان أنه مطابق. بعدها يتصل الجهازان وحدهما كلما كانا على الشبكة.
- **محادثات**: علامات أُرسلت ✓ ووصلت ✓✓ وقُرئت (ذهبية)، مؤشّر «يكتب…»، رسائل تنتظر الجهاز الغائب وتصل عند عودته، نسخ وحذف عندي، سحب وإفلات ولصق الصور.
- **مكالمات صوتية ومرئية** مباشرة على الشبكة، مع كتم الميكروفون وإيقاف الكاميرا وتبديل الكاميرا الأمامية والخلفية، وسجل المكالمات (فائتة، مرفوضة، المدة) داخل المحادثة. المكالمة المرئية تتم ولو لم يكن بأحد الجهازين كاميرا، ويمكن الرد بالصوت فقط أو بالكاميرا.
- **رنات حقيقية**: ست رنات وثلاث نغمات رسائل حرة صنعها المشروع (`tools/make_sounds.py`)، أو رنة من رنات الهاتف أو ملف صوتي من جهازك.
- **يعمل في الخلفية**: على أندرويد تنبيه مكالمة بأزرار رد واضحة فوق التطبيقات وعلى الشاشة المقفلة؛ على الحاسوب أيقونة في شريط المهام والظهور فوق النوافذ عند الرنين.
- **مشاركة التطبيق**: إرسال ملف التثبيت، أو رابط الموقع مع نص تعريفي بالعربية أو الإنجليزية.
- **رسائل صوتية** وصور تظهر في المحادثة، وملفات بلا حدّ للحجم تُحفظ في `التنزيلات/GT-SHARIK`.
- **مجموعة العائلة**: محادثة واحدة للجميع، حتى بين أجهزة لم تُضف بعضها مباشرة.
- **العربية والإنجليزية، داكن وفاتح**: أزرار ظاهرة دائماً في الأعلى. إشعارات النظام عند وصول رسالة أو مكالمة.

## المنصات / Platforms

| المنصة | الحالة |
|---|---|
| لينكس (deb / rpm / AppImage) | **1.1.2 مستقر** — [التنزيل](https://github.com/SalehGNUTUX/GT-SHARIK/releases/latest) |
| أندرويد 10+ | **1.1.2 مستقر** — ملف APK من [صفحة الإصدار](https://github.com/SalehGNUTUX/GT-SHARIK/releases/latest) |
| أداة المتصفح [web/](https://salehgnutux.github.io/GT-SHARIK/web/) | متاحة — **لمشاركة الملفات فقط** بين شبكتين عبر الإنترنت، منفصلة عن التطبيق |

## البنية / Layout

```
app/       الواجهة المشتركة: البروتوكول والتشفير (WebCrypto) والتخزين والمكالمات والشاشات — بلا أدوات بناء
desktop/   غلاف Electron: الاكتشاف على الشبكة، الاتصالات، حفظ الملفات، الحزم
android/   غلاف أندرويد (Kotlin + WebView): الدور نفسه، مع العمل في الخلفية والإشعارات
web/       أداة المتصفح لمشاركة الملفات (PeerJS)
index.html + site/   صفحة المشروع
```

## البناء والتجربة / Build & test

```bash
cd desktop
npm install
npm start                                  # تشغيل التطبيق
SHARIK_PROFILE=b npm start                 # نسخة ثانية بالبيانات منفصلة على الجهاز نفسه للتجربة
npm run dist                               # الحزم في desktop/dist
node ../app/test/channel.test.mjs          # اختبار المصافحة والتشفير
```

أندرويد: `cd android && ./gradlew assembleRelease` (التوقيع من `android/keystore.properties`، غير موجود في المستودع).

اختبار شامل بثلاث نسخ حقيقية (إضافة، رسائل، إشعارات القراءة، ملف 5 م.ب، صورة، رسالة صوتية، مكالمة فيديو، رسائل الغياب، مجموعة): `desktop/test/e2e.js` (يحتاج `playwright`).

## الأمان / Security

انظر [SECURITY.md](SECURITY.md): ما يحميه البرنامج وكيف، وحدوده المعروفة.

## الترخيص / License

GNU AGPL v3 — © 2026 GNUTUX ([SalehGNUTUX](https://github.com/SalehGNUTUX)). الأيقونات: [Font Awesome Free](https://fontawesome.com) (CC BY 4.0).
