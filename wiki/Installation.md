# التثبيت

نزّل الملفات من [صفحة الإصدار الأخير](https://github.com/SalehGNUTUX/GT-SHARIK/releases/latest)، أو من [Codeberg](https://codeberg.org/gnutux/GT-SHARIK/releases).

## اختر النسخة أولاً

| | المحلية (LOCAL) | الشاملة (GLOBAL) |
|---|---|---|
| ملفات لينكس | `GT-SHARIK-X.AppImage` · `gt-sharik_X_amd64.deb` · `gt-sharik-X.x86_64.rpm` | `Sharik-Global-X.AppImage` · `sharik-global_X_amd64.deb` · `sharik-global-X.x86_64.rpm` |
| لينكس ARM64 وFlatpak (منذ 2.4.4) | `gt-sharik_X_arm64.deb` · `GT-SHARIK-X-arm64.AppImage` · `GT-SHARIK-X-aarch64.flatpak` · `GT-SHARIK-X-x86_64.flatpak` | `sharik-global_X_arm64.deb` · `Sharik-Global-X-arm64.AppImage` · `Sharik-Global-X-aarch64.flatpak` · `Sharik-Global-X-x86_64.flatpak` |
| ملف ويندوز (منذ 2.4.3) | `GT-SHARIK-Setup-X.exe` · `GT-SHARIK-X.msi` (منذ 2.4.4) | `Sharik-Global-Setup-X.exe` · `Sharik-Global-X.msi` (منذ 2.4.4) |
| ملف أندرويد | `GT-SHARIK-X.apk` | `Sharik-Global-X.apk` |
| تعمل على | شبكة البيت والبلوتوث | كل ما في المحلية، وفوقه التواصل عن بعد (معطل حتى تفعّله) |

إن لم تكن متأكداً فاختر **المحلية**. الفرق بينهما مشروح في [النسختان](Editions).

> للنسختين معرّف التطبيق نفسه، فتثبيت إحداهما فوق الأخرى يحتفظ بالمحادثات وجهات الاتصال. ولهذا السبب نفسه لا تُثبَّتان معاً على جهاز واحد.

## لينكس

**AppImage (يعمل على أي توزيعة):**
```bash
chmod +x GT-SHARIK-*.AppImage
./GT-SHARIK-*.AppImage
```

**Debian وUbuntu ومشتقاتهما:**
```bash
sudo apt install ./gt-sharik_*_amd64.deb
```

**Fedora وopenSUSE:**
```bash
sudo dnf install ./gt-sharik-*.x86_64.rpm
```

يظهر «شارك» بعدها في قائمة التطبيقات.

### هواتف لينكس وأجهزة ARM (منذ 2.4.4)

لهواتف لينكس (Mobian وPureOS وpostmarketOS وغيرها) ولوحات مثل Raspberry Pi:

| الملف | لمن |
|---|---|
| `gt-sharik_X_arm64.deb` | Mobian وPureOS وDebian وUbuntu على ARM64 |
| `gt-sharik-X.aarch64.rpm` | Fedora على ARM64 |
| `GT-SHARIK-X-arm64.AppImage` | أي توزيعة على ARM64 (glibc) |
| `GT-SHARIK-X-aarch64.flatpak` | **postmarketOS** وأي توزيعة فيها Flatpak، على ARM64 |
| `GT-SHARIK-X-x86_64.flatpak` | أي توزيعة فيها Flatpak، على x86-64 |

```bash
flatpak install --user ./GT-SHARIK-*-aarch64.flatpak
```

- الواجهة نفسها التي على أندرويد تتكيّف مع شاشة الهاتف، وتظهر لوحة المفاتيح على الشاشة في حقول الكتابة (Phosh وPlasma Mobile).
- postmarketOS مبني على musl، فلا تعمل عليه حزم deb وAppImage. استعمل Flatpak.
- نسخة Flatpak لا تحدّث نفسها من داخل البرنامج: نزّل الملف الجديد وثبّته فوق القديم.
- الملفات المستلمة في نسخة Flatpak تُحفظ في مجلد التنزيلات `GT-SHARIK` كالعادة.

### الجدار الناري

يحتاج التطبيق على شبكة البيت المنفذ **53530**، UDP للاكتشاف وTCP للاتصال. مثال مع `ufw`:
```bash
sudo ufw allow 53530/udp
sudo ufw allow 53530/tcp
```

### التحقق من الملفات (اختياري)

في كل إصدار ملف `SHA256SUMS.txt`:
```bash
sha256sum -c SHA256SUMS.txt --ignore-missing
```

ومنذ 2.5.1 يرافقه توقيعه `SHA256SUMS.txt.sig`، فتتأكد أن البصمات نفسها من صاحب المشروع. نزّل `release-signers.txt` من المستودع ثم:
```bash
ssh-keygen -Y verify -f release-signers.txt -I release@gt-sharik -n file -s SHA256SUMS.txt.sig < SHA256SUMS.txt
```
يجب أن تظهر `Good "file" signature for release@gt-sharik` وبصمة المفتاح `SHA256:cd/OrjB6GDbVrpIMGcv0lsBfjZzm/1/bDM8IecCaUng`.

## ويندوز (10 و11، 64 بت، منذ 2.4.3)

1. نزّل ملف `Setup` وافتحه. يُثبَّت لك وحدك، ولا يطلب صلاحيات المدير، ويضع اختصاراً في قائمة ابدأ وعلى سطح المكتب.
2. المثبّت غير موقّع بشهادة تجارية، فقد يظهر تنبيه SmartScreen: اضغط «مزيد من المعلومات» ثم «تشغيل على أي حال». للتحقق من الملف قارن بصمته بما في `SHA256SUMS.txt`:
   ```powershell
   Get-FileHash .\GT-SHARIK-Setup-*.exe -Algorithm SHA256
   ```
3. عند أول تشغيل يسألك جدار الحماية: اسمح لشارك على **الشبكات الخاصة** (شبكة البيت) ليجد الأجهزة الأخرى. لا حاجة إلى السماح على الشبكات العامة.

**ملف exe أو msi؟ (منذ 2.4.4)** الاثنان يثبّتان البرنامج نفسه لك وحدك، دون صلاحيات المدير، ويحدّث كل منهما نفسه من ملفات نوعه. اختر **msi** إن كنت تنشر البرنامج على عدة أجهزة بأدوات الإدارة، أو تريد التثبيت بأمر:
```powershell
msiexec /i GT-SHARIK-2.4.4.msi /qn
```
لا تثبّت الاثنين معاً. للانتقال من أحدهما إلى الآخر احذف الأول من «الإعدادات ← التطبيقات»، ولا تُحذف رسائلك.

## أندرويد (8 فأحدث)

1. نزّل ملف APK على الهاتف وافتحه.
2. إن طلب أندرويد السماح بالتثبيت من هذا المصدر، فاسمح للمتصفح أو مدير الملفات.
3. افتح «شارك». يعرض في الشاشة الرئيسية شريطاً بالأذونات الناقصة، ولكل إذن نقرة. التفاصيل في [الهاتف](Android).

ملفات APK كلها موقّعة بمفتاح المشروع نفسه، فالتحديث فوق نسخة سابقة يعمل دون حذفها.

## التحديث

يبحث التطبيق عن الإصدارات الجديدة ويثبّتها بعد موافقتك. كل نسخة لا تُحدَّث إلا بملفاتها. التفاصيل في [التحديثات](Updates).

## إزالة التطبيق

- deb: `sudo apt remove gt-sharik`، والشاملة `sudo apt remove sharik-global`
- rpm: `sudo dnf remove gt-sharik`، والشاملة `sudo dnf remove sharik-global`
- AppImage: احذف الملف.
- ويندوز: من «الإعدادات ← التطبيقات» احذف GT-SHARIK. البيانات في `%APPDATA%\gt-sharik\`، والملفات المستلمة في مجلد التنزيلات `GT-SHARIK`.
- البيانات (المحادثات والمفاتيح) في `~/.config/gt-sharik/`، فاحذف المجلد إن أردت محوها.
- الملفات المستلمة في `~/Downloads/GT-SHARIK/` (أو `~/التنزيلات/GT-SHARIK/`).
