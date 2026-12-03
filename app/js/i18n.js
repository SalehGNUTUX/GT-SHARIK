// Interface texts, Arabic and English.
export const STR = {
  ar: {
    brand: 'شارك', lang: 'English', themeDark: 'داكن', themeLight: 'فاتح',
    tipLang: 'تغيير اللغة', tipTheme: 'الوضع الداكن / الفاتح', tipSettings: 'الإعدادات والملف الشخصي',
    tipAdd: 'إضافة جهاز من الشبكة', tipGroup: 'مجموعة جديدة', search: 'ابحث في المحادثات',
    // first run
    welcomeTitle: 'أهلاً بك في شارك', welcomeText: 'مراسلة عائلية آمنة على شبكة بيتك فقط: رسائل وملفات ومكالمات، بلا إنترنت وبلا حسابات.',
    yourName: 'اسمك', namePh: 'مثلاً: أمي، أحمد، حاسوب المكتب', pickAvatar: 'اختر صورتك', uploadPhoto: 'صورة من جهازك', start: 'ابدأ',
    // lists
    chats: 'المحادثات', noChats: 'لا محادثات بعد', noChatsHint: 'أضف أفراد عائلتك من الشبكة لتبدأ المراسلة.',
    addFirst: 'إضافة جهاز', nearbyBanner: n => n === 1 ? 'جهاز واحد قريب يمكنك إضافته' : `${n} أجهزة قريبة يمكنك إضافتها`,
    online: 'متصل', offline: 'غير متصل', lastSeen: t => `آخر ظهور ${t}`, typing: 'يكتب…', typingIn: n => `${n} يكتب…`,
    you: 'أنت', members: n => `${n} أعضاء`,
    pickChat: 'اختر محادثة لتبدأ', pickChatHint: 'كل شيء يبقى بين أجهزتك على شبكة البيت، مشفّراً من طرف إلى طرف.',
    e2e: 'الرسائل والمكالمات مشفّرة من طرف إلى طرف ولا تغادر شبكتك.',
    addedNote: 'أُضيف هذا الجهاز بعد تطابق الرمز على الجهازين.',
    // composer
    writeMsg: 'اكتب رسالة', send: 'إرسال', attach: 'إرسال ملف أو صورة', record: 'رسالة صوتية', recording: 'يسجّل…',
    cancel: 'إلغاء', sendVoice: 'إرسال',
    // message states
    stPending: 'بانتظار الاتصال', stSent: 'أُرسلت', stDelivered: 'وصلت', stRead: 'قُرئت', stFailed: 'فشل الإرسال',
    retry: 'أعد المحاولة', copy: 'نسخ', delete: 'حذف عندي', open: 'فتح', showFolder: 'في المجلد', voiceMsg: 'رسالة صوتية', photo: 'صورة', file: 'ملف',
    today: 'اليوم', yesterday: 'أمس', copied: 'نُسخ',
    // calls
    voiceCall: 'مكالمة صوتية', videoCall: 'مكالمة مرئية', calling: 'يتصل…', ringing: 'يرنّ…', connecting: 'يتّصل…',
    incomingVoice: 'مكالمة صوتية واردة', incomingVideo: 'مكالمة مرئية واردة', accept: 'ردّ', decline: 'رفض', hangup: 'إنهاء',
    mute: 'كتم الميكروفون', unmute: 'تشغيل الميكروفون', camOff: 'إيقاف الكاميرا', camOn: 'تشغيل الكاميرا',
    callMissed: 'مكالمة فائتة', callDeclined: 'مرفوضة', callNoAnswer: 'لم يُجب', callBusy: 'مشغول', callFailed: 'تعذّر الاتصال',
    callOut: 'مكالمة صادرة', callIn: 'مكالمة واردة', callEnded: 'انتهت المكالمة', noMedia: 'تعذّر فتح الميكروفون أو الكاميرا',
    callOffline: 'الطرف الآخر غير متصل الآن', callGroupNo: 'المكالمات متاحة في المحادثات الفردية',
    // pairing
    addTitle: 'إضافة جهاز', addHint: 'الأجهزة التي فيها «شارك» مفتوح على نفس الوايفاي:', searching: 'نبحث عن الأجهزة…',
    noneNearby: 'لا أجهزة بعد. افتح «شارك» على الجهاز الآخر وتأكد أنه على نفس الوايفاي.',
    add: 'إضافة', added: 'مضاف', phone: 'هاتف', computer: 'حاسوب',
    pairTitle: 'تأكيد الإضافة', pairWait: 'ننتظر الجهاز الآخر…',
    pairCompare: name => `تأكد أن الرمز نفسه ظاهر على «${name}»`,
    pairIncoming: name => `«${name}» يريد إضافتك`, match: 'الرمز مطابق', notMatch: 'غير مطابق',
    pairWaitOther: 'ننتظر التأكيد على الجهاز الآخر…', pairDone: name => `أُضيف «${name}» إلى جهات الاتصال`,
    pairCancelled: 'أُلغيت الإضافة', pairBusy: 'الجهاز الآخر مشغول بإضافة أخرى، حاول بعد قليل', pairFailed: 'تعذّر الاتصال بالجهاز',
    pairWhy: 'لماذا الرمز؟ يضمن أن الجهاز الذي تضيفه هو فعلاً الذي أمامك، وأن لا أحد يتنصّت بينكما.',
    // groups
    newGroup: 'مجموعة جديدة', groupName: 'اسم المجموعة', groupNamePh: 'مثلاً: العائلة', groupMembers: 'الأعضاء', create: 'إنشاء',
    needMembers: 'اختر عضواً واحداً على الأقل', leaveGroup: 'مغادرة المجموعة', addMembers: 'إضافة أعضاء', save: 'حفظ',
    groupCreated: 'أُنشئت المجموعة', leftGroup: 'غادرت المجموعة', memberLeft: n => `غادر ${n} المجموعة`,
    // info / settings
    contactInfo: 'معلومات', nickname: 'الاسم عندك', fingerprint: 'بصمة الأمان', removeContact: 'حذف جهة الاتصال',
    clearChat: 'مسح سجل المحادثة', confirmRemove: n => `حذف «${n}» وكل المحادثة معه؟ ستحتاجان إلى الرمز لإضافته من جديد.`,
    confirmClear: 'مسح كل رسائل هذه المحادثة من هذا الجهاز؟', confirmLeave: 'مغادرة المجموعة وحذف رسائلها من هذا الجهاز؟',
    settings: 'الإعدادات', profile: 'الملف الشخصي', appearance: 'المظهر', language: 'اللغة', theme: 'الوضع',
    myFingerprint: 'بصمة جهازك', downloads: 'الملفات المستلمة', openFolder: 'فتح المجلد', about: 'حول',
    aboutText: 'شارك — GT-SHARIK: برنامج حر (AGPL-3.0) للمراسلة ومشاركة الملفات على الشبكة المحلية.',
    privacyText: 'لا خوادم ولا حسابات ولا إنترنت: كل جهاز يتصل بالآخر مباشرة على شبكة البيت، والتشفير من طرف إلى طرف.',
    nameRequired: 'اكتب اسماً', close: 'إغلاق', saved: 'حُفظ',
    // files
    noSpace: 'لا توجد مساحة كافية', fileTooBig: 'الملف كبير جداً', receiving: 'يستقبل…', sending: 'يرسل…', cancelled: 'أُلغي',
    notifMsg: name => `رسالة من ${name}`, notifCall: name => `${name} يتصل بك`,
    noNative: 'افتح «شارك» من تطبيق سطح المكتب أو الهاتف.',
    needsRepair: 'هذا الجهاز نسي الإضافة؛ أضفه من جديد بالرمز.',
    updates: 'التحديثات', updAuto: 'البحث عن التحديثات تلقائياً (مرة في اليوم)', updCheck: 'ابحث عن تحديث', updChecking: 'نبحث…',
    updNone: v => `لديك أحدث إصدار (${v})`, updAvailable: v => `إصدار جديد متاح: ${v}`, updBanner: v => `الإصدار ${v} متاح — حدّث الآن`,
    updInstall: 'تنزيل وتثبيت', updDownloading: 'ينزّل ويتحقق من البصمة…', updFailed: 'تعذّر البحث عن التحديث (هل الحاسوب متصل بالإنترنت؟)',
    updInstallFailed: 'فشل التحديث', updRestart: 'ثُبّت التحديث، يُعاد تشغيل شارك…', updAndroidConfirm: 'أكّد التثبيت في نافذة أندرويد.',
    updPermission: 'اسمح لـ«شارك» بتثبيت التطبيقات في الإعدادات التي فُتحت، ثم اضغط «تنزيل وتثبيت» مجدداً.',
    updManual: 'نزّل الإصدار الجديد من صفحة الإصدارات على GitHub.', updCurrent: v => `الإصدار الحالي: ${v}`,
    updPrivacy: 'البحث عن التحديثات هو الاتصال الوحيد بالإنترنت في «شارك»: يسأل GitHub عن الإصدارات، ولا يرسل شيئاً عنك ولا عن رسائلك. لا يُثبَّت شيء إلا إذا طابقت بصمته SHA-256 المنشورة.',
  },
  en: {
    brand: 'Sharik', lang: 'العربية', themeDark: 'Dark', themeLight: 'Light',
    tipLang: 'Change language', tipTheme: 'Dark / light mode', tipSettings: 'Settings and profile',
    tipAdd: 'Add a device on the network', tipGroup: 'New group', search: 'Search chats',
    welcomeTitle: 'Welcome to Sharik', welcomeText: 'Safe family messaging on your home network only: messages, files and calls, with no internet and no accounts.',
    yourName: 'Your name', namePh: 'e.g. Mom, Ahmed, Office PC', pickAvatar: 'Choose your picture', uploadPhoto: 'Photo from this device', start: 'Start',
    chats: 'Chats', noChats: 'No chats yet', noChatsHint: 'Add your family\'s devices from the network to start.',
    addFirst: 'Add a device', nearbyBanner: n => n === 1 ? '1 nearby device you can add' : `${n} nearby devices you can add`,
    online: 'online', offline: 'offline', lastSeen: t => `last seen ${t}`, typing: 'typing…', typingIn: n => `${n} is typing…`,
    you: 'You', members: n => `${n} members`,
    pickChat: 'Pick a chat to start', pickChatHint: 'Everything stays between your devices on the home network, end-to-end encrypted.',
    e2e: 'Messages and calls are end-to-end encrypted and never leave your network.',
    addedNote: 'This device was added after the code matched on both devices.',
    writeMsg: 'Write a message', send: 'Send', attach: 'Send a file or photo', record: 'Voice message', recording: 'Recording…',
    cancel: 'Cancel', sendVoice: 'Send',
    stPending: 'Waiting for connection', stSent: 'Sent', stDelivered: 'Delivered', stRead: 'Read', stFailed: 'Not sent',
    retry: 'Retry', copy: 'Copy', delete: 'Delete for me', open: 'Open', showFolder: 'Show in folder', voiceMsg: 'Voice message', photo: 'Photo', file: 'File',
    today: 'Today', yesterday: 'Yesterday', copied: 'Copied',
    voiceCall: 'Voice call', videoCall: 'Video call', calling: 'Calling…', ringing: 'Ringing…', connecting: 'Connecting…',
    incomingVoice: 'Incoming voice call', incomingVideo: 'Incoming video call', accept: 'Answer', decline: 'Decline', hangup: 'End',
    mute: 'Mute', unmute: 'Unmute', camOff: 'Camera off', camOn: 'Camera on',
    callMissed: 'Missed call', callDeclined: 'Declined', callNoAnswer: 'No answer', callBusy: 'Busy', callFailed: 'Could not connect',
    callOut: 'Outgoing call', callIn: 'Incoming call', callEnded: 'Call ended', noMedia: 'Could not open the microphone or camera',
    callOffline: 'The other device is not connected now', callGroupNo: 'Calls are available in one-to-one chats',
    addTitle: 'Add a device', addHint: 'Devices with Sharik open on the same Wi-Fi:', searching: 'Looking for devices…',
    noneNearby: 'No devices yet. Open Sharik on the other device and make sure it is on the same Wi-Fi.',
    add: 'Add', added: 'Added', phone: 'Phone', computer: 'Computer',
    pairTitle: 'Confirm', pairWait: 'Waiting for the other device…',
    pairCompare: name => `Check that “${name}” shows the same code`,
    pairIncoming: name => `“${name}” wants to add you`, match: 'Codes match', notMatch: 'Don\'t match',
    pairWaitOther: 'Waiting for the other device to confirm…', pairDone: name => `“${name}” was added to your contacts`,
    pairCancelled: 'Adding was cancelled', pairBusy: 'The other device is busy adding someone else, try again shortly', pairFailed: 'Could not reach the device',
    pairWhy: 'Why a code? It makes sure the device you add is really the one in front of you, and that nobody listens in between.',
    newGroup: 'New group', groupName: 'Group name', groupNamePh: 'e.g. Family', groupMembers: 'Members', create: 'Create',
    needMembers: 'Pick at least one member', leaveGroup: 'Leave group', addMembers: 'Add members', save: 'Save',
    groupCreated: 'Group created', leftGroup: 'You left the group', memberLeft: n => `${n} left the group`,
    contactInfo: 'Info', nickname: 'Name on this device', fingerprint: 'Security fingerprint', removeContact: 'Remove contact',
    clearChat: 'Clear chat history', confirmRemove: n => `Remove “${n}” and the whole chat? You will need the code to add it again.`,
    confirmClear: 'Clear all messages of this chat from this device?', confirmLeave: 'Leave the group and delete its messages from this device?',
    settings: 'Settings', profile: 'Profile', appearance: 'Appearance', language: 'Language', theme: 'Theme',
    myFingerprint: 'Your device fingerprint', downloads: 'Received files', openFolder: 'Open folder', about: 'About',
    aboutText: 'شارك — GT-SHARIK: free software (AGPL-3.0) for messaging and file sharing on the local network.',
    privacyText: 'No servers, no accounts, no internet: each device talks to the other directly on the home network, end-to-end encrypted.',
    nameRequired: 'Type a name', close: 'Close', saved: 'Saved',
    noSpace: 'Not enough free space', fileTooBig: 'The file is too large', receiving: 'Receiving…', sending: 'Sending…', cancelled: 'Cancelled',
    notifMsg: name => `Message from ${name}`, notifCall: name => `${name} is calling you`,
    noNative: 'Open Sharik from the desktop or phone app.',
    needsRepair: 'This device forgot the pairing; add it again with the code.',
    updates: 'Updates', updAuto: 'Look for updates automatically (once a day)', updCheck: 'Check for updates', updChecking: 'Checking…',
    updNone: v => `You have the latest version (${v})`, updAvailable: v => `New version available: ${v}`, updBanner: v => `Version ${v} is out — update now`,
    updInstall: 'Download and install', updDownloading: 'Downloading and checking the fingerprint…', updFailed: 'Could not look for updates (is this device on the internet?)',
    updInstallFailed: 'Update failed', updRestart: 'Update installed, Sharik is restarting…', updAndroidConfirm: 'Confirm the installation in Android\'s window.',
    updPermission: 'Allow Sharik to install apps in the settings that just opened, then press “Download and install” again.',
    updManual: 'Download the new version from the releases page on GitHub.', updCurrent: v => `Current version: ${v}`,
    updPrivacy: 'Looking for updates is the only time Sharik uses the internet: it asks GitHub for the releases and sends nothing about you or your messages. Nothing is installed unless its SHA-256 fingerprint matches the published one.',
  },
};

let lang = localStorage.getItem('sharik.lang') || ((navigator.language || '').startsWith('ar') ? 'ar' : 'en');
if (!STR[lang]) lang = 'ar';
export const t = (k, ...a) => { const v = STR[lang][k] ?? STR.ar[k] ?? k; return typeof v === 'function' ? v(...a) : v; };
export const getLang = () => lang;
export function setLang(l) { lang = l; localStorage.setItem('sharik.lang', l); applyDir(); }
export function applyDir() { document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'; }

const nf = () => new Intl.NumberFormat(lang === 'ar' ? 'ar' : 'en', { maximumFractionDigits: 1 });
export function size(n) {
  const u = lang === 'ar' ? ['بايت', 'ك.ب', 'م.ب', 'ج.ب'] : ['B', 'KB', 'MB', 'GB'];
  let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; }
  return `${nf().format(n)} ${u[i]}`;
}
export function time(ts) { return new Date(ts).toLocaleTimeString(lang === 'ar' ? 'ar' : 'en', { hour: 'numeric', minute: '2-digit' }); }
export function day(ts) {
  const d = new Date(ts), now = new Date();
  const start = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 86400000);
  if (diff === 0) return t('today');
  if (diff === 1) return t('yesterday');
  return d.toLocaleDateString(lang === 'ar' ? 'ar' : 'en', { weekday: diff < 7 ? 'long' : undefined, day: 'numeric', month: 'long', year: diff > 300 ? 'numeric' : undefined });
}
export function shortWhen(ts) { const diff = Date.now() - ts; return diff < 86400000 && new Date(ts).getDate() === new Date().getDate() ? time(ts) : day(ts); }
export function duration(s) { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return `${m}:${String(s % 60).padStart(2, '0')}`; }
