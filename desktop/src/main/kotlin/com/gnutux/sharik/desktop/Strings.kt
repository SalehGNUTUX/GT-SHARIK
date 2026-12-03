package com.gnutux.sharik.desktop

/** Interface texts, Arabic and English. The language can be switched at any time from the top bar. */
enum class Lang(val rtl: Boolean) { AR(true), EN(false) }

class Strings(val lang: Lang) {
    private fun t(ar: String, en: String) = if (lang == Lang.AR) ar else en

    val brand = t("شارك", "GT-SHARIK")
    val appSub = t("شارك ملفاتك بين أجهزتك على نفس الشبكة", "Share files between your devices on the same network")
    val switchLang = t("English", "العربية")
    val themeLight = t("☀ فاتح", "☀ Light")
    val themeDark = t("🌙 داكن", "🌙 Dark")
    val settings = t("⚙ الإعدادات", "⚙ Settings")
    val thisDevice = t("هذا الجهاز", "This device")
    val devices = t("الأجهزة القريبة", "Nearby devices")
    val searching = t("جارٍ البحث عن أجهزة على الشبكة…\nافتح GT-SHARIK على الجهاز الآخر واتصل بنفس الوايفاي.",
        "Looking for devices on the network…\nOpen GT-SHARIK on the other device, on the same Wi-Fi.")
    val sendFiles = t("إرسال ملفات", "Send files")
    val sendText = t("إرسال نص", "Send text")
    val remembered = t("محفوظ", "Remembered")
    val addByAddress = t("إضافة بالعنوان", "Add by address")
    val addressHint = t("مثال: 192.168.1.5", "e.g. 192.168.1.5")
    val add = t("إضافة", "Add")
    val addFailed = t("لم يُعثر على GT-SHARIK في هذا العنوان", "No GT-SHARIK found at this address")
    val addTip = t("إن لم يظهر الجهاز تلقائياً (بعض الموجّهات تحجب الاكتشاف) أدخل عنوانه الظاهر في أعلى تطبيقه.",
        "If a device does not appear (some routers block discovery), type the address shown at the top of its app.")
    val transfers = t("عمليات النقل", "Transfers")
    val noTransfers = t("لا توجد عمليات بعد", "No transfers yet")
    val openFolder = t("فتح مجلد الاستلام", "Open received folder")
    val clearFinished = t("مسح المنتهية", "Clear finished")
    val cancel = t("إلغاء", "Cancel")
    val close = t("إغلاق", "Close")
    val ok = t("موافق", "OK")
    val send = t("إرسال", "Send")
    val copy = t("نسخ", "Copy")
    val copied = t("نُسخ ✓", "Copied ✓")
    val accept = t("قبول", "Accept")
    val decline = t("رفض", "Decline")
    val to = t("إلى", "to")
    val from = t("من", "from")
    val show = t("عرض", "Show")

    // pairing
    val enterCodeTitle = t("رمز الاستيثاق", "Pairing code")
    fun enterCodeBody(name: String) = t("اكتب الرمز الظاهر الآن على «$name».", "Type the code now shown on “$name”.")
    fun wrongCodeTry(attempt: Int) = t("الرمز غير صحيح. المحاولة $attempt من 3.", "Wrong code. Attempt $attempt of 3.")
    val rememberDevice = t("تذكّر هذا الجهاز (لا يُطلب الرمز مرة أخرى)", "Remember this device (no code next time)")
    val onceOnly = t("بدون تذكّر: يُطلب الرمز في كل مرة", "Without remembering, the code is asked every time")
    val showCodeTitle = t("طلب اتصال", "Connection request")
    fun showCodeBody(name: String, host: String) = t("«$name» ($host) يريد الاتصال.\nاكتب هذا الرمز على ذلك الجهاز:",
        "“$name” ($host) wants to connect.\nType this code on that device:")
    val showCodeNote = t("لا تكتب الرمز إلا إذا كنت أنت من بدأ الإرسال من ذلك الجهاز.", "Only type it if you started the sending on that device yourself.")

    // offer
    val offerTitle = t("ملفات واردة", "Incoming files")
    fun offerBody(name: String, n: Int, size: String) = t("«$name» يريد إرسال $n ${if (n == 1) "ملف" else "ملفات"} ($size):",
        "“$name” wants to send $n file${if (n == 1) "" else "s"} ($size):")
    fun andMore(n: Int) = t("و $n غيرها…", "and $n more…")
    val textTitle = t("نص وارد", "Incoming text")
    fun textFrom(name: String) = t("من «$name»:", "From “$name”:")
    val textToSend = t("النص المراد إرساله", "Text to send")

    // transfer states
    val connecting = t("جارٍ الاتصال…", "Connecting…")
    val waitingCodeOut = t("بانتظار رمز الاستيثاق", "Waiting for the code")
    val waitingCodeIn = t("يعرض الرمز للجهاز الآخر", "Showing the code")
    val waitingAcceptOut = t("بانتظار قبول المستلم", "Waiting for the receiver to accept")
    val waitingAcceptIn = t("بانتظار قرارك", "Waiting for your answer")
    val running = t("جارٍ النقل", "Transferring")
    val done = t("اكتمل ✓", "Done ✓")
    val declined = t("رُفض", "Declined")
    val failed = t("فشل", "Failed")
    val cancelled = t("أُلغي", "Cancelled")
    val wrongCode = t("رمز خاطئ — أُوقف الاتصال", "Wrong code — stopped")
    val errTimeout = t("انتهت المهلة", "timed out")
    val errLost = t("انقطع الاتصال", "connection lost")
    val errBusy = t("الجهاز الآخر يرفض مؤقتاً (طلب آخر جارٍ أو محاولات فاشلة كثيرة) — أعد المحاولة بعد دقيقة",
        "the other device refuses for now (another request, or too many failed attempts) — try again in a minute")
    val errNoSpace = t("لا توجد مساحة كافية", "not enough free space")
    val textMessage = t("رسالة نصية", "Text message")

    // settings
    val deviceName = t("اسم هذا الجهاز", "This device's name")
    val receiveFolder = t("مجلد الاستلام", "Receive folder")
    val choose = t("اختيار…", "Choose…")
    val autoAccept = t("قبول الملفات من الأجهزة المحفوظة تلقائياً", "Accept files from remembered devices automatically")
    val rememberedDevices = t("الأجهزة المحفوظة", "Remembered devices")
    val noRemembered = t("لا توجد أجهزة محفوظة", "No remembered devices")
    val forget = t("نسيان", "Forget")
    val save = t("حفظ", "Save")
    val about = t("شارك (GT-SHARIK) مفتوح المصدر بترخيص GNU AGPL v3 — GNUTUX", "GT-SHARIK is free software under GNU AGPL v3 — GNUTUX")
    fun shortId(id: String) = id.take(8).chunked(4).joinToString(" ").uppercase()
    val idLabel = t("بصمة", "ID")
    val portBusy = t("ملاحظة: المنفذ المعتاد مشغول، استُعمل منفذ آخر", "Note: the usual port is busy, another one is used")

    fun size(bytes: Long): String {
        val u = if (lang == Lang.AR) listOf("بايت", "ك.ب", "م.ب", "ج.ب") else listOf("B", "KB", "MB", "GB")
        return when {
            bytes < 1024 -> "$bytes ${u[0]}"
            bytes < 1024 * 1024 -> String.format(java.util.Locale.ROOT, "%.1f %s", bytes / 1024.0, u[1])
            bytes < 1024L * 1024 * 1024 -> String.format(java.util.Locale.ROOT, "%.1f %s", bytes / 1048576.0, u[2])
            else -> String.format(java.util.Locale.ROOT, "%.2f %s", bytes / 1073741824.0, u[3])
        }
    }
}
