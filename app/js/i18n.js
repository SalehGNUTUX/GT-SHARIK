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
    online: 'متصل', onlineBt: 'متصل عبر البلوتوث', onlineVpn: 'متصل عبر الشبكة الافتراضية', offline: 'غير متصل', lastSeen: t => `آخر ظهور ${t}`, typing: 'يكتب…', typingIn: n => `${n} يكتب…`,
    you: 'أنت', members: n => `${n} أعضاء`,
    pickChat: 'اختر محادثة لتبدأ', pickChatHint: 'كل شيء يبقى بين أجهزتك على شبكة البيت، مشفّراً من طرف إلى طرف.',
    e2e: 'الرسائل والمكالمات مشفّرة من طرف إلى طرف ولا تغادر شبكتك.',
    e2eVpn: 'الرسائل والمكالمات مشفّرة من طرف إلى طرف، ولا تمر إلا بشبكة بيتك أو شبكتكم الافتراضية.',
    addedNote: 'أُضيف هذا الجهاز بعد تطابق الرمز على الجهازين.',
    // composer
    writeMsg: 'اكتب رسالة', send: 'إرسال', attach: 'إرسال ملف أو صورة', record: 'رسالة صوتية', recording: 'يسجّل…',
    cancel: 'إلغاء', sendVoice: 'إرسال',
    // message states
    stPending: 'بانتظار الاتصال', stSent: 'أُرسلت', stDelivered: 'وصلت', stRead: 'قُرئت', stFailed: 'فشل الإرسال',
    permTitle: 'ليصلك كل شيء، ينقص «شارك»:', permNotif: 'الإشعارات', permOverlay: 'النوافذ فوق التطبيقات', permBattery: 'العمل بلا قيود', permFull: 'المكالمة على قفل الشاشة', later: 'لاحقاً',
    btPairTitle: 'لستما على شبكة واحدة؟ اقترنا بالبلوتوث', btPairHint: 'على الهاتف الآخر: «اجعل هاتفي مرئياً»، وعلى هذا: «ابحث عن هاتف»، ثم أكّدا رقم الاقتران على الهاتفين.',
    btVisible: 'اجعل هاتفي مرئياً', btFind: 'ابحث عن هاتف', btFinding: 'اختر الهاتف من القائمة، ثم أكّد الرقم على الهاتفين…', btPaired: n => `تم الاقتران بـ«${n}». سيظهر في القائمة أعلاه بعد لحظات إن كان «شارك» يعمل عليه.`,
    btVisibleOn: 'هاتفك مرئي دقيقتين: ابحث عنه الآن من الهاتف الآخر.', btCancelled: 'أُلغي الاقتران.', btDenied: 'يحتاج إذن البلوتوث.', btOff: 'شغّل البلوتوث أولاً.', btFailed: 'لم يتم الاقتران، حاول مرة أخرى وأبقِ الهاتفين متقاربين.',
    retry: 'أعد المحاولة', resend: 'أعد الإرسال', resendPick: 'الملف لم يعد عند التطبيق: أرسله من جديد من مكانه', peerSpace: 'لا مساحة كافية على الجهاز الآخر', peerDisk: 'تعذّر الحفظ على الجهاز الآخر', peerUser: 'أوقفه الطرف الآخر', copy: 'نسخ', delete: 'حذف عندي', open: 'فتح', showFolder: 'في المجلد', voiceMsg: 'رسالة صوتية', photo: 'صورة', file: 'ملف',
    today: 'اليوم', yesterday: 'أمس', copied: 'نُسخ',
    // calls
    voiceCall: 'مكالمة صوتية', videoCall: 'مكالمة مرئية', calling: 'يتصل…', ringing: 'يرنّ…', connecting: 'يتّصل…',
    incomingVoice: 'مكالمة صوتية واردة', incomingVideo: 'مكالمة مرئية واردة', accept: 'ردّ', decline: 'رفض', hangup: 'إنهاء',
    mute: 'كتم الميكروفون', unmute: 'تشغيل الميكروفون', camOff: 'إيقاف الكاميرا', camOn: 'تشغيل الكاميرا',
    callMissed: 'مكالمة فائتة', callDeclined: 'مرفوضة', callNoAnswer: 'لم يُجب', callBusy: 'مشغول', callFailed: 'تعذّر الاتصال', callUnreachable: 'لم يستيقظ الجهاز',
    callWaking: 'غير متصل الآن… بانتظار استيقاظ جهازه (حتى دقيقة ونصف)',
    callOut: 'مكالمة صادرة', callIn: 'مكالمة واردة', callEnded: 'انتهت المكالمة', noMedia: 'تعذّر فتح الميكروفون أو الكاميرا',
    callBack: 'اتصال', callBackQ: n => `معاودة الاتصال بـ«${n}»؟`, playAgain: 'العب', playAgainQ: n => `دعوة «${n}» إلى هذه اللعبة مرة أخرى؟`, gameBusy: 'أنهِ اللعبة الحالية أولاً',
    callOffline: 'الطرف الآخر غير متصل الآن', callGroupNo: 'المكالمات متاحة في المحادثات الفردية',
    // pairing
    addTitle: 'إضافة جهاز', addHint: 'الأجهزة التي فيها «شارك» مفتوح على نفس الوايفاي:', searching: 'نبحث عن الأجهزة…',
    noneNearby: 'لا أجهزة بعد. افتح «شارك» على الجهاز الآخر وتأكد أنه على نفس الوايفاي.',
    add: 'إضافة', added: 'مضاف', viaGroup: 'من مجموعة، لم تُضِفه بعد',
    pairFirst: 'أضِفه برمز أولاً للتواصل الخاص',
    pairFirstChat: n => `تعرّفتَ على «${n}» عبر مجموعة فقط. للرسائل والملفات والمكالمات الخاصة أضِفه برمز أولاً، وجهازه أمامك ومفتوح على «شارك».`, phone: 'هاتف', computer: 'حاسوب',
    pairTitle: 'تأكيد الإضافة', pairWait: 'ننتظر الجهاز الآخر…',
    pairCompare: name => `تأكد أن الرمز نفسه ظاهر على «${name}»`,
    pairIncoming: name => `«${name}» يريد إضافتك`, match: 'الرمز مطابق', notMatch: 'غير مطابق',
    pairWaitOther: 'ننتظر التأكيد على الجهاز الآخر…', pairDone: name => `أُضيف «${name}» إلى جهات الاتصال`,
    pairCancelled: 'أُلغيت الإضافة', pairBusy: 'الجهاز الآخر مشغول بإضافة أخرى، حاول بعد قليل', pairFailed: 'تعذّر الاتصال بالجهاز', pairFailedFar: 'تعذّر الاتصال بالجهاز. تأكد أن الطرف الآخر ضغط «اسمح بإضافتي» وأنه ما زال مفتوحاً (عشر دقائق)، وأن لديكما النسخة الشاملة والتواصل عبر الإنترنت مفعّل. إن تكرر ذلك فقد تكون شبكته تحجب الاتصال: جرّبا شبكة أخرى (بيانات الجوال أو Wi-Fi).',
    pairWhy: 'لماذا الرمز؟ يضمن أن الجهاز الذي تضيفه هو فعلاً الذي أمامك، وأن لا أحد يتنصّت بينكما.',
    // groups
    newGroup: 'مجموعة جديدة', groupName: 'اسم المجموعة', groupNamePh: 'مثلاً: العائلة', groupMembers: 'الأعضاء', create: 'إنشاء',
    needMembers: 'اختر عضواً واحداً على الأقل', leaveGroup: 'مغادرة المجموعة', addMembers: 'إضافة أعضاء', save: 'حفظ',
    groupCreated: 'أُنشئت المجموعة', leftGroup: 'غادرت المجموعة', memberLeft: n => `غادر ${n} المجموعة`,
    // info / settings
    contactInfo: 'معلومات', nickname: 'الاسم عندك', fingerprint: 'بصمة الأمان', removeContact: 'حذف جهة الاتصال',
    clearChat: 'مسح سجل المحادثة', confirmRemove: n => `حذف «${n}» وكل المحادثة معه؟ ستحتاجان إلى الرمز لإضافته من جديد.`,
    confirmClear: 'مسح كل رسائل هذه المحادثة من هذا الجهاز؟', confirmLeave: 'مغادرة المجموعة وحذف رسائلها من هذا الجهاز؟',
    answerVoice: 'رد صوتي', answerVideo: 'رد بالكاميرا', switchCam: 'تبديل الكاميرا', speakerOn: 'مكبّر الصوت', speakerOff: 'سماعة الأذن',
    swapViews: 'انقر للتكبير، واسحب لتغيير المكان', noCam: 'لا كاميرا متاحة: تستمر المكالمة بالصوت، وترى الطرف الآخر إن شغّل كاميرته',
    noMic: 'تعذّر فتح الميكروفون: تسمع الطرف الآخر ولا يسمعك',
    secProfileSub: 'اسمك وصورتك', secAppearanceSub: 'اللغة والألوان', secSounds: 'الرنات والتنبيهات', secSoundsSub: 'رنة المكالمات وصوت الرسائل',
    secBackground: 'العمل في الخلفية', secBackgroundSubPhone: 'المكالمات والشاشة مطفأة', secBackgroundSubPc: 'شريط المهام والتشغيل مع الجهاز',
    secPrivacy: 'الخصوصية والأمان', secPrivacySub: 'بصمة جهازك والتشفير', secFiles: 'الملفات', secFilesSub: 'الملفات المستلمة',
    secRemote: 'التواصل عن بعد', secRemoteSub: 'عبر الإنترنت بالمفتاح أو شبكة افتراضية',
    remoteText: 'تصل بأفراد عائلتك وأنتم بعيدون عن البيت، بطريقتين معطّلتين حتى تفعّل إحداهما. لا خادم لـ«شارك»، ويبقى التشفير تشفير «شارك» نفسه مع مطابقة الرمز عند الإضافة.',
    irTitle: 'الإنترنت مباشرة بالمفتاح', irText: 'لكل جهاز مفتاح طويل يصل به الآخرون إليه أينما كان، دون تثبيت أي شيء آخر. يحاول الجهازان الاتصال المباشر، فإن تعذّر مرّت البيانات مشفّرة عبر خادم وسيط عام (iroh) لا يستطيع قراءتها.',
    irVideo: 'المكالمات الصوتية والمرئية تعمل عبر الإنترنت، بجودة تتكيّف مع سرعة الاتصال، ومشفّرة كالرسائل. المرئية تحتاج الإصدار 1.6 أو أحدث على الجهازين. والمكالمة الجماعية عبر الإنترنت غير مدعومة بعد.',
    irOn: 'السماح بالتواصل عبر الإنترنت', irMine: 'مفتاح هذا الجهاز (أعطه لمن تريد أن يضيفك):', irPaste: 'لصق', irPasteNone: 'لا يوجد مفتاح جهاز في الحافظة. انسخ مفتاح الجهاز الآخر أولاً.', irCopy: 'نسخ المفتاح', irCopied: 'نُسخ المفتاح',
    irRenew: 'مفتاح جديد', irRenewAsk: 'سيتوقف المفتاح الحالي عن العمل، ولن يصل إليك من بعيد إلا من يعرف مفتاحك الجديد. يتعرّفه أفراد عائلتك وحدهم حين تلتقون في شبكة البيت، أو يضيفونك به من جديد. هل تريد مفتاحاً جديداً؟',
    irAddTitle: 'إضافة جهاز بمفتاحه', irPeer: 'الصق مفتاح الطرف الآخر هنا', irAddHint: 'اطلب من صاحب الجهاز أن يضغط «اسمح بإضافتي» عنده أولاً، ثم تطابقان الرمز كالعادة. ومن أضفته في البيت يعرف مفتاحك وحده، فيصل إليك من بعيد دون إضافة.',
    irPrivacy: 'لا يقبل جهازك عبر الإنترنت إلا جهات اتصالك، ومن يضيفك خلال الدقائق العشر التي تفتحها (تُغلق بعد أول إضافة). يرى الطرف الآخر عنوانك على الإنترنت حين يتصل جهازاكما مباشرة، ويعرف الخادم الوسيط أن جهازين يتصلان دون أن يرى المحتوى. أعطِ مفتاحك لعائلتك فقط.',
    irPhoneLater: 'التواصل عبر الإنترنت بالمفتاح، دون تثبيت أي شيء آخر، يصل إلى الهاتف في إصدار قادم.',
    onlineNet: 'متصل عبر الإنترنت', netVoice: 'المكالمة المرئية عبر الإنترنت تحتاج الإصدار 1.6 أو أحدث على الجهازين: المكالمة بالصوت فقط',
    e2eNet: 'الرسائل والمكالمات مشفّرة من طرف إلى طرف، ولا يقرؤها أي وسيط في الطريق.',
    vpnTitle: 'شبكة افتراضية خاصة', vpnAdvanced: 'متقدم: لمن لديه شبكة افتراضية خاصة (Tailscale وغيرها)',
    vpnText: 'إن كانت لديكم شبكة افتراضية خاصة على أجهزتكم: Tailscale أو Headscale أو ZeroTier أو Yggdrasil. يبقى التشفير هو تشفير «شارك» نفسه، ولا يقبل التطبيق إلا عناوين هذه الشبكات وعلى واجهتها فقط.',
    vpnOn: 'السماح بالشبكات الافتراضية', vpnFailed: 'تعذّر التفعيل',
    vpnMine: 'عنوان هذا الجهاز (أعطه للطرف الآخر):', vpnNoIf: 'لا توجد شبكة افتراضية مفعّلة على هذا الجهاز الآن. ثبّت إحداها وسجّل فيها، ثم عد إلى هنا.',
    vpnOpen: 'اسمح بإضافتي', vpnOpenFor: n => `يمكن إضافتك الآن · ${n}`, vpnOpenHint: 'يضغطه من سيُضاف قبل أن يُدخل الطرف الآخر مفتاحه أو عنوانه، ويُغلق وحده بعد عشر دقائق أو بعد أول إضافة.',
    vpnAddTitle: 'إضافة جهاز بعنوانه', vpnAddr: 'العنوان، مثل 100.101.102.103', vpnAdd: 'أضف', vpnAddHint: 'اطلب من صاحب الجهاز أن يضغط «اسمح بإضافتي» عنده أولاً، ثم تطابقان الرمز كالعادة.', vpnBad: 'العنوان غير صحيح',
    vpnPrivacy: 'في الاتصال عبر شبكة افتراضية يرى كل طرف عنوان الآخر فيها، وتعرف الشركة المشغّلة للشبكة (إن وُجدت) أن جهازيكما يتصلان، دون أن ترى المحتوى.',
    addByAddr: 'إضافة جهاز بعيد', editionLocal: 'محلي', editionGlobal: 'شامل',
    secUpdatesSub: 'البحث عن إصدار جديد', secShare: 'مشاركة التطبيق', secShareSub: 'ملف التثبيت ورابط الموقع', secAboutSub: 'الإصدار والترخيص',
    back: 'رجوع', callTone: 'رنة المكالمات', msgTone: 'صوت الرسائل', toneSystem: 'رنة الهاتف', toneNone: 'بلا صوت',
    toneNames: { oud: 'عود — حجاز', marimba: 'ماريمبا', chimes: 'أجراس', soft: 'هادئة', classic: 'هاتف قديم', digital: 'رقمية', ding: 'رنّة قصيرة', drop: 'قطرة', chime: 'جرس' },
    toneFromPhone: 'من رنات الهاتف…', toneFromFile: 'ملف صوتي من الجهاز…', toneCustom: n => `خاصة: ${n}`, preview: 'استماع', stopPreview: 'إيقاف',
    toneTooBig: 'الملف كبير (الحد 8 م.ب)', toneNotAudio: 'هذا ليس ملفاً صوتياً يمكن تشغيله', vibrate: 'الاهتزاز مع الرنة',
    toneFree: 'الرنات المرفقة من صنع المشروع وحرّة مثله.',
    bgIntro: 'لكي تصلك المكالمات والرسائل والشاشة مطفأة أو وأنت في تطبيق آخر، فعّل ما يلي:',
    bgBattery: 'العمل بلا قيود في الخلفية', bgBatteryHint: 'استثناء «شارك» من توفير البطارية، وإلا أوقفه الهاتف بعد قليل.',
    bgFull: 'المكالمة فوق قفل الشاشة', bgFullHint: 'تظهر شاشة المكالمة بأزرار الرد حتى والشاشة مقفلة.',
    bgBt: 'البلوتوث: التواصل بلا شبكة مشتركة', bgBtHint: 'بين هاتفين مقترنين في إعدادات البلوتوث: الرسائل والملفات والألعاب والمكالمات الصوتية، مشفّرة كما على الشبكة. ويُبقي «شارك» يقظاً.',
    bgBtOn: 'يعمل. اقرن هاتف الطرف الآخر من إعدادات البلوتوث مرة واحدة، فيتصل الهاتفان وحدهما حين لا تجمعهما شبكة.', bgTurnOn: 'تشغيل', bgPair: 'الإقران',
    bgLoc: 'الموقع: البقاء يقظاً كما في GT-BMS', bgLocHint: 'يُعامَل «شارك» تطبيقَ موقع فلا يجمّده الهاتف. الموقع التقريبي فقط، ولا يُقرأ ولا يُحفظ ولا يُرسل.',
    bgSilentOn: 'يعمل الآن صوت صامت لإبقاء «شارك» يقظاً، لأن البلوتوث والموقع غير مفعّلين. لا يُسمع ولا يوقف موسيقاك.', bgSilentOff: 'البلوتوث أو الموقع يُبقي «شارك» يقظاً، فلا حاجة للصوت الصامت.', bgSilentSoon: 'إن لم تفعّل البلوتوث ولا الموقع يعمل صوت صامت لا يُسمع ليبقى «شارك» يقظاً.',
    btVoice: 'الاتصال عبر البلوتوث: المكالمة بالصوت فقط',
    bgOverlay: 'شاشة المكالمة فوق التطبيقات', bgOverlayHint: 'تظهر شاشة الرد كاملة حين يرن اتصال وأنت في تطبيق آخر، ويمنع هاتفك من تجميد «شارك» وأنت في تطبيق آخر. مهم في هواتف ريلمي وأوبو وشاومي.',
    bgMaker: 'قيود الشركة المصنّعة للهاتف', bgMakerHint: 'بعض الهواتف (ريلمي، أوبو، ون بلس، شاومي، هواوي…) تجمّد التطبيقات التي ليست أمامك رغم كل ما سبق، فلا تصل الرسائل حتى تفتح «شارك». في إعدادات «شارك» بالنظام:',
    bgMakerSteps: ['«استخدام البطارية»: فعّل «السماح بالنشاط في الخلفية» و«السماح بالنشاط في المقدمة» و«التشغيل التلقائي».', 'في إعدادات البطارية العامة > «إعدادات إضافية»: أطفئ «تحسين الاستعداد أثناء النوم».', 'في قائمة التطبيقات الأخيرة: اسحب بطاقة «شارك» للأسفل (أو اضغطها مطولاً) واختر «قفل».'],
    bgFrozen: (n, m, at) => `أوقف النظامُ «شارك» ${n} مرة منذ أمس، أطولها نحو ${m} دقيقة، آخرها الساعة ${at}.`, bgOpen: 'افتح الإعدادات',
    bgDiag: 'آخر مرة أُطفئت فيها الشاشة', bgDiagNone: 'أطفئ الشاشة دقيقتين أو أكثر ثم عد إلى هنا لترى هل بقي «شارك» يعمل.',
    bgDiagRes: (m, n, p) => `مدة الإطفاء ${m} دقيقة: عمل التطبيق ${n}% من الوقت، والواجهة ${p}%.`, bgDiagOk: 'جيد: يبقى متصلاً.', bgDiagBad: 'الهاتف أوقف «شارك» معظم الوقت: افتح إعدادات الشركة المصنّعة أعلاه.',
    bgNotif: 'الإشعارات', bgNotifHint: 'لإشعار الرسائل، ولإشعار المكالمة بأزرار الرد وأنت في تطبيق آخر.',
    bgAllowed: 'مسموح', bgAllow: 'اسمح',
    bgTray: 'إبقاء شارك يعمل عند إغلاق النافذة', bgTrayHint: 'يبقى في شريط المهام لتصلك الرسائل والمكالمات؛ للإنهاء: زر الفأرة الأيمن على أيقونته ثم «إنهاء».',
    bgAutostart: 'تشغيل شارك مع بدء الجهاز', bgAutostartHint: 'يبدأ مخفياً في شريط المهام.',
    shareIntro: 'عرّف عائلتك وأصدقاءك بـ«شارك».', shareApk: 'مشاركة ملف التثبيت', shareApkHint: 'يرسل التطبيق نفسه (عبر البلوتوث أو أي تطبيق) لمن لا إنترنت عنده.',
    shareInstallerPc: 'ملف التثبيت', shareInstallerPcHint: 'يفتح المجلد الذي فيه ملف AppImage لتنسخه أو ترسله، أو صفحة التنزيل.',
    shareLink: 'مشاركة رابط الموقع', shareLangQ: 'بأي لغة تريد النص؟', shareCopied: 'نُسخ النص، الصقه حيث تريد.',
    shareFailed: 'تعذّرت المشاركة', shareOpened: 'فُتحت صفحة التنزيل في المتصفح.', shareShown: 'فُتح المجلد الذي فيه ملف التثبيت.',
    shareSend: 'مشاركة', shareCopy: 'نسخ النص',
    settings: 'الإعدادات', profile: 'الملف الشخصي', appearance: 'المظهر', language: 'اللغة', theme: 'الوضع',
    myFingerprint: 'بصمة جهازك', downloads: 'الملفات المستلمة', openFolder: 'فتح المجلد', about: 'حول',
    aboutText: 'شارك — GT-SHARIK: برنامج حر (GPL-3.0) للمراسلة ومشاركة الملفات على الشبكة المحلية.',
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
    upgTitle: 'الترقية إلى النسخة الشاملة', upgGo: 'الترقية إلى النسخة الشاملة',
    upgText: 'النسخة الشاملة هي «شارك» نفسه مع إمكانية التواصل عن بعد عبر الإنترنت بمفتاح الجهاز (رسائل وملفات ومكالمات صوتية ومرئية مشفّرة، دون خادم). تبقى محادثاتك وجهاتك وإعداداتك كما هي، والتواصل عبر الإنترنت لا يعمل إلا إذا شغّلته بنفسك.',
    upgNone: 'لم نجد النسخة الشاملة لهذا الجهاز في الإصدارات المستقرة.', upgInstall: 'تنزيل وترقية',
    upgKeep: 'لن يُحذف شيء: محادثاتك وجهاتك ومفاتيحك تبقى. تُتحقق البصمة والتوقيع كأي تحديث.',
    updManual: 'نزّل الإصدار الجديد من صفحة الإصدارات على GitHub.', updCurrent: v => `الإصدار الحالي: ${v}`,
    updPrivacy: 'البحث عن التحديثات هو الاتصال الوحيد بالإنترنت في «شارك»: يسأل GitHub عن الإصدارات، ولا يرسل شيئاً عنك ولا عن رسائلك. لا يُثبَّت شيء إلا إذا طابقت بصمته SHA-256 المنشورة.',
    // 1.3
    tipPlay: 'العب على هذا الجهاز (ضد الجهاز أو مع شخص بجانبك)', groupCall: 'مكالمة جماعية', newMsg: 'رسالة جديدة', groupCallFrom: n => `«${n}» يبدأ مكالمة جماعية`, join: 'انضمّ',
    gcallWaiting: 'بانتظار انضمام الآخرين…', noneOnlineCall: 'لا أحد من أعضاء المجموعة متصل الآن', callMinimize: 'تصغير', emojis: 'الرموز التعبيرية', emoHint: 'الرموز التي تستعملها تظهر هنا. أرسل رمزاً واحداً إلى ثلاثة وحدها فتظهر كبيرة ومتحركة.', emoRecent: 'الأخيرة', emoFaces: 'الوجوه', emoHands: 'الأيدي والناس', emoHearts: 'القلوب والرموز', emoNature: 'الحيوانات والطبيعة', emoFood: 'الطعام', emoActivity: 'الأنشطة والأشياء', aboutSite: 'موقع البرنامج', aboutRepo: 'المستودع (الشيفرة المصدرية)', callPlay: 'العب', callOpen: 'افتح المكالمة',
    lightOn: 'شغّل الضوء', lightOff: 'أطفئ الضوء', noTorch: 'لا يسمح هذا الهاتف بتشغيل ضوء الكاميرا الخلفية من التطبيقات',
    bgAwake: 'ابقَ متصلاً والشاشة مطفأة', bgAwakeHint: 'يُبقي المعالج يقظاً بقدر يسير كي تصل الرسائل والمكالمات والشاشة مطفأة. يستهلك قليلاً من البطارية.',
    roleOwner: 'المنشئ', roleAdmin: 'مشرف', memberActions: 'خيارات العضو', makeAdmin: 'عيّنه مشرفاً', unmakeAdmin: 'أزل الإشراف',
    limitSlow: 'رسالة كل 5 دقائق', limitMute: 'ممنوع من النشر', limitSlowDo: 'حدّ منشوراته (رسالة كل 5 دقائق)', limitMuteDo: 'امنعه من النشر', limitFree: 'ارفع القيود',
    removeMember: 'أخرجه من المجموعة', banMember: 'احظره', confirmRemoveMember: n => `إخراج «${n}» من المجموعة؟`, confirmBan: n => `حظر «${n}»؟ لن يمكن إعادته حتى يُرفع الحظر.`,
    bannedList: 'المحظورون', unban: 'ارفع الحظر', whoPosts: 'من يمكنه النشر؟',
    modes: { all: 'الجميع', admins: 'المشرفون فقط', owner: 'أنا فقط (للعرض)', list: 'أعضاء أختارهم' },
    modeNow: m => `النشر في هذه المجموعة: ${m}`, modeNote: m => `صار النشر في المجموعة: ${m}`,
    rulesHint: 'القواعد يطبّقها كل جهاز على ما يصله، فلا تُعرض رسالة من عضو ممنوع من النشر.',
    deleteGroup: 'احذف المجموعة', confirmDeleteGroup: 'حذف المجموعة؟ تختفي من جهازك، وتبقى عند الأعضاء للقراءة فقط.', groupDeleted: 'حُذفت المجموعة',
    removeGroup: 'أزل المجموعة من جهازي', confirmRemoveGroup: 'إزالة المجموعة ورسائلها من هذا الجهاز؟',
    groupClosed: 'حذف المنشئ هذه المجموعة: تبقى للقراءة فقط', youRemoved: 'لم تعد عضواً في هذه المجموعة', youBanned: 'حُظرت من هذه المجموعة',
    youAdmin: 'صرت مشرفاً في هذه المجموعة', youMuted: 'مُنعت من النشر في هذه المجموعة', youSlow: 'صار بإمكانك نشر رسالة كل 5 دقائق في هذه المجموعة', youFree: 'رُفعت القيود عن منشوراتك',
    onlyPosters: 'النشر في هذه المجموعة لأعضاء محدّدين', slowWait: n => `يمكنك النشر بعد ${n} دقيقة`,
    memberAdded: n => `انضمّ ${n} إلى المجموعة`, memberRemoved: n => `أُخرج ${n} من المجموعة`, memberBanned: n => `حُظر ${n}`,
    shareTitle: 'إرسال عبر «شارك»', shareInBanner: n => n === 1 ? 'عنصر جاهز للإرسال: اختر المحادثة' : `${n} عناصر جاهزة للإرسال: اختر المحادثات`,
    shareSend: n => n ? `أرسل إلى ${n}` : 'أرسل', shareSent: 'أُرسل', shareCancel: 'ألغِ المشاركة', shareText: 'نص', shareNone: 'لا محادثات بعد',
    // replying, selecting, forwarding, the photo viewer, the app's own confirmation box
    reply: 'رد', forward: 'إعادة توجيه', forwarded: 'مُعاد توجيهها', select: 'تحديد', selectedN: n => n === 1 ? 'رسالة واحدة محددة' : `${n} رسائل محددة`,
    replyingTo: n => `رد على ${n}`, shareMsg: 'مشاركة', shareInApp: 'داخل «شارك»', shareInAppSub: 'إلى محادثة أو مجموعة أخرى',
    shareOutApp: 'خارج التطبيق', shareOutAppSub: 'عبر تطبيق آخر على الهاتف', copyImage: 'نسخ الصورة', copyImageSub: 'ثم ألصقها في أي برنامج',
    saveCopy: 'حفظ في التنزيلات', saveCopySub: 'نسخة في مجلد التنزيلات › GT-SHARIK', savedCopy: 'حُفظت في مجلد التنزيلات › GT-SHARIK', imageCopied: 'نُسخت الصورة، ألصقها حيث تريد',
    forwardTitle: 'إعادة التوجيه إلى…', forwardDone: 'أُعيد توجيهها', forwardNoFile: 'هذا الملف لم يعد عند «شارك»، فلا يمكن إعادة توجيهه. أرسله من مجلده.',
    forwardSome: 'أُعيد توجيه ما أمكن؛ بعض الملفات لم تعد عند «شارك».', nothingToShare: 'لا شيء يمكن مشاركته في المحدد',
    confirmDelete1: 'حذف هذه الرسالة من هذا الجهاز؟ تبقى عند الآخرين.', confirmDeleteN: n => `حذف ${n} رسائل من هذا الجهاز؟ تبقى عند الآخرين.`,
    ok: 'موافق', more: 'المزيد', swipeHint: 'اسحب يميناً للرد، ويساراً للمشاركة', inChatAt: (who, when) => `${who} · ${when}`,
  },
  en: {
    brand: 'Sharik', lang: 'العربية', themeDark: 'Dark', themeLight: 'Light',
    tipLang: 'Change language', tipTheme: 'Dark / light mode', tipSettings: 'Settings and profile',
    tipAdd: 'Add a device on the network', tipGroup: 'New group', search: 'Search chats',
    welcomeTitle: 'Welcome to Sharik', welcomeText: 'Safe family messaging on your home network only: messages, files and calls, with no internet and no accounts.',
    yourName: 'Your name', namePh: 'e.g. Mom, Ahmed, Office PC', pickAvatar: 'Choose your picture', uploadPhoto: 'Photo from this device', start: 'Start',
    chats: 'Chats', noChats: 'No chats yet', noChatsHint: 'Add your family\'s devices from the network to start.',
    addFirst: 'Add a device', nearbyBanner: n => n === 1 ? '1 nearby device you can add' : `${n} nearby devices you can add`,
    online: 'online', onlineBt: 'online over Bluetooth', onlineVpn: 'online over the virtual network', offline: 'offline', lastSeen: t => `last seen ${t}`, typing: 'typing…', typingIn: n => `${n} is typing…`,
    you: 'You', members: n => `${n} members`,
    pickChat: 'Pick a chat to start', pickChatHint: 'Everything stays between your devices on the home network, end-to-end encrypted.',
    e2e: 'Messages and calls are end-to-end encrypted and never leave your network.',
    e2eVpn: 'Messages and calls are end-to-end encrypted, and go only through your home network or your virtual network.',
    addedNote: 'This device was added after the code matched on both devices.',
    writeMsg: 'Write a message', send: 'Send', attach: 'Send a file or photo', record: 'Voice message', recording: 'Recording…',
    cancel: 'Cancel', sendVoice: 'Send',
    stPending: 'Waiting for connection', stSent: 'Sent', stDelivered: 'Delivered', stRead: 'Read', stFailed: 'Not sent',
    permTitle: 'For everything to reach you, Sharik still needs:', permNotif: 'Notifications', permOverlay: 'Pop-ups over apps', permBattery: 'No battery limits', permFull: 'Calls on the lock screen', later: 'Later',
    btPairTitle: 'Not on the same network? Pair over Bluetooth', btPairHint: 'On the other phone: "Make my phone visible"; on this one: "Find a phone"; then confirm the pairing number on both.',
    btVisible: 'Make my phone visible', btFind: 'Find a phone', btFinding: 'Pick the phone in the list, then confirm the number on both…', btPaired: n => `Paired with ${n}. It shows in the list above in a moment if Sharik runs on it.`,
    btVisibleOn: 'Your phone is visible for two minutes: find it now from the other phone.', btCancelled: 'Pairing cancelled.', btDenied: 'Bluetooth permission is needed.', btOff: 'Turn Bluetooth on first.', btFailed: 'Not paired; try again with the phones close together.',
    retry: 'Retry', resend: 'Send again', resendPick: 'The app no longer has this file: send it again from where it is', peerSpace: 'Not enough space on the other device', peerDisk: 'The other device could not save it', peerUser: 'Stopped by the other side', copy: 'Copy', delete: 'Delete for me', open: 'Open', showFolder: 'Show in folder', voiceMsg: 'Voice message', photo: 'Photo', file: 'File',
    today: 'Today', yesterday: 'Yesterday', copied: 'Copied',
    voiceCall: 'Voice call', videoCall: 'Video call', calling: 'Calling…', ringing: 'Ringing…', connecting: 'Connecting…',
    incomingVoice: 'Incoming voice call', incomingVideo: 'Incoming video call', accept: 'Answer', decline: 'Decline', hangup: 'End',
    mute: 'Mute', unmute: 'Unmute', camOff: 'Camera off', camOn: 'Camera on',
    callMissed: 'Missed call', callDeclined: 'Declined', callNoAnswer: 'No answer', callBusy: 'Busy', callFailed: 'Could not connect', callUnreachable: 'The device did not wake',
    callWaking: 'Not connected… waiting for the device to wake (up to a minute and a half)',
    callOut: 'Outgoing call', callIn: 'Incoming call', callEnded: 'Call ended', noMedia: 'Could not open the microphone or camera',
    callBack: 'Call', callBackQ: n => `Call ${n} back?`, playAgain: 'Play', playAgainQ: n => `Invite ${n} to this game again?`, gameBusy: 'Finish the current game first',
    callOffline: 'The other device is not connected now', callGroupNo: 'Calls are available in one-to-one chats',
    addTitle: 'Add a device', addHint: 'Devices with Sharik open on the same Wi-Fi:', searching: 'Looking for devices…',
    noneNearby: 'No devices yet. Open Sharik on the other device and make sure it is on the same Wi-Fi.',
    add: 'Add', added: 'Added', viaGroup: 'from a group, not added yet',
    pairFirst: 'Add them with the code first to talk privately',
    pairFirstChat: n => `You know "${n}" only through a group. For private messages, files and calls, add them with the code first, with their device open on Sharik in front of you.`, phone: 'Phone', computer: 'Computer',
    pairTitle: 'Confirm', pairWait: 'Waiting for the other device…',
    pairCompare: name => `Check that “${name}” shows the same code`,
    pairIncoming: name => `“${name}” wants to add you`, match: 'Codes match', notMatch: 'Don\'t match',
    pairWaitOther: 'Waiting for the other device to confirm…', pairDone: name => `“${name}” was added to your contacts`,
    pairCancelled: 'Adding was cancelled', pairBusy: 'The other device is busy adding someone else, try again shortly', pairFailed: 'Could not reach the device', pairFailedFar: 'Could not reach the device. Make sure the other side pressed “Let me be added” and it is still open (ten minutes), and that you both have the Global edition with contact over the internet on. If it keeps happening their network may be blocking it: try another one (mobile data or Wi-Fi).',
    pairWhy: 'Why a code? It makes sure the device you add is really the one in front of you, and that nobody listens in between.',
    newGroup: 'New group', groupName: 'Group name', groupNamePh: 'e.g. Family', groupMembers: 'Members', create: 'Create',
    needMembers: 'Pick at least one member', leaveGroup: 'Leave group', addMembers: 'Add members', save: 'Save',
    groupCreated: 'Group created', leftGroup: 'You left the group', memberLeft: n => `${n} left the group`,
    contactInfo: 'Info', nickname: 'Name on this device', fingerprint: 'Security fingerprint', removeContact: 'Remove contact',
    clearChat: 'Clear chat history', confirmRemove: n => `Remove “${n}” and the whole chat? You will need the code to add it again.`,
    confirmClear: 'Clear all messages of this chat from this device?', confirmLeave: 'Leave the group and delete its messages from this device?',
    answerVoice: 'Voice', answerVideo: 'With camera', switchCam: 'Switch camera', speakerOn: 'Speaker', speakerOff: 'Earpiece',
    swapViews: 'Tap to enlarge, drag to move', noCam: 'No camera available: the call goes on with voice, and you see them if they turn their camera on',
    noMic: 'Could not open the microphone: you hear them, they do not hear you',
    secProfileSub: 'Your name and picture', secAppearanceSub: 'Language and colours', secSounds: 'Ringtones & alerts', secSoundsSub: 'Call ringtone, message sound',
    secBackground: 'Background', secBackgroundSubPhone: 'Calls with the screen off', secBackgroundSubPc: 'Tray and start with the computer',
    secPrivacy: 'Privacy & security', secPrivacySub: 'Your fingerprint, encryption', secFiles: 'Files', secFilesSub: 'Received files',
    secRemote: 'Remote contact', secRemoteSub: 'Over the internet by key, or a virtual network',
    remoteText: 'Reach your family away from home, in two ways that stay off until you turn one on. Sharik has no server, and the encryption stays Sharik\'s own, with the code compared when adding.',
    irTitle: 'The internet, directly by key', irText: 'Each device has a long key others reach it by, wherever it is, with nothing else to install. The two devices try to link directly; when they cannot, the data goes encrypted through a public relay (iroh) that cannot read it.',
    irVideo: 'Voice and video calls work over the internet, with a quality that follows the connection, encrypted like the messages. Video needs version 1.6 or newer on both devices. Group calls over the internet are not supported yet.',
    irOn: 'Allow contact over the internet', irMine: 'This device\'s key (give it to whoever should add you):', irPaste: 'Paste', irPasteNone: 'No device key on the clipboard. Copy the other device’s key first.', irCopy: 'Copy the key', irCopied: 'Key copied',
    irRenew: 'New key', irRenewAsk: 'The current key will stop working, and only those who know your new key will reach you from afar. Your family learns it by itself when you meet on the home network, or adds you again with it. Make a new key?',
    irAddTitle: 'Add a device by its key', irPeer: 'Paste the other device\'s key here', irAddHint: 'Ask the device\'s owner to press «Let me be added» first; then you compare the code as usual. Someone you added at home knows your key by itself, and reaches you from afar with no adding.',
    irPrivacy: 'Over the internet your device lets in only your contacts, and whoever adds you during the ten minutes you open (it closes after the first one). The other side sees your internet address when your devices link directly, and the relay knows two devices connect without seeing the content. Give your key to your family only.',
    irPhoneLater: 'Contact over the internet by key is on the computer for now, and comes to the phone in a coming version.',
    onlineNet: 'online over the internet', netVoice: 'Video over the internet needs version 1.6 or newer on both devices: voice only',
    e2eNet: 'Messages and calls are end-to-end encrypted; no one on the way can read them.',
    vpnTitle: 'A private virtual network', vpnAdvanced: 'Advanced: for those who have a private virtual network (Tailscale and others)',
    vpnText: 'If you have a private virtual network on your devices: Tailscale, Headscale, ZeroTier or Yggdrasil. The encryption stays Sharik\'s own, and the app accepts only these networks\' addresses, and only on their interface.',
    vpnOn: 'Allow virtual networks', vpnFailed: 'Could not turn it on',
    vpnMine: 'This device\'s address (give it to the other person):', vpnNoIf: 'No virtual network is on on this device now. Install one and sign in, then come back here.',
    vpnOpen: 'Let me be added', vpnOpenFor: n => `You can be added now · ${n}`, vpnOpenHint: 'Pressed by the one being added, before the other enters the key or address; it closes by itself after ten minutes or after one device is added.',
    vpnAddTitle: 'Add a device by its address', vpnAddr: 'The address, e.g. 100.101.102.103', vpnAdd: 'Add', vpnAddHint: 'Ask the device\'s owner to press «Let me be added» first; then you compare the code as usual.', vpnBad: 'The address is not valid',
    vpnPrivacy: 'Over a virtual network each side sees the other\'s address on it, and the company running the network (if any) knows your two devices connect, without seeing the content.',
    addByAddr: 'Add a far-away device', editionLocal: 'Local', editionGlobal: 'Global',
    secUpdatesSub: 'Look for a new version', secShare: 'Share the app', secShareSub: 'Installer and website link', secAboutSub: 'Version and licence',
    back: 'Back', callTone: 'Call ringtone', msgTone: 'Message sound', toneSystem: "Phone's ringtone", toneNone: 'No sound',
    toneNames: { oud: 'Oud — Hijaz', marimba: 'Marimba', chimes: 'Chimes', soft: 'Soft', classic: 'Old phone', digital: 'Digital', ding: 'Ding', drop: 'Drop', chime: 'Bell' },
    toneFromPhone: "From the phone's tones…", toneFromFile: 'Sound file from this device…', toneCustom: n => `Custom: ${n}`, preview: 'Listen', stopPreview: 'Stop',
    toneTooBig: 'The file is too big (8 MB at most)', toneNotAudio: 'This is not a sound file that can be played', vibrate: 'Vibrate when ringing',
    toneFree: "The bundled tones were made for this project and are free like it.",
    bgIntro: 'To get calls and messages with the screen off or while in another app, turn these on:',
    bgBattery: 'Run in the background without limits', bgBatteryHint: 'Leaves Sharik out of battery saving, or the phone stops it after a while.',
    bgFull: 'Calls over the lock screen', bgFullHint: 'The call screen with its answer buttons shows even when the phone is locked.',
    bgBt: 'Bluetooth: talk without a shared network', bgBtHint: 'Between phones paired in the Bluetooth settings: messages, files, games and voice calls, encrypted as on the network. It also keeps Sharik awake.',
    bgBtOn: 'On. Pair the other phone once in the Bluetooth settings; the two phones then connect by themselves when no network joins them.', bgTurnOn: 'Turn on', bgPair: 'Pair',
    bgLoc: 'Location: stay awake as GT-BMS does', bgLocHint: 'Sharik counts as a location app, so the phone does not freeze it. Approximate location only, never read, kept or sent.',
    bgSilentOn: 'A silent sound is playing to keep Sharik awake, because neither Bluetooth nor the location is on. It cannot be heard and does not stop your music.', bgSilentOff: 'Bluetooth or the location keeps Sharik awake: no silent sound needed.', bgSilentSoon: 'With neither Bluetooth nor the location on, a silent sound that cannot be heard keeps Sharik awake.',
    btVoice: 'Connected over Bluetooth: voice only',
    bgOverlay: 'Call screen over other apps', bgOverlayHint: 'The whole answer screen comes up when a call rings while you use another app, and it keeps your phone from freezing Sharik while you are in another app. Important on Realme, Oppo and Xiaomi phones.',
    bgMaker: 'The phone maker’s limits', bgMakerHint: 'Some phones (Realme, Oppo, OnePlus, Xiaomi, Huawei…) freeze apps that are not in front despite all of the above, so messages arrive only when you open Sharik. In Sharik’s system settings:',
    bgMakerSteps: ['“Battery usage”: allow “Background activity”, “Foreground activity” and “Auto launch”.', 'In the general battery settings > “More settings”: turn off “Sleep standby optimization”.', 'In the recent apps: pull Sharik’s card down (or long-press it) and choose “Lock”.'],
    bgFrozen: (n, m, at) => `The system stopped Sharik ${n} times since yesterday, the longest about ${m} min, the last at ${at}.`, bgOpen: 'Open settings',
    bgDiag: 'The last time the screen was off', bgDiagNone: 'Turn the screen off for two minutes or more, then come back here to see whether Sharik kept running.',
    bgDiagRes: (m, n, p) => `Off for ${m} min: the app ran ${n}% of the time, the interface ${p}%.`, bgDiagOk: 'Good: it stays connected.', bgDiagBad: 'The phone stopped Sharik most of the time: open the maker’s settings above.',
    bgNotif: 'Notifications', bgNotifHint: 'For messages, and for the call alert with answer buttons while in another app.',
    bgAllowed: 'Allowed', bgAllow: 'Allow',
    bgTray: 'Keep Sharik running when the window is closed', bgTrayHint: 'It stays in the tray so messages and calls arrive; to quit: right-click its icon, then “Quit”.',
    bgAutostart: 'Start Sharik with the computer', bgAutostartHint: 'It starts hidden in the tray.',
    shareIntro: 'Tell your family and friends about Sharik.', shareApk: 'Share the installer', shareApkHint: 'Sends the app itself (over Bluetooth or any app) to someone without internet.',
    shareInstallerPc: 'Installer file', shareInstallerPcHint: 'Opens the folder with the AppImage file to copy or send it, or the download page.',
    shareLink: 'Share the website link', shareLangQ: 'Which language for the text?', shareCopied: 'Text copied, paste it wherever you like.',
    shareFailed: 'Could not share', shareOpened: 'The download page opened in the browser.', shareShown: 'The folder with the installer opened.',
    shareSend: 'Share', shareCopy: 'Copy text',
    settings: 'Settings', profile: 'Profile', appearance: 'Appearance', language: 'Language', theme: 'Theme',
    myFingerprint: 'Your device fingerprint', downloads: 'Received files', openFolder: 'Open folder', about: 'About',
    aboutText: 'شارك — GT-SHARIK: free software (GPL-3.0) for messaging and file sharing on the local network.',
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
    upgTitle: 'Move up to the Global edition', upgGo: 'Move up to the Global edition',
    upgText: 'The Global edition is the same Sharik with contact from afar over the internet by the device key (encrypted messages, files, voice and video calls, no server). Your chats, contacts and settings stay as they are, and the internet is used only once you turn it on yourself.',
    upgNone: 'No Global edition for this device was found among the stable releases.', upgInstall: 'Download and move up',
    upgKeep: 'Nothing is deleted: your chats, contacts and keys stay. The fingerprint and signature are checked as for any update.',
    updManual: 'Download the new version from the releases page on GitHub.', updCurrent: v => `Current version: ${v}`,
    updPrivacy: 'Looking for updates is the only time Sharik uses the internet: it asks GitHub for the releases and sends nothing about you or your messages. Nothing is installed unless its SHA-256 fingerprint matches the published one.',
    // 1.3
    tipPlay: 'Play on this device (against the computer or with someone next to you)', groupCall: 'Group call', newMsg: 'New message', groupCallFrom: n => `${n} starts a group call`, join: 'Join',
    gcallWaiting: 'Waiting for the others to join…', noneOnlineCall: 'No member of the group is online right now', callMinimize: 'Minimize', emojis: 'Emojis', emoHint: 'The emojis you use appear here. Send one to three emojis alone and they show large and animated.', emoRecent: 'Recent', emoFaces: 'Faces', emoHands: 'Hands and people', emoHearts: 'Hearts and symbols', emoNature: 'Animals and nature', emoFood: 'Food', emoActivity: 'Activities and things', aboutSite: 'Website', aboutRepo: 'Repository (source code)', callPlay: 'Play', callOpen: 'Open the call',
    lightOn: 'Light on', lightOff: 'Light off', noTorch: 'This phone does not let apps switch on the back camera’s light',
    bgAwake: 'Stay connected with the screen off', bgAwakeHint: 'Keeps the processor a little awake so messages and calls arrive with the screen off. Uses a little battery.',
    roleOwner: 'Owner', roleAdmin: 'Admin', memberActions: 'Member options', makeAdmin: 'Make admin', unmakeAdmin: 'Remove admin',
    limitSlow: 'One message every 5 minutes', limitMute: 'Cannot post', limitSlowDo: 'Limit (one message every 5 minutes)', limitMuteDo: 'Stop from posting', limitFree: 'Lift the limits',
    removeMember: 'Remove from the group', banMember: 'Ban', confirmRemoveMember: n => `Remove ${n} from the group?`, confirmBan: n => `Ban ${n}? They cannot be added back until the ban is lifted.`,
    bannedList: 'Banned', unban: 'Lift ban', whoPosts: 'Who can post?',
    modes: { all: 'Everyone', admins: 'Admins only', owner: 'Only me (read-only)', list: 'Members I choose' },
    modeNow: m => `Posting in this group: ${m}`, modeNote: m => `Posting in the group is now: ${m}`,
    rulesHint: 'Every device applies the rules to what it receives, so a message from a member who may not post is not shown.',
    deleteGroup: 'Delete the group', confirmDeleteGroup: 'Delete the group? It disappears from your device and stays read-only for the members.', groupDeleted: 'Group deleted',
    removeGroup: 'Remove the group from this device', confirmRemoveGroup: 'Remove the group and its messages from this device?',
    groupClosed: 'The owner deleted this group: it is read-only', youRemoved: 'You are no longer a member of this group', youBanned: 'You were banned from this group',
    youAdmin: 'You are now an admin of this group', youMuted: 'You may not post in this group', youSlow: 'You may post one message every 5 minutes in this group', youFree: 'The limits on your posts were lifted',
    onlyPosters: 'Only chosen members post in this group', slowWait: n => `You can post again in ${n} min`,
    memberAdded: n => `${n} joined the group`, memberRemoved: n => `${n} was removed from the group`, memberBanned: n => `${n} was banned`,
    shareTitle: 'Send with Sharik', shareInBanner: n => n === 1 ? 'One item ready to send: pick the chat' : `${n} items ready to send: pick the chats`,
    shareSend: n => n ? `Send to ${n}` : 'Send', shareSent: 'Sent', shareCancel: 'Cancel sharing', shareText: 'Text', shareNone: 'No chats yet',
    // replying, selecting, forwarding, the photo viewer, the app's own confirmation box
    reply: 'Reply', forward: 'Forward', forwarded: 'Forwarded', select: 'Select', selectedN: n => n === 1 ? '1 selected' : `${n} selected`,
    replyingTo: n => `Replying to ${n}`, shareMsg: 'Share', shareInApp: 'Inside Sharik', shareInAppSub: 'To another chat or group',
    shareOutApp: 'Outside the app', shareOutAppSub: 'Through another app on the phone', copyImage: 'Copy the photo', copyImageSub: 'Then paste it in any program',
    saveCopy: 'Save to Downloads', saveCopySub: 'A copy in Downloads › GT-SHARIK', savedCopy: 'Saved in Downloads › GT-SHARIK', imageCopied: 'Photo copied: paste it anywhere',
    forwardTitle: 'Forward to…', forwardDone: 'Forwarded', forwardNoFile: 'Sharik no longer has this file, so it cannot be forwarded. Send it from its folder.',
    forwardSome: 'Forwarded what could be; some files are no longer in Sharik.', nothingToShare: 'Nothing in the selection can be shared',
    confirmDelete1: 'Delete this message from this device? Others keep it.', confirmDeleteN: n => `Delete ${n} messages from this device? Others keep them.`,
    ok: 'OK', more: 'More', swipeHint: 'Swipe right to reply, left to share', inChatAt: (who, when) => `${who} · ${when}`,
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

// The text for sharing the app, in the language the user picks (not necessarily the app's).
export const SITE = 'https://salehgnutux.github.io/GT-SHARIK/';
export const REPO = 'https://github.com/SalehGNUTUX/GT-SHARIK';
/** The text for sharing the app; from the global edition it says plainly which edition to take (the site offers both). */
export const shareText = (l, edition) => SHARE_TEXT[l].replace('{G}', edition !== 'global' ? '' : l === 'ar'
  ? '📥 هذه النسخة «الشاملة»: من الموقع اختر ملفات «النسخة الشاملة» (Sharik-Global)، أو ثبّت الملف المرفق مباشرة.\n\n'
  : '📥 This is the Global edition: on the website pick the “Global edition” files (Sharik-Global), or install the attached file directly.\n\n');
export const SHARE_TEXT = {
  ar: `شارك — GT-SHARIK: تطبيق مراسلة وألعاب للعائلة، خاص وآمن 🏠

💬 رسائل ورسائل صوتية وصور وملفات كبيرة بسرعة، ومجموعات للعائلة.
📞 مكالمات صوت وفيديو، فردية وجماعية.
🎮 ألعاب: البلياردو، والشطرنج، والدامة، والخربقة، والمنقلة، وقلب الأقراص، وخمسة في صف، وأربعة على التوالي، ودائرة وعلامة، ومربعات النقاط، والبطاقات المتطابقة، وجِد المختلف… تلعبها مع أهلك كلٌّ من جهازه، أو مع الحاسوب بمستويات صعوبة، أو اثنين على الجهاز نفسه.
📶 يعمل على شبكة البيت (Wi-Fi) وعبر البلوتوث، بلا إنترنت ولا حسابات ولا خوادم.
🌍 النسخة الشاملة تضيف التواصل مع الأقارب البعيدين عبر الإنترنت بمفتاح الجهاز، مباشرة ودون أي خادم.
🔒 كل شيء مشفّر من طرف إلى طرف، فلا يطّلع على محادثاتك أحد غيرك.

تطبيق حرّ ومفتوح المصدر، لأندرويد ولينكس.

${'{G}'}الموقع: ${SITE}
الشيفرة المصدرية: ${REPO}

#GNUTUX #شارك #GT_SHARIK #الخصوصية #التشفير #ألعاب #البرمجيات_الحرة #مفتوح_المصدر #لينكس #أندرويد #الأمان_الرقمي`,
  en: `Sharik — GT-SHARIK: a private, secure family messenger with games 🏠

💬 Messages, voice notes, photos and big files sent fast, and family groups.
📞 Voice and video calls, one to one and in groups.
🎮 Games: billiards, chess, checkers, nine men’s morris, mancala, reversi, five in a row, four in a row, tic-tac-toe, dots and boxes, matching cards, odd one out… play with your family each on their own device, against the computer at several levels, or two on the same device.
📶 Works on your home network (Wi-Fi) and over Bluetooth, with no internet, no accounts and no servers.
🌍 The Global edition adds contact with faraway relatives over the internet by the device key, directly, with no server at all.
🔒 Everything is end-to-end encrypted: nobody but you can read your chats.

Free and open-source, for Android and Linux.

${'{G}'}Website: ${SITE}
Source code: ${REPO}

#GNUTUX #Sharik #GT_SHARIK #Privacy #Encryption #Games #FreeSoftware #OpenSource #Linux #Android #E2EE`,
};
