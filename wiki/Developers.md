# للمطورين

## البنية

```
app/          الواجهة المشتركة (HTML/CSS/JS بلا أدوات بناء): البروتوكول والتشفير (WebCrypto) والتخزين والمكالمات والشاشات
  js/core.js        المحرّك: الهوية والاكتشاف والإضافة والاتصالات والرسائل والملفات والمجموعات
  js/channel.js     الإطارات والمصافحة والقناة المشفّرة
  js/crypto.js      أدوات WebCrypto
  js/store.js       IndexedDB
  js/calls.js       المكالمة الثنائية (WebRTC، أو الصوت عبر القناة)
  js/gcalls.js      المكالمة الجماعية
  js/games.js · game-rules.js · game-ai.js · pool.js   الألعاب وقواعدها والذكاء والبلياردو
  js/ui.js · i18n.js · icons.js                        الواجهة والنصوص (عربي وإنجليزي) والأيقونات
  js/native-android.js  يبني window.sharikNative فوق جسر أندرويد
desktop/      غلاف Electron
  main.js           النافذة والقائمة والجسر (IPC) والملفات
  preload.js        window.sharikNative: الوظائف المسموح بها وحدها
  net.js            UDP للاكتشاف، وTCP، والشبكات الافتراضية، والقفل المحلي
  iroh.js           الإنترنت بالمفتاح (النسخة الشاملة فقط)
  updater.js        التحديث من GitHub
  build-global.js   إعداد بناء النسخة الشاملة
android/      غلاف أندرويد (Kotlin + WebView)
  LanNet.kt · Engine.kt · Updater.kt · …
  IrohPort.kt                 واجهة الإنترنت بالمفتاح
  src/global/…/IrohLink.kt    تنفيذها بمكتبة iroh (الشاملة وحدها)
  src/local/…/IrohProvider.kt لا شيء (المحلية: لا iroh في التطبيق)
web/          أداة المتصفح لمشاركة الملفات (PeerJS)، منفصلة
index.html + site/   صفحة المشروع
tools/make_sounds.py توليد الرنات
```

**المبدأ:** الغلاف الأصلي يقدّم للواجهة **نقلاً خاماً فقط** عبر `window.sharikNative`:
- بايتات على اتصالات مرقّمة؛
- اكتشاف على شبكة البيت؛
- كتابة الملفات.

**كل البروتوكول والتشفير في `app/js`**، فيعمل كما هو على كل المنصات. وكل ما يصل من جهاز آخر يُفحص هناك قبل أن يُحفظ.

## واجهة `window.sharikNative`

| المجال | الوظائف |
|---|---|
| `net` | `listen` · `connect(host, port)` · `write` · `drain` · `close` · `onData` · `onConnection` · `onClosed` · `addresses` |
| `net`، النسخة الشاملة | `overlay` · `setOverlay(on)` · `iroh` · `setIroh(on)` · `irohAllow(keys, until)` · `irohRenew` |
| `discovery` | `start(info)` · `update(info)` · `onPeer` |
| `files` | `open` · `write` · `commit` · `abort` · `show` · `openFile` |
| `updates` | `check` · `install` · `onProgress` |
| أخرى | `info` · `attention` · `focus` · `callUi` · `lang` · `background` · `share` · `bt` (أندرويد) |

**صيغة `host` في `connect`:**

| الصيغة | الطريق |
|---|---|
| عنوان IPv4 محلي | شبكة البيت |
| `bt:<MAC>` | البلوتوث (أندرويد) |
| عنوان شبكة افتراضية | الشبكة الافتراضية (الشاملة) |
| `ir:<64 hex>` | الإنترنت بالمفتاح (الشاملة) |

## البناء

### الحاسوب

```bash
cd desktop
npm install
npm start                      # تشغيل (يزامن app/ إلى desktop/app ثم Electron)
SHARIK_PROFILE=b npm start     # نسخة ثانية ببيانات منفصلة على الجهاز نفسه
npm run dist                   # المحلية  → desktop/dist
npm run dist:global            # الشاملة  → desktop/dist-global (يحزم iroh)
```

### أندرويد

```bash
cd android
./gradlew assembleRelease                     # المحلية
./gradlew assembleRelease -Pedition=global    # الشاملة
```

التوقيع من `android/keystore.properties`، وهو غير موجود في المستودع. ينسخ Gradle المجلد المشترك `app/` إلى أصول التطبيق وحده عند البناء.

## متغيرات البيئة (للتطوير والاختبار)

| المتغير | عمله |
|---|---|
| `SHARIK_PROFILE=name` | بيانات منفصلة، لتشغيل عدة نسخ على جهاز واحد |
| `SHARIK_DEBUG=1` | يكشف `window.__sharik` (core وcalls وgames وS…) للاختبارات |
| `SHARIK_DEVTOOLS=1` | يفتح أدوات المطوّر، حتى في الحزم (للتشخيص على جهازك فقط) |
| `SHARIK_TEST_NET=1` | علامة اكتشاف مختلفة، فلا ترى نسخ الاختبار الأجهزة الحقيقية |
| `SHARIK_FAKE_MEDIA=1` | كاميرا وميكروفون وهميان |
| `SHARIK_EDITION=global` | يختار النسخة، **في التشغيل غير المحزوم فقط** |
| `SHARIK_IROH_TEST=dir` | iroh دون إنترنت ودون وسيط، والعناوين في مجلد محلي. **غير المحزوم فقط** |

## المساهمة

- لا أدوات بناء للواجهة ولا مكتبات من الإنترنت. كل ما يُستعمل محفوظ في المستودع.
- كل نص ظاهر له مفتاح في `i18n.js` بالعربية والإنجليزية.
- ميزة تصل إلى خارج شبكة البيت تدخل في «الشاملة» وحدها، معطلة افتراضياً، ومحمية في طبقة النظام. لا تُضعَف فحوص `isPrivate` في «المحلية».
- راجع [البروتوكول](Protocol) و[الاختبارات](Testing) قبل أي تغيير في `core.js` أو `channel.js`.
