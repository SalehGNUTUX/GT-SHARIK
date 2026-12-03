<p align="center">
  <img src="docs/logo.png" alt="شارك — GT-SHARIK" width="220">
</p>

<h1 align="center">شارك — GT-SHARIK</h1>

<p align="center">
  <a href="https://salehgnutux.github.io/GT-SHARIK/web/"><b>جرّبه في المتصفح</b></a> ·
  <a href="https://salehgnutux.github.io/GT-SHARIK/">صفحة المشروع</a> ·
  <a href="SECURITY.md">الأمان</a> ·
  <a href="LICENSE">AGPL-3.0</a>
</p>

**شارك** (تقريب لكلمتَي *share* و *shark*): شارك ملفاتك ونصوصك بين أجهزتك مباشرة ومشفّرة، بلا حساب، بلا رفع إلى أي خادم.

**Sharik** (from *share* and *shark*): share files and text between your devices directly and encrypted, with no account and no upload to any server.

**جرّبه الآن في المتصفح / Try it in the browser:** https://salehgnutux.github.io/GT-SHARIK/web/

## الميزات / Features

- **اكتشاف تلقائي** للأجهزة على الشبكة نفسها، أو الإضافة بالعنوان إن حجب الموجّه الاكتشاف.
- **رمز استيثاق من 6 أرقام**: يظهر على الجهاز المستلم ويكتبه المرسل. يختار المستخدم «لهذه المرة فقط» أو «تذكّر هذا الجهاز» فلا يُطلب الرمز مجدداً.
- **نقل مشفّر** من طرف إلى طرف (التطبيقات: ECDH P-256 + AES-256-GCM؛ المتصفح: WebRTC/DTLS)، بلا حدّ للحجم في التطبيقات.
- قبول أو رفض كل إرسال، وإلغاء في أي لحظة (يُحذف الجزء غير المكتمل).
- في المتصفح: رمز QR للهاتف، **رمز تحقق** يظهر على الشاشتين قبل القبول، وإثبات متبادل للأجهزة المحفوظة.
- **العربية والإنجليزية، الوضع الداكن والفاتح**: زرّان ظاهران في الأعلى للتبديل متى شئت.

## المنصات / Platforms

| المنصة | الحالة |
|---|---|
| المتصفح، حاسوب وهاتف ([web/](https://salehgnutux.github.io/GT-SHARIK/web/)): WebRTC مباشر، PeerJS للتعارف فقط | متاح |
| سطح المكتب لينكس (deb / rpm / AppImage): اكتشاف على الوايفاي بلا إنترنت | 0.1.0 تجريبي، من الشيفرة |
| أندرويد: اكتشاف على الوايفاي بلا إنترنت | قيد التطوير |

نسخة المتصفح والتطبيقات لا يتصل بعضها ببعض حالياً (بروتوكولان مختلفان). المرحلة القادمة: صفحة يخدمها التطبيق نفسه على الشبكة.

## البناء / Build

```bash
./gradlew :core:test            # اختبارات النواة
./gradlew :desktop:run          # تشغيل نسخة سطح المكتب
./gradlew :desktop:packageDeb   # حزمة deb (أيضاً packageRpm و packageAppImage)
```

لتشغيل نسختين على الجهاز نفسه للتجربة: `SHARIK_HOME=/tmp/sharik-b ./gradlew :desktop:run` (تأخذ النسخة الثانية منفذاً آخر تلقائياً).

## تشغيل نسخة المتصفح محلياً / Run the browser version locally

```bash
python3 -m http.server 8000   # ثم افتح http://localhost:8000/web/
```

## الأمان / Security

انظر [SECURITY.md](SECURITY.md): ما يحميه البرنامج وكيف، وما يكشفه.

## كيف يعمل / How it works

انظر [PLAN.md](PLAN.md) و [CHANGELOG.md](CHANGELOG.md).

## الترخيص / License

GNU AGPL v3 — © 2026 GNUTUX ([SalehGNUTUX](https://github.com/SalehGNUTUX)).
