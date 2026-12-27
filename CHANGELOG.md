# سجل التغييرات / Changelog

## 2026-12-27 — 2.5.6: واجهة تنساب مع كل شاشة، ومنع لقطات الشاشة

- **الشريط العلوي وصف حسابك:** لم يعد شيء يخرج من إطار الشاشة على الهواتف الضيقة أو مع الخط الكبير أو كثرة الأزرار.
  - كان عرض الصفحة يتبع أطول سطر فيها، فيدفع الشريط الممتلئ كل ما تحته خارج الشاشة. صار عرض الصفحة عرض الشاشة دائماً.
  - أزرار الشريط تنزل تحت الاسم ثم تلتف إن لم يتسع السطر، والاسم والحالة يصغران قبل أن يتداخل شيء.
- **الشعار في شريط النظام (أندرويد):** رمز الإشعارات أعلى الشاشة صار القرش الأبيض بدل فقاعتي المحادثة.
- **منع لقطات الشاشة:** خيار جديد في الإعدادات ← الخصوصية والأمان.
  - على أندرويد يمنع لقطات الشاشة وتسجيل الشاشة داخل «شارك» وفي مشغّل المقاطع، ولا تظهر صورة التطبيق بين التطبيقات الأخيرة.
  - على ويندوز وماك تُخفى النافذة من لقطات الشاشة ومشاركة الشاشة. نظام لينكس لا يتيح ذلك للتطبيقات.
  - لا يمنع تصوير الشاشة بجهاز آخر.
- **تنقية صوت الرسائل الصوتية:** كان الصوت يتشوّه ويتقطّع على الهاتف عند تفعيل التنقية.
  - السبب: الرسالة كانت تفتح الميكروفون بمعالجة «المكالمة الهاتفية» في النظام، فيرفع الصوت حتى يتشبّع، ويجعل الوقفات صمتاً تاماً يقطع أطراف الكلمات، ثم تأتي التنقية فوق ذلك.
  - صارت الرسالة خارج المكالمات تسجَّل من الميكروفون كما هو، تنقّيها RNNoise وحدها، ثم تسوية لطيفة لمستوى الصوت، والقمم تُدوَّر بدل أن تُقصّ.
  - أثناء مكالمة يبقى مزيل الصدى كما كان.

**English:** Nothing in the top bar or the account row leaves the screen any more, at any width, text size or number of buttons (the page's column is now the screen's width; the bar's buttons go under the title and wrap). New privacy option "Block screenshots": FLAG_SECURE on Android (also the video player and recent apps), content protection on Windows and macOS; Linux cannot. The Android status-bar notification icon is now the white shark mark. Cleaned voice messages no longer clip or cut out on phones: out of a call the microphone is opened without the system's call processing (echo canceller and automatic gain pumped the voice into clipping and gated pauses to digital silence); RNNoise alone cleans it, then a gentle leveller and a soft limiter.

## 2026-12-27 — 2.5.5: الشعار الجديد، ومعرض ملفات أدق، واختيار عند فتح ملف مشفّر

- **الشعار:** القرش الأبيض مع المجلد المشارَك صار في الشريط العلوي، وصار رمز «اعرضها في المحادثة» و«افتح المحادثة» في كل مكان، ليألفه المستخدم رمزاً لـ«شارك».
- **معرض الملفات:**
  - الضغطة المطولة تُظهر قائمة الخيارات مرة واحدة (كانت تظهر مرتين على الهاتف).
  - «اعرضها في المحادثة» يصل إلى الرسالة نفسها ولو كانت قديمة، ويبقيها أمامك حتى تأخذ الصور والمقاطع التي فوقها أحجامها.
  - لا يظهر «افتحه في شارك» ونحن فيه أصلاً.
- **فتح ملف مشفّر (‎.sharik) من خارج التطبيق:** بعد القفل يسألك «شارك»: تعرضه، أو تذهب إلى مكانه في المحادثة.
- **الحالة من عندك:** رمزها يُختار من مجموعة مقترحة بدل كتابته، ولا تتكرر فيها رموز الحالات الجاهزة.

**English:** The white shark-and-shared-folder mark is in the top bar and is the "show in chat" icon everywhere. Gallery: one menu per long press; "show in chat" reaches old messages and stays on them while media above load; no "open in Sharik" inside Sharik. A sealed file opened from outside asks, after the lock, to view it or go to its place. Own status emoji is picked from a set without the ready statuses' emoji.

## 2026-12-27 — 2.5.4: ملفات مشفّرة في التنزيلات، وملاحظاتي، والحالة والتخفّي، ورموز مختلفة حقاً

- **الملفات المشفّرة:** مع «تشفير بيانات التطبيق» تُحفظ الملفات المستلمة ونسخ الصور ونسخ ما ترسله من القرص في مجلد التنزيلات مشفّرة (‎.sharik)، لكل ملف مفتاحه داخل البيانات المشفّرة.
  - فتحها من مدير الملفات يرسلك إلى «شارك»، فيعرضها بعد القفل: الصور والمقاطع والأصوات داخل التطبيق.
  - «حفظ نسخة غير مشفّرة» لا يتم إلا بعد كلمة المرور أو النمط أو البصمة.
  - حذف الرسالة ينسى مفتاح ملفها، فلا يُقرأ أبداً.
  - الرسائل الصوتية لا تُكتب في التنزيلات أصلاً، وقسم الخصوصية يشرح أين يُحفظ كل شيء.
- **معرض الملفات:** تبويب «رسائل صوتية» خاص بها، وحفظ نسخة منها في التنزيلات عند الحاجة.
- **ملاحظاتي:** محادثة لنفسك مثبّتة أعلى القائمة، تصل إلى أجهزتك المرتبطة، ويمكن قفلها بقفل التطبيق (الإعدادات ← قفل التطبيق).
- **الحالة:** زر بجانب الشعار: متصل أو متخفٍّ، وحالة تراها جهات اتصالك (في اجتماع، في العمل، نائم، مسافر، في النادي، أتسوّق…) أو حالة من عندك.
  - المتخفّي يظهر غير متصل، لا تصله المكالمات، وتصله الرسائل دون أن يُعلَم المرسل بقراءتها حتى يعود.
  - سهم القائمة بجانب الاسم صار ظاهراً دائماً، ولو بحساب واحد، وفيه الحالة والتخفّي.
- **الرموز التعبيرية:** حُذفت المجموعات المتشابهة (Noto الملوّنة وأوزان الخطوط الثلاثة)، وأُضيفت Fluent من Microsoft وOpenMoji الملوّنة، وخطوط OpenMoji. من اختار شكلاً محذوفاً ينتقل إلى أقربه.
- **خطوات أبسط:** صفحات التواصل عن بعد، والإضافة القريبة، والأجهزة المرتبطة صارت خطوات مرقّمة متقاربة، والشرح مطوي تحت «شرح».
- **«اسمح بإضافتي»:** لم يعد عليك البقاء في الصفحة: شريط في الصفحة الرئيسية يعدّ الوقت، وطلب التأكيد يظهر أينما كنت، وينبّهك إن كان التطبيق في الخلفية.
- **الإشعارات (أندرويد):** إن كُتمت قناة «الرسائل» أو «المكالمات» من إعدادات النظام (بضغطة مطولة على إشعار مثلاً) ينبّهك التطبيق ويفتح صفحتها لتعيد «التنبيه».

**English:** With the app's data encrypted, files saved to Downloads are sealed (.sharik, a random key per file kept in its encrypted message, AES-256-GCM in 64 KiB pieces); opening one from the file manager shows it in Sharik after the lock, and a plain copy needs the lock. Voice messages tab in the gallery. "My notes", pinned, synced to linked devices, lockable. Status beside the logo (online/invisible, preset or own status); invisible takes no calls and holds read receipts. Emoji sets: Fluent and OpenMoji replace the look-alike Noto sets. Numbered steps with folded explanations. "Allow adding me" works from anywhere. A muted Android notification channel is detected.

## 2026-12-26 — 2.5.3: تشفير بيانات التطبيق، ومفتاح الحساب يصل إلى الجهاز الغائب

- **تشفير بيانات التطبيق:** خيار جديد في الإعدادات ← الخصوصية والأمان ← قفل التطبيق.
  - يُشفّر كل ما يحفظه «شارك» على الجهاز: الرسائل، والصور والرسائل الصوتية والملفات المحفوظة في التطبيق، وجهات الاتصال، والمجموعات، والملف الشخصي.
  - المفتاح لا يُفتح إلا بقفل التطبيق، أو بالبصمة على أندرويد عبر عتاد الهاتف الآمن.
  - بعد إعادة تشغيل التطبيق يُطلب القفل مرة قبل أن يقرأ أو يتصل بأحد، وما أُرسل إليك أثناءها يصلك بعد الفتح. وإن بدأ في الخلفية يظهر إشعار بذلك.
  - التفعيل والإلغاء على دفعات تُكمل إن أُغلق التطبيق في منتصفها، دون أن يفسد شيء.
  - تغيير القفل يعيد تغليف المفتاح فقط. وإيقاف القفل يفك التشفير أولاً.
  - إن نسيت القفل دون بصمة فلا يمكن فتح البيانات: يُعرض مسح هذا الحساب على هذا الجهاز والبدء من جديد.
  - الملفات المحفوظة في مجلد التنزيلات تبقى غير مشفّرة لتفتحها التطبيقات الأخرى.
- **مفتاح الحساب عند إزالة جهاز:** الجهاز الذي كان غير متصل وقت الإزالة كان لا يستلم نسخة المفتاح الجديد، فلا يستطيع تولي الإدارة إن ضاع الجهاز الرئيسي. الآن يطلبها فور اتصاله. واختُبر أن الأجهزة الباقية وجهات الاتصال لا ينقطع اتصالها.

**English:** Encrypt the app's data (Settings → Privacy → App lock): everything Sharik keeps on the device (messages, photos, voice messages, files kept in the app, contacts, groups, profile) is sealed with AES-256-GCM under a random key that only the app lock opens (or the fingerprint on Android, through the phone's secure hardware). After a restart nothing is read or connected until the lock is given; turning it on or off is done in resumable steps; changing the lock rewraps the key only; forgotten without a fingerprint means erase and start again on that device. Files in Downloads stay plain. Linked devices: a device that was offline when another one was removed now asks for the new account key's sealed copy as soon as it reconnects, so it can still take over.

## 2026-12-26 — 2.5.2: أشكال للرموز التعبيرية ومفضلة، وحجم النص، وموجة التسجيل، والرد من الإشعار، وطلب التواصل عبر الإنترنت

- **الرموز التعبيرية:**
  - ستة أشكال تختار منها، كما يوفر Font Awesome أكثر من مجموعة: رموز الجهاز، وTwemoji، وNoto ملوّنة، وخطوط بلون واحد بثلاثة أوزان (رفيعة، وعادية، وعريضة).
  - تختارها من الإعدادات ← المظهر، أو بضغطة مطولة على زر الرموز.
  - **المفضلة:** اضغط مطولاً على أي رمز في اللوحة فيُضاف إلى المفضلة بشكله الحالي. تصير المفضلة أول قسم في اللوحة وتجمع رموزاً من كل الأشكال.
  - الشكل لجهازك وحده: الرسالة تحمل الرمز نفسه، ويراه الطرف الآخر بالشكل الذي اختاره.
- **حجم النص:** خمسة أحجام في الإعدادات ← المظهر (صغير، متوسط، كبير، كبير جداً، ضخم)، تشمل القوائم والرسائل وحقول الكتابة.
- **تسجيل الرسالة الصوتية:** موجة حية للصوت أثناء التسجيل بجانب النقطة الحمراء والوقت، بدل كلمة «يسجّل…».
- **الإشعارات (أندرويد):**
  - النقر على إشعار رسالة يفتح محادثتها دائماً، حتى إن كان النظام قد أغلق التطبيق قبل ذلك أو لم تكن الصفحة جاهزة.
  - زر «رد» في الإشعار نفسه: تكتب ردك وتُرسله دون فتح التطبيق. لا يظهر حين يكون قفل التطبيق مفعّلاً.
  - لكل محادثة إشعارها، فتبقى عدة محادثات معاً ويذهب كل رد إلى محادثته. وتُمسح إشعارات المحادثة حين تفتحها.
  - تبقى بطاقة الرسالة المنبثقة 15 ثانية بدل 8.
- **طلب التواصل عبر الإنترنت (النسخة الشاملة):** جهة تعرفها من الشبكة المنزلية فقط تجد في معلوماتها زر «اطلب التواصل عبر الإنترنت».
  - يصلها الطلب فوراً، أو حين تتصل بك إن كانت بعيدة (ينتظر أسبوعاً).
  - إن كانت تستعمل النسخة الشاملة يُفعّل التواصل عبر الإنترنت بموافقتها، فتتبادلان المفاتيح تلقائياً.
  - وإن كانت تستعمل النسخة المحلية يُشرح لها الانتقال إلى الشاملة وتُفتح لها صفحة التحديثات.
  - ويصلك ردها في الحالتين.
- **مخرج صوت المكالمة (إصلاح):** مع سماعة سلكية أو بلوتوث كانت قائمة المخرج تُغلق فور فتحها، فلا يمكن التبديل إلى مكبر الصوت. الآن تبقى مفتوحة: مكبر الصوت، أو سماعة الأذن، أو السماعة السلكية، أو البلوتوث.
- **اتجاه الكتابة:** مؤشر حقل الكتابة الفارغ في الجهة الصحيحة قبل الكتابة: جهة آخر لغة كتبت بها على الجهاز، وإلا جهة لغة الواجهة. ويتبع أول حرف تكتبه فوراً، عربياً كان أو لاتينياً.
- **القوائم:** النقر مرة أخرى على الزر الذي فتح القائمة (مثل سهم تبديل الحساب) يطويها.
- **جودة الصوت مع عزل الضوضاء:**
  - لم يعد الصوت يُنقّى مرتين (منقّي المتصفح ثم RNNoise)، فقد كان ذلك يرقّق الصوت.
  - أثناء الكلام يعود جزء أكبر من الصوت الأصلي تحت الصوت المنقّى، فيبقى طبيعياً، ويبقى الصمت بين الكلمات نظيفاً كما كان.
  - الرسائل الصوتية تُسجّل بجودة 64 كيلوبت/ث بدل 32.
- **دراسة تشفير الملفات:** انظر صفحة الأمان والخصوصية في الويكي.

**English:** Emoji styles: six sets (the device's own, Twemoji, Noto colour, one-colour lines in thin, regular and bold), chosen in Settings → Appearance or by holding the emoji button; hold any emoji in the panel to add it to Favourites, a first tab that mixes sets (the look is this device's only). Text size: five sizes for the whole interface and the writing fields. A live wave while recording a voice message. Android notifications: a tap always opens its chat (even after the app was closed by the system), a Reply button in the notification (not with the app lock on), one notification per chat. Ask a contact met at home to talk over the internet too (global edition): they turn it on, or are shown how to move from the local edition. The cursor of an empty writing field is on the right side before typing (the language last written in, else the interface's) and follows the first letter at once. Fixed: with a headset the call output menu closed at once; a menu's button closes it again. Voice cleaning: no double noise suppression, a fuller voice while speaking, voice messages at 64 kbps.

## 2026-12-24 — 2.5.1: صوت للرسالة المرسلة، وأصوات لانتهاء المكالمة، و«يسجّل…»، ومفتاح جديد للحساب عند إزالة جهاز

- **صوت عند إرسال رسالة:**
  - صوت قصير حين تُرسل رسالة نصية أو صورة أو ملف أو رسالة صوتية (مرة واحدة لعدة ملفات معاً).
  - في الإعدادات ← الأصوات ← «صوت إرسال الرسالة» خمسة أصوات: فرقعة، انطلاق، نقرة، فقاعة، زقزقة، أو «بلا صوت». لكل منها زر معاينة.
  - على الهاتف يصمت في الوضع الصامت والاهتزاز.
- **أصوات لانتهاء المكالمة:** ستة أصوات بدل صوت واحد: نغمتان نازلتان (كما كان)، ثلاث نغمات، نغمة منخفضة، جرس، إشارة الانشغال، انزلاق. تظهر تحت مفتاح «صوت عند انتهاء المكالمة» حين يكون مفعّلاً. وعلى الهاتف يُسمع الصوت المختار من حيث كانت المكالمة كما قبل.
- **«يسجّل رسالة صوتية…»:** يرى الطرف الآخر أنك تسجّل، كما يرى «يكتب…»، في المحادثة وفي قائمة المحادثات. وفي المجموعات تظهر الأسماء كلها: «سالم وعلي يكتبان… · سارة يسجّل صوتاً…»، ومع أكثر من اثنين «سالم و2 آخرون يكتبون…». وتختفي الإشارة فور وصول رسالة من صاحبها. (الإصدارات الأقدم تُظهر التسجيل «يكتب…».)
- **الأمان:**
  - **مفتاح جديد للحساب عند إزالة جهاز:** عند إزالة جهاز من أجهزتك المرتبطة تُطلب كلمة سر الحساب، فيُنشأ مفتاح حساب جديد يوقّعه المفتاح السابق. لا تصل نسخته المختومة إلا إلى الأجهزة الباقية، فالجهاز المُزال (المفقود أو المسروق) لا يستطيع توقيع قائمة أجهزة جديدة حتى لو عُرفت كلمة السر. ومن رأى المفتاح الجديد يرفض أي قائمة موقّعة بمفتاح أقدم. ويحدث هذا أيضاً عند تولّي جهاز آخر الإدارة مع إزالة الجهاز القديم. وتبقى الإزالة دون كلمة السر ممكنة كما قبل.
  - **توقيع ملفات الإصدار:** يرافق كل إصدار ملف `SHA256SUMS.txt.sig`، وهو توقيع Ed25519 لملف البصمات. يُتحقق منه بـ`ssh-keygen` والمفتاح العام في `release-signers.txt` (انظر صفحة التثبيت).

**English:** A short sound when a message of mine is sent (five sounds to choose from, or none; silent in the phone's silent mode). Six sounds for the end of a call instead of one. "Recording a voice message…" is shown to the other side like "typing…", and in groups who types and who records, several at once. Security: removing a linked device with the account password makes a new account key, signed by the previous one and sealed for the remaining devices only, so a lost or stolen device cannot sign a device list even with the password; a list signed with an older key is refused once the new one is seen (also on take-over with the old device dropped). Release files: SHA256SUMS.txt is signed (SHA256SUMS.txt.sig, Ed25519, verify with ssh-keygen and release-signers.txt).

## 2026-12-24 — 2.5.0: تحديث يُستكمل من حيث توقف، وقفل لمعرض الملفات، وعرض صور أهدأ على الهاتف

- **التحديث يُستكمل من حيث توقف:**
  - إن انقطع الاتصال أثناء تنزيل التحديث يُكمل شارك من البايت الذي توقف عنده، تلقائياً عدة مرات (بعد 2 ثم 4 ثم 8 ثوانٍ… حتى 30).
  - وإن أُغلق البرنامج أو طال الانقطاع يبقى ما نُزّل محفوظاً، ويصير الزر «استكمال التنزيل» فيكمل منه.
  - لا يُستعمل الجزء المحفوظ إلا إن كان من الملف نفسه: بصمته في SHA256SUMS.txt وحجمه. والملف كله يجب أن تطابق بصمته قبل التثبيت، وإلا يُحذف.
  - على أندرويد والحاسوب (لينكس وويندوز).
- **معرض الملفات:**
  - زر المعرض في الشريط العلوي يطلب النقش أو البصمة أو كلمة السر حين تكون الإعدادات مقفلة، مرة واحدة لكل فتح.
  - أعلى المعرض ثابت وأنت تمرر: مجلد التنزيلات وزر «فتح المجلد» والتبويبات.
  - التبويبات الخمسة كلها ظاهرة على الهاتف، وصفوف الأصوات والملفات أصغر.
- **عرض الصور على الهاتف:**
  - لا أسهم فوق الصورة على شاشات اللمس (السحب يكفي)، وتبقى على الحاسوب.
  - نقرة واحدة تخفي الشريط العلوي أو تظهره، ولا تكبّر ولا تغلق العرض.
  - التكبير بنقرتين سريعتين في المكان نفسه فقط، لا بعد سحب أو تكبير بإصبعين.
  - إصلاح: لم تعد الصورة تبقى منزاحة نصف إزاحة بعد سحب أُلغي، ولا تطل صورة مجاورة أثناء التكبير.

**English:** Updates resume where they stopped: a cut-off download goes on from the same byte (retried at once a few times; later from the part kept, with a "Resume" button), only if the part is of the same file (its SHA-256 from SHA256SUMS.txt and its size); the whole file must still match before installing. The top-bar file gallery asks the settings lock (pattern, fingerprint, password) when there is one; its top (folder, tabs) stays while it scrolls, all tabs fit, smaller rows for sounds and files. Photo view on phones: no arrows over the photo, one tap hides or shows the bar, double tap zooms only at the same spot; fixed a photo left half shifted after a cancelled drag.

## 2026-12-24 — 2.4.9: الرسائل الصوتية تصل، وسماعات الأذن في المكالمات، والكشاف، وتصفح الصور كالشرائح

- **رسائل صوتية لم تصل أو لم تعمل (إصلاح):**
  - كانت الرسالة الصوتية أو الصورة تُعد مرسلة بمجرد أن يكتبها هاتف المرسل في الاتصال، حتى إن كان الاتصال قد انقطع دون أن يُعرف بعد. فلا تصل، ولا يعاد إرسالها أبداً، بخلاف الرسائل النصية.
  - صارت تُرسل من جديد تلقائياً حين يعود الاتصال إن لم يصل إيصال استلامها، خلال يوم ولخمس مرات على الأكثر. ومن وصلته كاملة يرد بالإيصال فقط.
  - عند استبدال الاتصال بآخر أفضل (مثلاً من الإنترنت إلى الشبكة المنزلية) كان الملف الجاري إرساله يعلق عند الطرفين. صار يُعاد عبر الاتصال الجديد فوراً.
  - الرسالة الصوتية التي انقطعت في الطريق لم تعد تظهر بمشغّل لا يعمل، بل بعبارة «لم تصل كاملة؛ تصل من جديد حين يتصل المرسل».
- **المكالمات وسماعات الأذن:**
  - السماعة السلكية أو سماعة البلوتوث تُستعمل تلقائياً في المكالمات الصوتية والمرئية. كانت المكالمة المرئية تذهب إلى مكبّر الصوت حتى مع السماعة.
  - توصيل سماعة أثناء المكالمة ينقل الصوت إليها، ونزعها يعيده إلى مكانه.
  - مع وجود سماعة يفتح زر الصوت قائمة: بلوتوث، سماعة سلكية، سماعة الهاتف، مكبّر الصوت. ودونها يبدّل الزر بين السماعة والمكبّر كما كان.
  - تنطفئ الشاشة عند الأذن فقط حين يكون الصوت في سماعة الهاتف.
- **كشاف الكاميرا في المحادثة:** زر جديد بثلاثة أوضاع، ويبقى اختيارك:
  - مطفأ.
  - تلقائي: يضيء فقط حين تكون الصورة مظلمة، للصورة أو الفيديو.
  - دائم.
  - يتبع الكاميرا المستعملة، الخلفية أو الأمامية إن كان لها كشاف. فإن لم يكن للأمامية كشاف تضيء الشاشة بدلاً منه: إطار أبيض وهو دائم، والشاشة كلها بيضاء لحظة الصورة، كما في ضوء مكالمات الفيديو.
- **معرض الملفات:**
  - زر له في الشريط العلوي بجانب زر اللغة.
  - تصفح الصور كالشرائح: تتحرك الصورة مع إصبعك وتظهر التالية بجانبها، ثم تنزلق إلى مكانها. والأسهم تنزلق كذلك.
- **لوحة الكاميرا (إصلاح):** عند سحبها للأعلى كانت الصور تتكدس فوق بعضها على بعض الهواتف. صارت كل صورة مربعاً ثابتاً.

**English:** Voice messages and photos that went into a link already dead (marked sent, no receipt) are sent again when the contact is back (within a day, up to five times); a transfer on a link replaced by a better one is resent at once over the new one; a voice message cut off on the way no longer shows a player that cannot play. Calls: a wired or Bluetooth headset is used in voice and video calls alike, follows plugging in and out, and with a headset the sound button lists the outputs (Bluetooth, wired, earpiece, speaker); the screen goes off at the ear only with the earpiece. Chat camera: a flash with three modes (off, auto when dark, always), following the camera in use; a front camera without one lights the screen instead. File gallery: a button in the top bar; photos slide with the finger like pages. Camera panel: photos no longer pile up when the panel is dragged up.

## 2026-12-23 — 2.4.8: تصفح الصور في معرض الملفات، ولوحة كاميرا تتبع الإصبع

- **معرض الملفات:**
  - عند فتح صورة يمكنك الانتقال بين صور المعرض كلها بالسحب يميناً ويساراً، أو بالأسهم على الحاسوب، ويظهر رقمها بينها (مثل 2/37).
  - صار في عرض الصورة زر «اعرضها في المحادثة»، وهو أيضاً في قائمة الخيارات، ويظهر فوق الصورة اسم المحادثة.
  - في تبويب «الكل» لم تعد صفوف الأصوات والملفات تترك فراغات بين الصور.
- **لوحة الكاميرا:**
  - تتبع اللوحة إصبعك وأنت تسحبها للأعلى. إن تركتها بعد ربع المسافة تملأ الشاشة بانسياب، وإلا تعود مكانها. والسحب للأسفل من أعلى القائمة ينزلها مع إصبعك ثم تعود الكاميرا.
  - إصلاح: لم تكن قائمة الصور الكاملة تتمرر لرؤية المزيد. كانت اللوحة تطول بطول كل محتواها فتخرج أسفل الشاشة، وصارت بطول الشاشة فتتمرر القائمة.

**English:** File gallery: in the photo view, swipe (or use the arrows) through all the gallery's photos, numbered; a button and a menu item show the photo in its chat, and the chat's name is shown; sounds and files no longer leave gaps among the pictures. Camera panel: it follows the finger when dragged up, then glides full or back; dragging down from the top of the full list brings it down with the finger. Fixed: the full list of photos did not scroll (the panel grew as tall as its content, off the screen).

## 2026-12-23 — 2.4.7: حقل كتابة كبير، وتنسيق Markdown، وتحسين لوحة الكاميرا

- **حقل كتابة كبير:** عند بدء الكتابة على الهاتف يكبر الحقل إلى مساحة مربعة فوق لوحة المفاتيح، فتكتب وتراجع براحة. في الحقل الكبير يضيف Enter سطراً جديداً، ويرسل الزر. زر في زاوية الحقل يصغّره إلى حجمه العادي، أو يكبّره متى شئت، على الهاتف والحاسوب.
- **ترتيب جديد لشريط الكتابة:** الحقل وزر الإرسال أو التسجيل في صف، وتحته صف فيه المرفقات والكاميرا والتعبيرات وزر MD.
- **تنسيق Markdown للرسائل، متوقف إلا إن فعّلته:**
  - انقر زر MD لتفعيله أو إيقافه، ويبقى اختيارك على الجهاز.
  - اضغطه مطولاً لترى الأساسيات: كل علامة كما تُكتب وكما تظهر.
  - في الحقل الكبير، وهو مفعّل، تظهر أدوات: غامق، مائل، مشطوب، عنوان، اقتباس، قائمة، قائمة مرقّمة، كود، رابط، ومعاينة.
  - الرسالة المنسّقة تظهر منسّقة عند الطرف الآخر. في قائمة المحادثات والإشعارات والردود تظهر نصاً بلا علامات.
  - يُرسم التنسيق بأمان: لا يصير شيء من نص الرسالة HTML. والروابط تمر بفحص روابط الرسائل نفسه، ويُسأل قبل فتحها. ولا يُقبل رابط javascript: أو data: أو رابط فيه اسم وكلمة مرور.
  - النسخ الأقدم من شارك تعرض الرسالة كما كُتبت.
- **لوحة الكاميرا:**
  - السحب للأعلى يعمل الآن من أي مكان في اللوحة، حتى فوق صف الصور الذي يتحرك أفقياً. والسحب للأسفل يعيد الكاميرا. وتمرير الصف أفقياً يبقى تمريراً.
  - لا خلفية رمادية بعلامة تشغيل قبل ظهور الكاميرا: تظهر الصورة مباشرة.
  - زر جديد يسجّل الفيديو بنقرة واحدة، وتنقره ثانية للإيقاف. ويبقى الزر الدائري كما هو: نقرة لصورة، وضغط مطوّل لفيديو.

**English:** A large writing field: on the phone it opens by itself as you start typing, a square above the keyboard; Enter makes a new line there and the button sends; a corner button makes it small or large at any time. The composer is now two rows: the field with send/record, then attach, camera, emoji and an MD button. Markdown for messages, off unless turned on: tap MD to switch it, hold it for the basics; in the large field it adds tools and a preview. Formatted messages show formatted on the other side and as plain text in the list, notifications and replies; nothing of a message becomes HTML, links go through the usual check and question, and older versions show the text as written. Camera panel: dragging up now works anywhere on the panel, also over the sideways row; no grey frame before the camera; a new button records a video with one tap (tap again to stop), and the round button still does both.

## 2026-12-23 — 2.4.6: زر الكاميرا، ومعرض الملفات، ومشغّل بصيغ الهاتف كلها، وإصلاح التحديث على لينكس

- **زر الكاميرا في المحادثة:** يفتح الكاميرا، وتحتها آخر صور الهاتف ومقاطعه.
  - انقر الزر الدائري لتلتقط صورة، أو اضغطه مطولاً لتسجّل فيديو ما دمت ضاغطاً.
  - انقر صورة أو مقطعاً من الأخيرة فيُختار مباشرة. أو اضغط عليه مطولاً لتبدأ اختيار عدة عناصر، تُرقّم بترتيب اختيارها، ثم تضيف بالنقر أو تزيل.
  - اسحب اللوحة للأعلى لترى كل الصور والمقاطع، ومعها زر المعرض.
  - اكتب رسالة مع الصور والمقاطع، فتصل بعدها مباشرة.
  - على أندرويد لا يقرأ شارك صورك إلا بإذن أندرويد، ويُطلب عند فتح اللوحة أول مرة. على أندرويد 14 يمكنك أن تسمح ببعض الصور فقط. على الحاسوب: الكاميرا واختيار الملفات.
- **معرض الملفات** (كان اسمه «الملفات»): كل صور المحادثات ومقاطعها وأصواتها وملفاتها، الأحدث أولاً، مقسّمة حسب النوع.
  - انقر عنصراً فيُعرض أو يعمل داخل التطبيق.
  - اضغط عليه مطولاً لتشاركه أو تراه في المحادثة التي جاء منها.
  - زر «فتح المجلد» يفتح الآن مجلد `Download/GT-SHARIK` نفسه في تطبيق الملفات، لا قائمة التنزيلات.
- **المقاطع على الهاتف:** إن لم يستطع مشغّل المحادثة قراءة مقطع، يعمل بمشغّل التطبيق الذي يستعمل قدرات الهاتف نفسه، فيعمل كل ما يعمل على الهاتف دون تطبيق آخر. وتبقى صورة المقطع في المحادثة.
- **إصلاح التحديث على لينكس (deb):** كان التحديث يقطع مدير الحزم بعد 15 دقيقة. على جهاز بطيء ترك ذلك الحزمة نصف مثبّتة، ففشل كل تحديث بعده. صار التحديث ينتظر مدير الحزم مهما طال، ويكمل أولاً أي تثبيت سابق لم يكتمل. وإن فشل، يُظهر سبب الفشل كما قاله النظام.
- **شعار التطبيق عند فتحه:** يظهر كاملاً بحجم مناسب على لون التطبيق، دون إطار أو خلفية بيضاء.
- **قائمة المحادثات:** النقر على آخر رسالة في مجموعة يفتحها دائماً. كانت علامة «وصلت إلى بعض الأعضاء» تُظهر ملاحظة بدل أن تفتح المجموعة، وحُذفت تلك الملاحظة.

**English:** A camera button in the chat: tap for a photo, hold for a video, and the phone's recent photos and videos below the camera. A tap picks one; a long press starts choosing several, numbered; drag up for all of them; add a message with them. On Android, photos are read only with Android's permission, asked when the panel first opens. The File gallery (formerly "Files"): everything of the chats by kind, shown and played in the app; a long press shares an item or shows it in its chat; "Open folder" opens the folder itself. On the phone, a video the chat's player cannot read plays in the app's own player, using the phone's decoders. Linux (deb) updates no longer cut the package manager off after 15 minutes, finish an earlier install left half done, and show the system's reason when they fail. The app's logo shows whole when it opens. Tapping a group's last message in the list always opens the group.

## 2026-12-22 — 2.4.5: عزل الصوت الحقيقي، وصوت انتهاء المكالمة، وفحص أمني

- **عزل الصوت الحقيقي في المكالمات والرسائل الصوتية:** صار «عزل الصوت» يفصل صوتك عن الضوضاء في كل جزء من مئة من الثانية، فيزيلها من تحت كلامك أيضاً، لا بين الكلمات فقط. يعمل بـ RNNoise من مؤسسة Xiph، مبنياً من مصدره داخل المستودع، ويعمل على الجهاز نفسه.
  - **قيس على صوت حقيقي** تحته ضوضاء مروحة وشارع وطنين:
    - يزيل بين الكلمات 19 إلى 22 ديسيبل.
    - ويزيل الصفير والطنين من تحت الكلام.
    - ويبقى الصوت أقرب إلى الصوت النظيف مما كان قبل التنقية (تطابق 0.98 إلى 0.99 مقابل 0.95)، بمستواه نفسه وترددات عالية كما هي، ولا تُقطع الكلمات.
  - يأخذ نحو 2% من وقت المعالج، ويؤخر الصوت 31 جزءاً من الألف من الثانية.
  - يُبقي أي صوت بشري، فأصوات الناس حولك قد تُسمع.
  - على جهاز لا يدعم ما يحتاجه يرجع إلى التنقية السابقة.
  - مفتاح «تنقية الصوت» عند إيقافه يترك الصوت كما هو.
- **صوت انتهاء المكالمة:** نغمتان قصيرتان عند انتهاء مكالمة كانت متصلة، أو عند رفض مكالمتك أو عدم الرد عليها.
  - على الهاتف تُسمعان من حيث كانت المكالمة: سماعة الأذن أو مكبّر الصوت أو البلوتوث.
  - تُوقف من الإعدادات ← الأصوات.
- **فحص أمني** لطريقة عمل البرنامج وربط الأجهزة والكود، وأُصلح ما وُجد:
  - **المجموعات:**
    - لم يعد مسؤول المجموعة يستطيع حظر المالك أو مسؤول آخر.
    - ولا تجميد المجموعة برقم نسخة كبير جداً.
    - ولم تعد مجموعة لست فيها تضيف إلى جهات اتصالك أحداً.
    - ولا يضيفك من عرفته عبر مجموعة إلى مجموعة دون سؤالك.
  - **الحساب:** الجهاز الذي يُحذف من الحساب، لضياعه أو سرقته، لا يعود إليه ولو عُرفت كلمة المرور. ترفضه أجهزتك وجهات اتصالك.
  - **الرسائل:**
    - الرسالة التي تحذفها لا تعود إن أرسلها أحد من جديد أو حملها عضو آخر.
    - الاقتباس في الرد يُعرض من الرسالة نفسها لا كما كتبه المرسل، ولا يعرض صورة من محادثة أخرى.
    - ما يصل من جهاز مرتبط يُنظَّف كما يُنظَّف ما يصل من غيره.
  - **الروابط:** لا تُفتح بالنقر الأوسط دون السؤال.
  - **ويندوز:** أنواع ملفات أكثر تُعامل كبرامج خطرة.

**English:** Real voice isolation in calls and voice messages: RNNoise (Xiph, built from source in the repository) separates the voice from the noise every 10 ms, under the words too, not only between them. Measured on real speech with fan, street and hum noise: 19 to 22 dB removed between words, the hiss gone from under them, and the voice closer to the clean one than before (0.98 to 0.99 against 0.95), at the same level, with no words cut. It uses about 2% of a core and adds 31 ms. It falls back to the old cleaning where it cannot run. A call-end sound (two short notes), played on the phone where the call was heard, can be turned off. A security review of how the app works, of device linking and of the code, with every finding fixed: an admin can no longer ban the owner or another admin, or freeze a group with a huge version; a group you are not in adds no contacts; someone met in a group cannot put you in a group without asking; a device removed from an account can never come back on it, even with the password; a message you deleted does not come back; quotes are shown from the message itself; links do not open on a middle click without the question; more Windows file types are treated as risky.

## 2026-12-22 — 2.4.4: عدة صور في رسالة واحدة، والروابط، وسرعة الرسائل الصوتية، وهواتف لينكس

- **عدة صور ومقاطع في رسالة واحدة:** ما تختاره معاً من صور وفيديو (حتى 30) يصل في فقاعة واحدة، تظهر فيها أربع صور، وعلى الرابعة عدد الباقي.
  - الضغط على صورة يفتحها، وتنتقل بين الصور بالسهمين أو بالسحب، ويظهر رقم الصورة (مثلاً 2/5).
  - **«رد على هذه»** في العارض يرد على صورة أو مقطع بعينه.
  - **الضغط المطوّل** على الفقاعة يحدد الكل، ومنه «رد على الكل» أو إعادة التوجيه أو الحذف.
  - النسخ القديمة من «شارك» تعرض الصور نفسها كل واحدة وحدها.
- **الروابط في الرسائل** صارت قابلة للنقر. قبل فتحها يظهر تنبيه بأنها ستُفتح خارج «شارك» في المتصفح أو التطبيق المناسب، مع اسم الموقع الحقيقي وزر تأكيد.
  - لا تُفتح إلا روابط http وhttps، ولا يُعدّ رابطاً ما يحمل اسم مستخدم وكلمة مرور.
- **الرسائل الصوتية:**
  - **السرعة:** بعد بدء التشغيل يظهر زر ×1، وكل ضغطة تنقله إلى ×1.5 ثم ×2 ثم تعيده إلى ×1. تُحفظ السرعة لكل الرسائل، وتبقى عند الانتقال إلى سماعة الأذن.
  - **السحب على الموجات:** مرّر إصبعك على الموجات لتختار الموضع، وتظهر نقطة تتبع إصبعك. ولم يعد السحب عليها يُفعّل الرد بالسحب.
  - الضغط على موجات رسالة لم تُشغَّل بعد يشغّلها من ذلك الموضع.
- **شريط «لعبة جارية»** وزر «شاهد» كانا يخرجان عن حدود الشاشة والهاتف قائم. صارا داخلها.
- **الأذونات (أندرويد):** شاشة واحدة تعرض كل أذونات «شارك» وسبب كل منها وحالتها، وزر **«اسمح بها كلها»**.
  - يطلب أندرويد الميكروفون والكاميرا والإشعارات والأجهزة القريبة في نافذة واحدة، ثم تُفتح صفحات الإعدادات الأخرى واحدة بعد الأخرى.
  - تصل إليها من شريط الأذونات الناقصة، ومن الجولة التعريفية.
- **ويندوز:** صار المثبّت متاحاً بصيغتين، **exe** و**msi**. كلاهما يثبّت البرنامج لك وحدك دون صلاحيات المدير، ويحدّث نفسه من ملفات نوعه. ويمكن تثبيت msi بأمر صامت (`msiexec /i … /qn`) أو بأدوات الإدارة.
- **الأرقام:** الأرقام 0-9 وحدها في كل مكان، ومنه عناوين الجولة التعريفية والتواريخ والأوقات والأحجام، مهما كانت لغة الجهاز.
- **هواتف لينكس وأجهزة ARM:**
  - حزم deb وrpm وAppImage لمعالج ARM64 (Mobian وPureOS وغيرهما).
  - حزمة **Flatpak** لمعالجي x86-64 وARM64، تعمل على postmarketOS أيضاً.
  - تظهر لوحة المفاتيح على الشاشة في حقول الكتابة على Phosh وPlasma Mobile.
  - كل نسخة تحدّث نفسها من ملفات معالجها فقط.

**English:** Several photos and videos chosen together arrive as one message (an album of up to 30): four tiles with "+N", a tap opens one, arrows or a swipe go through them, "Reply to this one" answers a single item, a long press picks the whole album to reply to all, forward or delete (older versions show them one by one). Links in messages can be tapped, after a note that they open outside Sharik, showing the real site (http and https only). Voice messages: a speed button (×1, ×1.5, ×2) once playing, kept for all and at the earpiece; a finger drawn along the waves moves in it; a tap on the waves of one never played starts it there. The "game going on" bar no longer leaves the screen on an upright phone. Android: one screen with every permission, what it is for and whether it is given, and "Allow them all". Windows: an .msi installer beside the .exe (per user, no administrator; each updates itself from files of its own kind). Western digits (0-9) only, everywhere. Linux phones and ARM boards: ARM64 deb, rpm and AppImage, a Flatpak for x86-64 and ARM64 (postmarketOS too), and the on-screen keyboard on Phosh and Plasma Mobile.

## 2026-12-22 — 2.4.3: الملف المرسل يبقى قابلاً للتشغيل، ونسخة ويندوز

- **الملف الذي ترسله** (فيديو أو صوت أو أي ملف): كان البرنامج يحتفظ به في الذاكرة حتى ينتهي إرساله فقط، فلا يعود يُشغَّل عندك بعد ذلك أو بعد إعادة فتح البرنامج («لا يمكن تشغيله هنا»).
  - **الآن:** تُحفظ نسخة منه في مجلد البرنامج (التنزيلات/GT-SHARIK)، فيبقى تشغيله في المحادثة ممكناً، ومعه «افتحه في مشغّل آخر» و«أظهره في مجلده».
  - إن لم تكفِ المساحة يُرسل الملف كالعادة بلا نسخة.
  - الملفات المرسلة قبل هذا الإصدار لا نسخة لها.
- **نسخة ويندوز** (10 و11، 64 بت)، بنسختيها المحلية والشاملة:
  - مثبّت للمستخدم وحده، لا يطلب صلاحيات المدير، مع اختصار في قائمة ابدأ وسطح المكتب.
  - التشغيل مع الحاسوب من إعدادات البرنامج، والتحديث الذاتي بعد التحقق من بصمة الملف.
  - الملفات المستلمة تحمل علامة «من مصدر خارجي» فيحذّرك ويندوز قبل تشغيل أي برنامج منها، والبرامج والسكربتات المستلمة تُعرض في مجلدها ولا تُشغَّل.
  - عند أول تشغيل يسألك جدار الحماية: اسمح لشارك على **الشبكات الخاصة** ليجد أجهزة البيت.
  - المثبّت غير موقّع بشهادة تجارية، فقد يظهر تنبيه SmartScreen: «مزيد من المعلومات» ثم «تشغيل على أي حال».

**English:** A file you send (video, sound, any file) is now also kept in the app's folder (Downloads/GT-SHARIK), so it still plays in the chat after it went and after a restart, with "another player" and "show in its folder"; no room: it is sent as before, without a copy. Files sent before this version have none. **Windows** (10 and 11, 64-bit), both editions: a per-user installer (no administrator), start with Windows, self-update checked against the release's SHA-256 sums; received files carry the "mark of the web" and programs or scripts received are only shown in their folder. On first start, allow Sharik on private networks in the firewall prompt. The installer is not signed with a commercial certificate, so SmartScreen may warn: "More info", then "Run anyway".

## 2026-12-22 — 2.4.2: رسائل المجموعة لكل الأعضاء، وطلب تواصل خاص، واللعب في فريق

- **عضو لا يصله جهازك مباشرة:**
  - **الخلل:** كانت رسائلك إليه تبقى على الساعة، لأن جهازك لا يعرف عنوانه على الإنترنت.
  - **الآن:** تُحمل إليه رسائل المجموعة عبر عضو آخر يصل إلى كليكما، موقّعة بمفتاحك فلا يستطيع العضو الحامل تغييرها ولا اختلاق رسالة باسمك.
  - **إشعارات الاستلام والقراءة** تعود بالطريق نفسه.
  - **علامة جديدة:** علامة واحدة تعني «وصلت إلى بعض الأعضاء»، والضغط عليها يذكر من لم تصله بعد.
- **طلب تواصل خاص:** زر «تواصل خاص» بجانب عضو تعرّفت عليه في المجموعة فقط.
  - يتطلب موافقة الطرفين.
  - رمز أمان يراه كلاكما نفسه، للمقارنة.
  - يتبادل الجهازان عنوانيهما على الإنترنت بعد الموافقة فقط.
- **ألعاب المجموعة:**
  - **ألعاب الجميع:** عند الحجز تختار «انضم لاعباً إضافياً» أو «مكان الخاسر».
  - **ألعاب الاثنين** تبقى لاثنين، ويمكن فيها **اللعب في فريق**: يتناوب أعضاؤه على أدواره، ولا يتعطل اللعب إن تأخر أحدهم.
  - **منشئ المجموعة** يستطيع إيقاف اللعب في فريق.
- **الرسالة الصوتية الصامتة:** كانت أحياناً لا تعمل عند الضغط عليها حتى ترفع الهاتف إلى أذنك. صارت تعمل على المكبّر دائماً، وتنتقل إلى سماعة الأذن فقط حين يقول الحساس إن الهاتف عند الأذن.
- أُزيلت عبارة «كما في GT-BMS» من شاشة العمل في الخلفية.

**English:** Group messages now reach a member this device cannot reach itself (met only through the group), carried by another member who reaches both, signed by the sender so the carrier can neither change them nor make one up; receipts come back the same way, and a single tick means "reached some". Ask a member met in a group to talk privately: both must accept, both see the same safety code, and internet addresses are exchanged only then. Group games: in games for many, book as one more player or for the loser's place; games for two stay two seats and can be played in teams (the group's owner can turn teams off). A voice message no longer stays silent on tap until the phone is raised.

## 2026-12-21 — 2.4.1: مشغّل فيديو أوضح، وسماعة الأذن للرسائل الصوتية

- **الفيديو في المحادثة:**
  - تظهر صورة من المقطع قبل تشغيله، بدل الصورة الرمادية.
  - أزرار خاصة بالبرنامج، واحدة على الحاسوب والهاتف: تشغيل وإيقاف، والوقت، والتقديم.
  - زر الصوت يُظهر شريطاً لمستوى الصوت، وتحته زر الكتم.
  - زر «تكبير» يملأ الشاشة، ويمكن تدوير الهاتف. والرجوع أو زر «تصغير» يعيدك.
- **العنوان الطويل** لملف الفيديو أو الصوت أو أي ملف يتحرك ببطء ليظهر كاملاً. ويبقى ثابتاً لمن طلب في نظامه تقليل الحركة.
- **سماعة الأذن (الهاتف):** عند رفع الهاتف إلى الأذن أثناء رسالة صوتية أو ملف صوتي، ينتقل الصوت إلى سماعة الأذن وتنطفئ الشاشة، ويعيد ثانية ونصفاً كي لا تفوتك كلمات.
  - إبعاده عن الأذن يوقفه مؤقتاً، وإعادته تكمل التشغيل وحدها.
  - الضغط على «تشغيل» يعيده إلى المكبّر من حيث وصل.
  - الرسالة الصوتية التالية تتوالى عند الأذن أيضاً.
  - لا يحدث ذلك مع سماعة رأس أو بلوتوث، ولا أثناء مكالمة، ولا على جهاز بلا سماعة أذن أو بلا حساس قرب.

**English:** Videos show a picture of themselves before they play, and have the app's own buttons: play, time, position, a sound level that slides up from its button with mute below it, and Enlarge to the whole screen (the phone may turn). Long file names move slowly to show the whole name (still for those who ask their system for less motion). On a phone, raising it to the ear during a voice message or a sound file moves the sound to the earpiece and turns the screen off; away from the ear it pauses, back to the ear it goes on; Play takes it back to the speaker. Not with a headset, during a call, or without an earpiece or proximity sensor.

## 2026-12-21 — 2.4.0: المكالمة الجماعية كما ينبغي، ومشاهدة الألعاب وحجز الدور، وصورة المجموعة، ومشغّل للفيديو والصوت

- **المكالمة الجماعية:**
  - تختار من تتصل بهم، أو الجميع.
  - يرى باقي الأعضاء أن مكالمة جارية ومن فيها، ويطلبون الانضمام. يوافق عليهم أي مشارك، أو المالك والمشرفون فقط، حسب ما يختاره المالك.
  - إن ألغى المتصل قبل أن يرد أحد يتوقف الرنين عند الجميع فوراً، وكان يستمر 45 ثانية.
  - تبقى المكالمة ما دام فيها اثنان، ولو خرج من بدأها.
- **مكالمة فيديو جماعية** بزر خاص في رأس المجموعة.
- **ألعاب المجموعة:**
  - من يقبل الدعوة بعد بدء اللعب يُخبَر بمن يلعب ويشاهد اللعبة مباشرة، وكان يبقى «في انتظار الموافقة».
  - يرى باقي الأعضاء اللعبة الجارية في المحادثة ويشاهدونها.
  - زر «احجز دورك» يضعك في الدور فتلعب الجولة التالية ضد الفائز، بترتيب الطلبات. ويمكنك إلغاء الحجز.
  - خروج المضيف لا ينهي اللعبة: يستضيفها اللاعب التالي.
- **صورة المجموعة والقناة:** شعار جاهز من 12، أو صورة يرفعها المالك أو المشرف، مع علامة تميّزها عن جهة الاتصال.
- **الفيديو والملفات الصوتية** تعمل داخل البرنامج في كل المحادثات:
  - للفيديو أدوات تشغيل وإيقاف وتقديم وصوت.
  - الملف الصوتي يظهر بشكل غير الرسالة الصوتية.
  - تبقى أزرار «افتحه في مشغّل آخر» و«أظهره في مجلده»، والصيغة غير المدعومة تُفتح في مشغّل خارجي.
- **فتح الملفات المستلمة بتطبيقات النظام:** أي صيغة (PDF وغيرها) تُفتح بالتطبيق المناسب، مع قائمة اختيار حين يدعمها أكثر من تطبيق.
  - ملف التثبيت (apk وdeb وrpm) يُفتح بعد تأكيد منك، وتسأل أداة التثبيت في النظام مرة أخرى.
  - ما قد يشغّل برامج بنفسه (السكربتات والبرامج) يُعرض في مجلده فقط، حمايةً لجهازك.
- **قفل التطبيق:** تختار ما يحميه القفل، كلاً على حدة: فتح التطبيق، والإعدادات، وعمليات الحذف.
- **الدليل والخطوات:** ثلاث طرق للربط بعناوين وشرح: الربط المحلي، والربط عن بعد، وربط حسابك بجهاز آخر لك.
- **إصلاح:** الصورة أو الرسالة الصوتية التي تصل إلى المحادثة المفتوحة كانت تبقى «غير مقروءة».

**English:** Group calls: pick whom to ring; the other members see the call going on and who is in it, and ask to join (let in by anyone in the call, or only the owner and admins: the owner chooses); hanging up before anyone answers stops the ringing for everyone at once; the call goes on while two are in it, whoever started it. Group video calls. Group games: a member who accepts late, or anyone in the group, watches the game live; "Book your turn" plays the next round against the winner, in the order asked; when the host leaves, the next player hosts. A picture for groups and channels (12 emblems or a photo by the owner or an admin), always marked as a group. Videos and sound files play inside the app in every chat, with "open in another player" and "show in folder"; received files of any format open in the system's app for them, with a choice when several can (install packages after a yes; scripts and programs are only shown in their folder). The app lock guards opening the app, the settings and deleting, each on its own. The guide shows three ways to connect: local pairing, remote pairing, and linking your account to another device. Fixed: a photo or voice message arriving in the open chat stayed unread.

## 2026-12-20 — 2.3.0: الرسائل الصوتية تتوالى وحدها

- **الانتقال التلقائي:** عند انتهاء رسالة صوتية تعمل الرسالة الصوتية التي تليها في المحادثة. مفعّل من البداية، ويُلغى من الإعدادات ← الرنات والتنبيهات، أو بالضغط المطول على زر التسجيل. ويعمل على الرسائل الواردة داخل اللعبة أيضاً.
- **لا يتوالى** بعد مغادرة المحادثة، ولا أثناء تسجيل أو مكالمة، ولا خلف قفل البرنامج.
- **زر التشغيل يبقى صحيحاً:** كان وصول تفاعل أو العودة إلى المحادثة يعيد الزر إلى «تشغيل» والصوت مستمر بلا طريقة لإيقافه. أُصلح.
- **بدء تسجيل أو مكالمة** يوقف الرسالة الصوتية التي تستمع إليها، وكان صوتها يدخل في التسجيل.

**English:** When a voice message ends, the next one in the chat plays by itself (on by default; Settings, or hold the record button). It does not go on after you leave the chat, during a call or a recording, or behind the app lock. The play button stays right when a message is drawn again, and starting a recording or a call pauses what you are hearing.

## 2026-12-19 — 2.2.0: حذف مؤكد لا يعود، ومعاينة الرسالة الصوتية قبل إرسالها

- **حذف جهة الاتصال يتم فعلاً، ويُتحقق منه:** لا تظهر رسالة الحذف إلا بعد التأكد من أنه لم يبق شيء. وإن أُغلق البرنامج في منتصفه أكمله عند التشغيل التالي.
- **ملفات كانت تبقى:** مسح المحادثة أو حذف جهة الاتصال أو المجموعة كان يُبقي صورها ورسائلها الصوتية في تخزين «شارك». أصبحت تُحذف معها، ويُنظَّف ما تركته الإصدارات السابقة عند أول تشغيل.
- **الأجهزة المرتبطة:** جهازك المرتبط الذي كان مغلقاً وقت الحذف كان يعيد جهة الاتصال أو المجموعة. أصبح يحذفها هو أيضاً حين يعود، ولو كان على إصدار أقدم.
- **مجموعة مشتركة:** من تحذفه وبينكما مجموعة يبقى عضواً فيها، ولا يستطيع مراسلتك خارجها. تخبرك رسالة التأكيد بذلك.
- **تأكيد قبل كل حذف:** أضيف إلى سلة المهملات أثناء التسجيل الصوتي (وينتظر التسجيل جوابك)، وإزالة صورتك من الخلفية، وإزالة خلفيات الدردشات، وإيقاف الأجهزة المرتبطة.
- **معاينة الرسالة الصوتية:** أوقف «الإرسال المباشر بعد التسجيل» لتستمع إلى رسالتك أولاً، ثم ترسلها أو تحذفها. تبقى محفوظة إن أغلقت البرنامج، وتعمل في محادثة اللعبة أيضاً.
- **الضغط المطول على زر التسجيل** يفتح لوحة فيها مفتاحا تشغيل وإيقاف واضحان: تنقية الصوت، والإرسال المباشر. وهما في الإعدادات ← الرنات والتنبيهات أيضاً.
- **القنوات على الأجهزة المرتبطة:** كان تعديل القناة يجعلها تظهر كمجموعة على جهازك المرتبط. أُصلح.

**English:** Removing a contact is checked before Sharik says it is done, and finished at the next start if the app was closed half way. Photos and voice messages kept in the app now go with a cleared chat or a removed contact or group (older versions left them in storage; they are cleaned up at the first start). A linked device that was off no longer brings a removed contact or group back. Someone you remove who shares a group with you stays a member there only. Every deletion is asked first, a recording in progress included. Voice messages can be heard before they are sent: turn off “Send directly after recording”, in Settings or by holding the record button, which now opens a panel with clear on/off switches. Channels stay channels on linked devices.

## 2026-12-19 — 2.1.2: مفتاح جديد لا يقطع أحداً، وتنقية الرسائل الصوتية، وعلاج الصدى ومخرج صوت المكالمة

- **تبدّل الشبكة على الهاتف (الشاملة):** أصبح «شارك» يلاحظ بنفسه الانتقال بين الوايفاي وبيانات الجوال وعودة الشبكة، فيتصل بجهات الاتصال فوراً بدل انتظار الدورة التالية، ويجدد الاستماع عبر الإنترنت بالمفتاح نفسه إن لم يبق رابط يعمل. والرابط أو المكالمة التي ما زالت تعمل لا تُقطع.
- **رسالة أُرسلت لحظة انقطاع الاتصال لا تضيع:** كانت تبقى «مرسلة» ولا تصل. أصبحت تُرسل من جديد عند أول اتصال، وتظهر عند الطرف الآخر مرة واحدة.
- **نافذة المكالمة الواردة على الحاسوب** تظهر الآن أيضاً حيث لا يعمل التسريع الرسومي. والجهاز الذي يتسلّم الحساب بدل جهاز ضائع يتصل بجهات الاتصال فوراً، لا بعد عشر دقائق.
- **بعد إضافة جهة اتصال مباشرة:** كان الجهاز الذي يؤكد الرمز أخيراً قد يفقد أول ما يرسله الآخر، ومنه مفتاحه على الإنترنت أو أول رسالة، إلى الاتصال التالي. لم يعد يضيع شيء.
- **«مفتاح جديد» لا يقطع أحداً (الشاملة):** كان تغيير المفتاح، ولو بالخطأ، يقطع التواصل عن بعد مع الجميع. أصبح المفتاح السابق يبقى يعمل لجهات اتصالك وحدها حتى يصل إليها الجديد تلقائياً عند أول اتصال، ولو كانت غائبة أو على إصدار أقدم، ثم يتوقف وحده. وإيقاف «السماح بالتواصل عبر الإنترنت» لم يعد يجعلها تنسى مفتاحك.
- **صوت المكالمة يخرج من المكبّر والمكبّر غير مفعّل:** محرك الويب يختار المكبّر بنفسه حين يفتح الميكروفون. أصبح التطبيق يراقب المخرج طوال المكالمة ويعيده إلى اختيارك.
- **الأمان:** تُمحى قائمة المسموح لهم فور التبديل بين حسابين على الهاتف، وتُمحى مفاتيح الحساب على الإنترنت حين يغادر الجهاز، ولا يستطيع جهاز واحد شغل كل الوصلات، ويُترك الميكروفون ووضع المكالمة إن أعيد تشغيل الصفحة أثناء مكالمة. وحُدّث محرك Electron إلى 45.8.2.
- **المجموعات:** في اللحظة الأولى من كل اتصال جديد كان يمكن لجهة اتصال أن تضيفك إلى مجموعة دون موافقتك. لم يعد ذلك ممكناً.
- **تنقية الرسائل الصوتية:** صار لها خيار مستقل عن المكالمات، مفعّل من البداية. تلغيه أو تعيده بالضغط المطول على زر التسجيل، أو من الإعدادات ← الرنات والتنبيهات. وتنخفض ضوضاء المكان بين الكلمات دون أن يُقطع أول الكلمة، وعند الإلغاء يُسجَّل الصوت كما هو.
- **الألعاب أمام الحاسوب:** الاستسلام أثناء تفكير الحاسوب كان يغلق اللعبة. أصبح ينهي الجولة فقط، ويمكنك بدء جولة أخرى.
- **الصدى:**
  - إيقاف «تنقية الصوت» كان يوقف معها إلغاء الصدى، فيسمع الطرف الآخر صوته. أصبح إلغاء الصدى يعمل دائماً.
  - «عزل الصوت» كان يرفع ما يتبقى من الصدى بنحو 10 ديسيبل. أزيل هذا الرفع.
  - في المكالمات عبر الإنترنت والبلوتوث حارس ثانٍ يتعرّف على صدى الطرف الآخر ويخفضه، ويدع صوت من يتكلم يمر.

**English:** A new key no longer cuts anyone off: the previous one keeps answering for your contacts alone until each has learnt the new one by itself. Voice messages have a clean-up of their own, on from the start; hold the record button, or open Settings → Sounds, to turn it off. Calls: the echo canceller stays on when the voice clean-up is off, voice isolation no longer amplifies the echo that is left, relayed calls have a second echo guard, and Sharik puts the voice back on the earpiece when the web engine moves it to the loudspeaker. Android calls contacts again as soon as the network changes or returns. Nothing is lost any more when the link drops while a message is sent, or in the first moments after adding a contact. Also: a contact can no longer add you to a group without your consent in the first moment of a link, the ringing window on the computer shows without graphics acceleration, and giving up while the computer thinks no longer closes the game.

## 2026-12-13 — 2.1.1: الجهاز المرتبط يصل جهات الاتصال البعيدة، والربط برمز QR، وزر تنقية الصوت في المكالمة

- **الجهاز المرتبط يرى جهات الاتصال البعيدة ويتصل بها مباشرة:** كان الهاتف المرتبط بحساب الحاسوب يُظهر جهة اتصال بعيدة «غير متصل» دائماً، ما لم يلتقِ الجهازان في شبكة البيت مرة. فجهة الاتصال لم تكن تعرف مفتاح الهاتف على الإنترنت، وكانت رسائل الهاتف تخرج عبر الحاسوب. أصبح جهازك يبلغ جهات اتصالك مفاتيح أجهزتك الأخرى عبر القناة المشفّرة، فيتصل بها الهاتف مباشرة حتى والحاسوب مطفأ. لا يُقبل المفتاح إلا لجهاز في قائمة أجهزتك الموقّعة.
- **الربط برمز QR**، لكل أنواع الأجهزة:
  - الجهاز الجديد له كاميرا: «امسح رمز QR» الظاهر على جهازك الأول، ثم وافق على اسمه هناك. لا أرقام تطابقها.
  - الجهاز الجديد بلا كاميرا (حاسوب مكتبي): «اعرض رمز هذا الجهاز»، ويمسحه هاتفك من «ربط جهاز جديد» ← «امسح رمز الجهاز الجديد»، ثم تضغط «انضمام» على الحاسوب.
  - زر المسح لا يظهر إلا على جهاز له كاميرا. وإن رُفض إذن الكاميرا ترجع الصفحة إلى الطرق الأخرى.
  - لا كاميرا على الجهازين: الاختيار من القائمة في البيت، أو المفتاح عن بعد، ثم مطابقة الأرقام الستة كما كان. وأصبح بجانب المفتاح زر «نسخ المفتاح»، وعلى الهاتف «مشاركة المفتاح» لإرساله بأي تطبيق.
  - الرمز صالح لربط جهاز واحد خلال عشر دقائق. والرمز المرفوض يسقط ولا يُقبل مرة ثانية.
- **مفتاح «تنقية الصوت» في شاشة المكالمة**، الفردية والجماعية: يوقفها أو يعيدها أثناء المكالمة دون قطعها، ويبقى الكتم كما هو.

يحتاج وصول الجهاز المرتبط إلى أن تحدّث جهة الاتصال إلى 2.1.1 أيضاً.

**English:** A linked device now reaches far-away contacts directly: your devices tell your contacts (over the encrypted channel) the internet keys of your other devices, accepted only for devices on your signed list, so a phone linked while a contact is abroad shows them online and talks to them even with the computer off. Linking by QR code for every kind of device: a new device with a camera scans the first one's code; one without a camera shows its own code for the phone to scan; the scanned side only approves by name (no digits). The scan button shows only where there is a camera; with no camera on either side the list or key with the six digits stays, now with copy/share buttons for the key. A voice clean-up switch on the call screens.

## 2026-12-12 — 2.1.0: المجموعات بالدعوة، والقنوات، وربط حساب آخر كحساب ثانٍ

- **المجموعات بالدعوة:** من تختاره لمجموعة يصله طلب يقبله أو يرفضه، ولا يكون فيها ولا تظهر بياناته لأعضائها حتى يقبل. تظهر الدعوات في شريط أعلى القائمة وفي إشعار. وفي معلومات المجموعة قائمة «بانتظار الموافقة» مع إلغاء الدعوة.
- **القنوات:** زر المجموعات يعرض الآن «مجموعة جديدة» و«قناة جديدة».
  - ينشر في القناة المالك والمشرفون الذين يعيّنهم فقط، والآخرون يتابعون: يقرؤون، وتصلهم الإشعارات، ويتفاعلون بالرموز على المنشور نفسه.
  - لا يرى المتابع أي متابع آخر ولا من تفاعل، بل العدد فقط. ويرى المالك والمشرفون المتابعين ومن تفاعل.
  - أسفل القناة عند المتابع: عدد المتابعين، وكتم الإشعارات، وإلغاء المتابعة.
- **كتم الإشعارات** لأي مجموعة أو قناة من معلوماتها.
- **ربط حساب من جهاز آخر على جهاز فيه جهات اتصال:** كان زر الربط معطلاً بلا مخرج. أصبح تحته «ربط حسابي من جهاز آخر كحساب ثانٍ هنا»: يُضاف حساب ويُفتح الربط مباشرة، ويبقى حساب الجهاز كما هو.
- **الدليل** إذا فُتح من الإعدادات يرجع إليها بزر الرجوع.

الدعوات والقنوات تحتاج 2.1 على الأجهزة المعنية؛ وجهة اتصال على إصدار أقدم تصلها الدعوة بعد أن تحدّث.

**English:** Groups by invitation: those chosen get a request and are in the group, with their details shared, only once they accept. Channels: only the owner and the admins post; followers read, get notifications, react with emojis, can mute or unfollow, and see only how many follow and how many reacted; the owner and admins see who. Mute notifications of any group or channel. A device with contacts can now link an account from another device as a second account. The guide opened from the settings goes back to them.

## 2026-12-12 — 2.0.0: تعدد الحسابات، وتعديل الرسائل، وعزل الصوت، ودليل للبداية

### حسابات ورسائل
- **أكثر من حساب على جهاز واحد:** حتى خمسة حسابات، لكلٍّ هويته وجهات اتصاله ومحادثاته وقفله، ولا يرى أحدها شيئاً من الآخر.
  - تبدّل بينها من السهم بجانب اسمك، أو من الإعدادات ← الحسابات. كل حساب يطلب كلمة مروره أو نقشه عند فتحه.
  - في الحساب الجديد زر «لديّ حساب على جهاز آخر: اربطه هنا»: تصل محادثات هاتفك إلى الحاسوب دون أن تخرج من حساب الحاسوب.
  - نقل الحساب إلى جهاز آخر: اربط الجهاز الجديد من «الأجهزة المرتبطة»، ثم احذف الحساب من القديم إن أردت.
  - الحساب المفتوح وحده يكون متصلاً؛ ما يُرسل إلى غيره يصله عند فتحه.
- **تعديل الرسالة:** «تعديل الرسالة» في قائمة رسالتك النصية خلال يوم من إرسالها. تظهر «معدّلة» عند الطرفين، ويصل التعديل إلى الغائب عند عودته. لا يقبل أي جهاز تعديلاً من غير صاحب الرسالة.
- **الرموز التعبيرية بطريقتين:** الزر بجانب الحقل يرسل الرمز فوراً، والزر داخل الحقل يضيفه إلى النص. وتُغلق اللوحة بالنقر خارجها.
- **الصور:** فقاعة الصورة بعرض الصورة. والعارض على الحاسوب يفتح الصورة كاملة، وعجلة الفأرة تكبّر، والسحب يتنقل. وسحب صورة في المحادثة بالفأرة لم يعد يعيد إرسالها: يميناً للرد، ويساراً للمشاركة.
- **دليل البداية:** بعد التثبيت الأول يعرض «شارك» الخطوات واحدة واحدة: طريقة الاتصال (الشبكة المحلية، أو الإنترنت أيضاً في الشاملة مع الخطوة التالية)، والأذونات، وإضافة أول جهة اتصال، والقفل. تجده متى شئت في الإعدادات ← الدليل والخطوات.

### مكالمات وصوت
- **عزل الصوت:** إزالة الضوضاء في المكالمات والرسائل الصوتية، مفعّلة افتراضياً بأقوى درجاتها، ويمكن تخفيفها أو إيقافها من الإعدادات ← الأصوات.
- **الميكروفون على الحاسوب:** قائمة لاختيار الميكروفون وزر لتجربته بمؤشر للصوت. وإن لم يوجد إلا صوت الحاسوب نفسه (لا ميكروفون حقيقي) يقول «شارك» ذلك بوضوح.
- **نغمة الانتظار:** يسمع المتصل رنيناً ما دام الطرف الآخر يرنّ.
- **نافذة المكالمة الواردة على الحاسوب:** إن لم يكن «شارك» في الواجهة تظهر نافذة صغيرة فوق النوافذ كلها: من يتصل، والرد، والرفض، وإسكات الرنين.
- **المكالمة والتطبيق في الخلفية (أندرويد):** يبقى الصوت في الاتجاهين وأنت في تطبيقات أخرى، وتبقى المكالمة الجارية في الإشعارات بمدتها وزري الإنهاء والكتم.
- **شريط المكالمة أثناء اللعب:** يُسحب من مقبضه إلى أي مكان، ويُصغَّر إلى زر دائري، ويبقى مكانه محفوظاً.

### ألعاب
- **البلياردو، الكرة السوداء الأخيرة:** خيار قبل اللعب. الافتراضي أنها تفوز في أي جيب، أو «في الجيب المسمّى فقط». وتحت كل خطأ رابط إلى القانون الرسمي.
- **الدردشة بجانب اللعبة على الحاسوب** عند تكبير نافذة اللعب، كما في الهاتف.
- **آخر حركة تومض** في المربعات والدامة والشطرنج وغيرها، ليعرف المنافس ما لُعب.

### الاتصال والقفل
- **استقرار الشبكة:** سطر ثالث في نافذة حالة الاتصال بجانب الإشارة والسرعة، من تذبذب زمن الرد والانقطاعات.
- **البصمة في شاشة القفل (أندرويد):** بصمة تومض أسفل الشاشة بدل نافذة النظام التي كانت تغطي النقش؛ ضع إصبعك، أو ارسم النقش، أو اكتب كلمة المرور، دون نقرة زائدة. في الهواتف التي حسّاسها تحت الشاشة تلزم نقرة على البصمة.

**English:** Several accounts on one device, each with its own lock, switched from beside your name; a new account can be linked to your account on another device. Edit a sent text within a day. Emojis: the button beside the box sends at once, the one inside it adds to the text. Voice isolation (noise removal) in calls and voice notes, on by default; pick and test the microphone on a computer. The caller hears a ringback tone; an incoming call on a computer shows a small window over the others; on Android a call goes on with the app in the background and stays in the notifications. Billiards: the last black wins in any pocket unless “called pocket only” is chosen, with a link to the official rules under each foul. Side chat beside a maximized game on a computer; the last move blinks. Network stability in the connection window. A blinking fingerprint on the lock screen instead of the system dialog. A guide after the first install, also in the settings.

## 2026-12-11 — 1.10.1: الرموز والخيارات تظهر فور تحديد الرسالة

- **الضغط المطول على رسالة** يُظهر بجانبها مباشرة صف الرموز التعبيرية ومعه الخيارات: رد، ونسخ، وإعادة توجيه، ومشاركة، وحذف. لم يعد يلزم النقر على النقاط الثلاث. كان صف الرموز في 1.10.0 يختفي فور ظهوره في المحادثات الطويلة.
- **تحديد أكثر من رسالة** يُخفي الرموز والقائمة، ويُبقي في الشريط ما يسري على الجميع: إعادة التوجيه، والمشاركة، والحذف.
- زر الرجوع يُغلق القائمة أولاً، ثم يُنهي التحديد.

**English:** A long press on a message now shows the emojis and all its options beside it at once, with no need for the three dots; in 1.10.0 the emoji row vanished at once in long chats. Picking more than one message hides them and leaves what applies to all: forward, share and delete.

## 2026-12-11 — 1.10.0: التفاعل مع الرسائل، وخلفيات الدردشة، ونافذة لعب متحركة، وتثبيت الدردشات

- **التفاعل مع الرسالة:** ضغطة مطولة على الرسالة في الهاتف، أو نقرة يمنى على الحاسوب، تُظهر صف الرموز 👍 ❤️ 😂 😮 😢 🙏 وزر + لبقية الرموز. يظهر تفاعلك تحت الرسالة عند الطرفين، وفي المجموعات أيضاً.
  - لكل شخص تفاعل واحد على الرسالة، يبدّله أو يسحبه متى شاء. النقر على التفاعل يُظهر أصحابه.
  - التفاعل مع رسالة جهاز غائب ينتظر ويصل عند عودته. ومن لم يحدّث «شارك» يراه بعد تحديثه.
- **خلفيات الدردشة:** في الإعدادات ← المظهر ثلاث عشرة خلفية جاهزة من رسم المشروع، منها الأعماق والمدينة العتيقة والكثبان والزليج. لكل منها لون للوضع الداكن وآخر للفاتح، ورسومها خافتة لا تزاحم الكلام.
  - يمكن اختيار صورة من معرض الهاتف أو من الحاسوب.
  - لكل دردشة أن تكون لها خلفيتها، من صفحة جهة الاتصال أو المجموعة.
  - تعتيم الخلفية وتغبيشها بالنسبة التي تريد.
  - الخلفيات تبقى على جهازك ولا يعلم بها الطرف الآخر.
- **نافذة اللعب:** تُحرَّك من شريطها العلوي، ويتغير حجمها من حوافها وزواياها، وتملأ النافذة كلها بزر. تبقى الدردشة بجانبها صالحة للكتابة أثناء اللعب. على الهاتف تبدأ اللعبة بملء الشاشة، وزر النافذة الصغيرة يجعلها تطفو فوق الدردشة. يُحفظ المكان والحجم.
- **تثبيت الدردشات:** ضغطة مطولة على الدردشة (أو نقرة يمنى) ثم «تثبيت في الأعلى»، أو من صفحة جهة الاتصال. رتّب المثبتة بالضغط المطول ثم السحب، وعلى الحاسوب بالسحب مباشرة. الرسالة الجديدة ترفع صاحبها إلى ما تحت المثبتة.
- **رموز الاتصال:** صارت كما في شريط الهاتف: الأعمدة المتدرجة لبيانات الجوال، والنقطة بأقواسها للواي فاي. وكلمة الجودة («ممتاز»، «ضعيف») تأخذ الآن بالأضعف من قوة الإشارة وسرعة رد الإنترنت، فلا تظهر «ممتاز» وأنت بعيد عن الموجّه.

**English:** React to a message with an emoji (long press on a phone, right click on a computer), in chats and groups. Chat wallpapers: thirteen ready ones drawn by the project for the dark and light looks, or a photo of yours, for all the chats or one chat, with as much darkening and blur as you like; they stay on your device. The game window now moves, changes size and fills the window, so you can chat while playing; on a phone it can float over the chat. Pin chats to the top and drag them into order; new messages rise only up to the pinned ones. Connection icons now match the phone's own: bars for mobile data, waves for Wi-Fi, and the quality word follows the weaker of signal and internet speed.

## 2026-12-10 — 1.9.2: زر الرجوع خطوة خطوة، وخانة المفتاح كاملة

- **زر الرجوع (أندرويد):** يعود خطوة واحدة في كل مرة حتى الصفحة الرئيسية. هناك تظهر «انقر مجدداً للخروج»، والنقرة الثانية خلال ثانيتين ونصف تخرج. تبقى الرسائل والمكالمات تصل بعد الخروج.
  - النافذة المفتوحة من قسم في الإعدادات تعود إلى قسمها، وكانت تُغلق الإعدادات كلها.
  - لوحة الرموز التعبيرية تُغلق قبل المحادثة، ونص البحث يُمحى قبل الخروج.
  - أثناء المكالمة يصغّر شاشتها، ولم يعد يغلق المحادثة المخفية خلفها. والمكالمة الواردة تبقى حتى ترد أو ترفض.
- **إضافة جهاز بمفتاحه (الشاملة):** خانة المفتاح بعرض النافذة وتُظهر المفتاح كاملاً، وزرا «لصق» و«أضف» تحتها. كانت الأزرار تضيّقها على الهاتف حتى لا يُقرأ ما فيها. ومثلها الخانة في «الأجهزة المرتبطة».

**English:** Android's Back key goes one step back at a time up to the main page, where it says “Press again to exit”; a second press leaves, and messages and calls still arrive. During a call it makes the call small. The field for another device's key (Global edition) is now as wide as the window and shows the whole key, with its buttons under it.

## 2026-12-10 — 1.9.1: القفل بالنقش، والبصمة تعيّن قفلاً جديداً لمن نسيه

- **القفل بالنقش:** بديل لكلمة المرور على الهاتف والحاسوب. صِل 4 نقاط على الأقل، مرتين للتأكيد. يمكن التبديل بينه وبين كلمة المرور في أي وقت.
- **خيار البصمة صار ظاهراً:** كان في 1.9.0 لا يظهر إلا بعد تفعيل القفل، ويختفي دون توضيح إن لم يقبلها الهاتف. يُذكر الآن دائماً مع السبب، وينصحك «شارك» بتفعيلها بعد تعيين القفل ومرة واحدة عند الفتح.
- **نسيت كلمة المرور أو النقش؟** من فعّل الفتح بالبصمة على أندرويد يؤكد ببصمته ويعيّن غيره، من شاشة القفل أو من الإعدادات. لا يُقبل ذلك ببصمة أُضيفت إلى الهاتف بعد التفعيل، وتنتهي المهلة بعد دقيقتين أو بمغادرة التطبيق.
- **النسخة الشاملة:** نصوص «حول» والخصوصية والترحيب كانت تصف النسخة المحلية («بلا إنترنت»). صارت تصف الشاملة كما هي، ومنها أن البيانات قد تمر مشفّرة عبر خادم وسيط إن تعذّر الاتصال المباشر.
- **لينكس:** لم يعد «شارك» يتجمد عند وصول رسالة على سطح مكتب بلا خدمة إشعارات.

**English:** A pattern can be used in place of the lock password, on phones and computers. The fingerprint option (Android) is now always shown, with the reason when the phone cannot offer it, and Sharik advises turning it on. Forgot the password or the pattern? With the fingerprint on, confirm with it and set a new one, from the lock screen or from Settings. The Global edition's About, privacy and welcome texts now describe that edition, including the public relay. Linux: no more freeze when a message arrives on a desktop without a notification service.

## 2026-12-10 — 1.9.0: قفل التطبيق بكلمة مرور، وحالة الاتصال الحقيقية، والبقاء متصلاً في الخلفية

- **قفل التطبيق:** في الإعدادات ← الخصوصية والأمان، كلمة مرور تُطلب كلما فُتح «شارك» وعند كل دخول للإعدادات. القفل غير مفعّل حتى تفعّله أنت.
  - تُكتب مرتين عند التفعيل، ويمكن إظهارها للتأكد منها قبل اعتمادها. وتغييرها يطلب القديمة ثم الجديدة مرتين.
  - على أندرويد يمكن الفتح ببصمة الإصبع بدل كتابتها، وتبقى كلمة المرور صالحة.
  - يُقفل فور مغادرته أو بعد دقيقة أو 5 أو 15 دقيقة، وبزر القفل في الشريط العلوي في أي وقت.
  - تصلك الرسائل والمكالمات وهو مقفل، والإشعار يذكر المرسل دون نص الرسالة. الرد على مكالمة يطلب كلمة المرور (إلا إذا سمحت بالرد دونها)، والرفض متاح دائماً.
  - بعد خمس محاولات خاطئة ينتظر مدة تتضاعف حتى ساعة، ولا يفيد إعادة تشغيل التطبيق.
- **حالة الاتصال الحقيقية:** كان «متصل» يظهر دائماً حتى بلا أي شبكة. يظهر الآن نوع اتصالك وجودته: واي فاي، أو شبكة سلكية، أو نقطة اتصال، أو بيانات الجوال، ويُذكر إن كان بلا إنترنت. النقر عليها يعرض التفاصيل.
- **المكالمة المرئية:** تختفي الأزرار والاسم بعد ثوانٍ لتخلو الصورة، وتعود بلمسة أو بحركة الفأرة. والصورة الصغيرة لم تعد تقع تحت الأزرار.
- **البلياردو:** توجيه العصا وسحبها في مسكة واحدة دون رفع الإصبع، من الأمام أو بإمساك العصا نفسها. دفعها للأمام يعيدك إلى التوجيه دون ضرب.
- **الألعاب والهاتف أفقي:** تملأ الرقعة ارتفاع الشاشة كله، وتختفي أشرطة الهاتف، وتنتقل الأزرار إلى عمود جانبي.
  - الدردشة بجانب اللعبة: يمين الشاشة في العربية ويسارها في الإنجليزية، بالنص والصوت والتفاعلات. تُخفى وتُظهر بزر، ويُحفظ اختيارك.
  - وهي مخفية تظهر الرسالة الجديدة لحظات أسفل الرقعة، مع عدّاد على الزر.
  - زر «قلب الشاشة» في كل الألعاب لمن أوقف التدوير التلقائي في هاتفه.
- **العمل في الخلفية (أندرويد):** لم يعد محرك الصفحة يجمّد «شارك» بعد دقائق من الانتقال إلى تطبيق آخر أو إطفاء الشاشة.
  - إن جمّده الهاتف رغم البلوتوث أو الموقع يُضاف الصوت الصامت تلقائياً، وإن توقفت الصفحة عن الاستجابة تُشغَّل من جديد.
- **إغلاق الحاسوب (لينكس):** لم يعد «شارك» يعلّق إغلاق النظام أو إعادة تشغيله أو تسجيل الخروج. كان يتصغّر بدل أن يخرج حين تطلب بيئة سطح المكتب إغلاق النوافذ.
- **تحصينات أمنية** بعد مراجعة الشيفرة:
  - أندرويد: لا يُقبل من منتقي الملفات والنغمات إلا ملف يسلّمه التطبيق الآخر. كان يمكن لمنتقٍ خبيث أن يشير إلى ملف خاص بـ«شارك».
  - الحاسوب: النسخ المنشورة لا تقبل أدوات التصحيح ولا متغيراتها، فلا تُستعمل لتجاوز القفل.
  - جهاز غريب على الشبكة لا يستطيع ملء ذاكرة «شارك» ببيانات قبل التحقق منه، ويُغلق الاتصال الذي يخالف الحدود.
  - أنواع أكثر من الملفات القابلة للتنفيذ لا تُفتح من داخل التطبيق، بل تُعرض في مجلدها.
  - Electron 45.7.0.

## 2026-12-09 — 1.8.0: الأجهزة المرتبطة، حسابك نفسه على حتى أربعة أجهزة

- **الأجهزة المرتبطة:** في الإعدادات ← «الأجهزة المرتبطة» تستطيع أن تجعل حسابك نفسه يعمل على حتى أربعة أجهزة (هاتف وحاسوب مثلاً).
  - على كل الأجهزة: الاسم والصورة نفساهما، ونفس جهات الاتصال والمجموعات والمحادثات، وتبقى متزامنة بينها في المنزل أو عبر الإنترنت (النسخة الشاملة).
  - جهات اتصالك تراك شخصاً واحداً. تصلها رسائلك من أي جهاز، ورسائلها تصل كل أجهزتك، والقراءة على جهاز تُحسب على الكل.
  - المكالمة ترن على كل أجهزتك، والجهاز الذي يرد يكمل المكالمة وتتوقف البقية. وكذلك اللعبة تبقى مع الجهاز الذي بدأت عليه.
- **الربط:** يتم من «الجهاز المركزي» بزر «ربط جهاز جديد»، وعلى الجهاز الجديد بزر «ربط هذا الجهاز بحساب موجود».
  - يختار الجهاز المركزي من الإعدادات ما ينتقل من المحادثات: السجل كاملاً، أو آخر سنة، أو شهر، أو أسبوع، أو لا شيء. وتظهر له الخيارات نفسها عند كل ربط.
  - نافذة الربط عشر دقائق، والجهاز الجديد يُختار من القريبين أو بمفتاحه عبر الإنترنت، مع مطابقة الرمز على الشاشتين كإضافة جهة اتصال.
  - الربط لجهاز جديد فقط، بلا جهات اتصال ولا مجموعات.
- **إن ضاع الجهاز المركزي:** أي جهاز مرتبط يستطيع أن يحل محله بكلمة سر الحساب التي اختيرت عند أول ربط (8 أحرف على الأقل).
  - يمكنه أيضاً إزالة الجهاز القديم: ترفضه جهات الاتصال، ويُمسح ما عليه من بيانات شارك حين يتصل.
  - بعد خمس محاولات خاطئة ينتظر الجهاز مدة تتضاعف حتى ساعة.
- **إدارة الأجهزة:** الجهاز المركزي يزيل أي جهاز. وأي جهاز مرتبط يستطيع فك ربطه بنفسه، فيُمسح منه كل ما يخص شارك وتبقى المحادثات على الأجهزة الأخرى.
- **التوافق:** جهات الاتصال على إصدار أقدم من 1.8 تعرف جهازك المركزي وحده، فتصلها رسائلك من الأجهزة الأخرى عبر الجهاز المركزي حين يتصل بها.
- **الأمان:** لا خادم ولا حساب على الإنترنت.
  - لكل جهاز مفتاحه الخاص الذي لا يغادره.
  - مفتاح الحساب يوقّعه مفتاح جهازك الأول مرة واحدة، ثم يوقّع قائمة أجهزتك برقم إصدار. وكل جهة اتصال تتحقق من التوقيعين قبل أن تقبل أي جهاز، والقائمة الأحدث هي التي تُعتمد.
  - نسخة مفتاح الحساب على أجهزتك مختومة بكلمة السر (PBKDF2-SHA256 بـ 600 ألف دورة، ثم AES-256-GCM)، ولا تُرسل لأي جهة اتصال.

## 2026-12-09 — 1.7.0: الترقية إلى النسخة الشاملة من داخل التطبيق، وتخصيص العصا في البلياردو

- **الترقية من «المحلية» إلى «الشاملة» من داخل التطبيق:** في الإعدادات ← التحديثات، زر «الترقية إلى النسخة الشاملة» على الحاسوب والهاتف.
  - لا يحدث شيء إلا بطلبك. يلتقط ملف «الشاملة» من آخر إصدار مستقر (الإصدار نفسه يكفي، فالذي يتغير هو النسخة).
  - التحققات نفسها التي يمر بها أي تحديث: بصمة SHA-256 المنشورة، وعلى أندرويد الحزمة نفسها والتوقيع نفسه. ولا يُقبل إلا ملف «الشاملة»، ولا رجوع تلقائي من «الشاملة» إلى «المحلية».
  - تبقى المحادثات وجهات الاتصال والمفاتيح والإعدادات، والتواصل عبر الإنترنت لا يعمل إلا إذا شغّلته بنفسك.
- **البلياردو:**
  - **دور الخصم واضح:** عصاه تظهر باهتة على الطاولة طوال دوره، حتى قبل أن يحرّكها.
  - **تخصيص العصا:** ستة أشكال (كلاسيكية، أبنوس، ملكية زرقاء، كربون، خمرية، سوداء ذهبية). يختارها صاحب الدعوة لعصاه وحده، وتبقى عصا الخصم كلاسيكية. الجهاز الأقدم يرى العصا الكلاسيكية للطرفين.
  - **الخيارات تُحفظ:** نوع الكرات والقماش والإطار والعصا ووقت الضربة ومسارات الكرات تبقى كما اخترتها حتى تغيّرها. وكذلك حجم اللوحة وعدد البذور في الألعاب الأخرى.
- **الإضافة بالمفتاح أسهل:**
  - زر «لصق» بجانب حقل المفتاح. لا يأخذ من الحافظة إلا مفتاح الجهاز (64 حرفاً)، ولا يصل شيء آخر منها إلى التطبيق، ولا تُقرأ إلا حين تضغطه.
  - نافذة «اسمح بإضافتي» صارت عشر دقائق بدل دقيقتين، لأن المفتاح المرسل إلى بلد آخر يتأخر. وتبقى تُغلق بعد أول إضافة، ومطابقة الرمز على الشاشتين كما هي.
  - رسالة الفشل تشرح الأسباب: النافذة مغلقة، أو النسخة، أو شبكة تحجب الاتصال.
- **مشاركة ملف APK من النسخة الشاملة:** الملف المرسل يحمل اسم النسخة الشاملة (Sharik-Global)، ونص المشاركة يقول صراحة أي نسخة تُنزّل من الموقع، فلا يظنها أحد المحلية.
- **نص مشاركة التطبيق:** صار يذكر كل المميزات: المكالمات الفردية والجماعية، والألعاب كلها، واللعب مع الأهل أو ضد الحاسوب أو اثنين على جهاز واحد، والبلوتوث، والنسخة الشاملة.
- **الترخيص:** البرنامج (تطبيقا الحاسوب وأندرويد) صار بترخيص GNU GPL v3. ويبقى الموقع ونسخة الويب بترخيص GNU AGPL v3 (`web/LICENSE` و`site/LICENSE`).

## 2026-12-08 — 1.6.0: المكالمات المرئية عبر الإنترنت، وعصا الجهاز تتحرك كإنسان في البلياردو

- **المكالمات المرئية عبر الإنترنت بالمفتاح (النسخة «الشاملة»):** الفيديو يُضغط على الجهاز (VP8 عبر WebCodecs) ويمر في القناة المشفّرة نفسها التي تمر فيها الرسائل والصوت، فلا WebRTC ولا خوادم STUN أو TURN، ولا يرى أي وسيط شيئاً منه.
  - **الجودة تتكيّف مع سرعة الاتصال:** يؤكد الطرف الآخر وصول كل صورة، ولا تُلتقط صورة جديدة ما دامت ثلاث صور بلا تأكيد. فإن كثر ما يُترك خُفّضت الجودة، وإن لم يُترك شيء رُفعت قليلاً (من 120 إلى 900 كيلوبت في الثانية، حتى 640 بكسل للضلع الأطول، ونحو 15 صورة في الثانية).
  - **ما يصل يُفحص قبل استعماله:** من الشخص الذي في المكالمة فقط ولهذه المكالمة فقط، وبأنواع معروفة وحد للحجم، وحد لأبعاد الصورة المعروضة.
  - إيقاف الكاميرا وتشغيلها والتبديل بين الكاميرتين تعمل كما في البيت.
  - **تحتاج الإصدار 1.6 أو أحدث على الجهازين.** مع إصدار أقدم تبقى المكالمة صوتية مع تنبيه. والمكالمة الجماعية عبر الإنترنت غير مدعومة بعد. وعبر البلوتوث تبقى المكالمة صوتية لبطئه.
- **الملفات الكبيرة عبر الإنترنت:** قيس نقلها في الاختبار (40 ميغابايت في أقل من ثانية بين نسختين على الحاسوب نفسه)، فكلفة التطبيق نفسه صغيرة، والسرعة الفعلية تحددها الشبكة وكون الاتصال مباشراً أو عبر الوسيط.
- **البلياردو ضد الجهاز:** عصا الجهاز تظهر وتتحرك في دوره كما يلعب إنسان: تدور نحو الضربة بارتجاف خفيف، وتستقر، ثم تُسحب بقدر قوة الضربة، وتتوقف لحظة، ثم تضرب. وصار لعبه أهدأ، فلا يضرب فور توقف الكرات.
- **البلياردو: النتيجة بعد رؤية الضربة:** رسالة الفوز أو الخسارة تنتظر حتى تتوقف الكرات، فترى الكرة الأخيرة تدخل أولاً.
- **بطاقة البلياردو في قائمة الألعاب:** خياراتها (نوع الكرات والقماش والإطار ووقت الضربة ومسارات الكرات) مطويّة تحت زر «الخيارات» بسهم واضح، فتأخذ البطاقة حجم البطاقات الأخرى.
- **عصا الخصم** في اللعب بين جهازين صارت أوضح.

## 2026-12-08 — 1.5.0: التواصل عن بعد عبر الإنترنت مباشرة بمفتاح الجهاز، على الحاسوب والهاتف (النسخة «الشاملة»)

- **المكالمات المرئية عبر الإنترنت غير مدعومة حالياً:** المكالمة عبر الإنترنت صوتية فقط، تمر في القناة المشفّرة نفسها. يظهر هذا التنبيه في الإعدادات وعند بدء مكالمة مرئية. والرسائل والملفات والصور والرسائل الصوتية والألعاب تعمل كلها عبر الإنترنت.

- **الإنترنت مباشرة بالمفتاح (iroh)، دون خادم لـ«شارك» ودون تثبيت أي شيء آخر:** خيار جديد في «التواصل عن بعد»، معطل افتراضياً.
  - لكل جهاز مفتاح يظهر في الإعدادات مع زر «نسخ المفتاح»، وزر «مفتاح جديد» إن وصل المفتاح إلى من لا ينبغي.
  - الإضافة: يضغط أحدكما «اسمح بإضافتي»، ويلصق الآخر مفتاحه، ثم تطابقان الرمز كالعادة.
  - من أضفته في البيت يعرف مفتاحك وحده عبر القناة المشفّرة، فيصل إليك من بعيد دون إضافة جديدة.
  - يحاول الجهازان الاتصال المباشر، فإن تعذّر مرّت البيانات مشفّرة عبر وسيط عام لا يقرؤها.
  - الرسائل والملفات تعمل كالمعتاد. المكالمة عبر الإنترنت صوتية فقط، وتمر في القناة المشفّرة نفسها.
  - تظهر «متصل عبر الإنترنت» في المحادثة، ويُفضَّل اتصال البيت ثم الشبكة الافتراضية ثم الإنترنت ثم البلوتوث.
- **الحماية:** لا يدخل عبر الإنترنت إلا جهات اتصالك المضافة بالرمز، ومن يضيفك في الدقيقتين اللتين تفتحهما. يُرفض الباقي في طبقة النظام قبل أن يصل إلى التطبيق. و«المحلية» لا تحمل iroh أصلاً.
- **الهاتف أيضاً (المرحلة 2):** بمكتبة iroh الرسمية لأندرويد (`computer.iroh:iroh-android` من Maven Central)، للمعالجات arm64 وarmv7. تُحزم في «الشاملة» وحدها؛ «المحلية» على أندرويد تُبنى دونها.
- **الواجهة:** الإنترنت بالمفتاح هو الخيار الأول، والشبكة الافتراضية مطويّة تحت «متقدم» لمن لديه واحدة.

## 2026-12-07 — 1.4.0: نسختان «محلية» و«شاملة»، والتواصل عن بعد عبر شبكة افتراضية خاصة، وشاشة بلياردو مرتبة على الهاتف

- **نسختان من الشيفرة نفسها** تُختاران عند البناء: «المحلية» (LOCAL) كما هي اليوم، لا تتصل إلا بشبكة البيت والقفل في طبقة النظام. و«الشاملة» (GLOBAL) تضيف «التواصل عن بعد» في الإعدادات.
- **المرحلة 0 (الشاملة فقط، معطلة افتراضياً):** التواصل مع أجهزة العائلة البعيدة عبر شبكة افتراضية خاصة (Tailscale أو Headscale أو ZeroTier أو Yggdrasil):
  - عنوان الجهاز على الشبكة الافتراضية يظهر في الإعدادات.
  - «اسمح بإضافتي بالعنوان» لمدة دقيقتين، ثم يضيفه الطرف الآخر بعنوانه وتتطابق الرموز كالعادة.
  - بعد الإضافة يعود الاتصال وحده عبر الشبكة الافتراضية حين تكونان بعيدين، ويُفضَّل اتصال البيت حين يتوفر.
  - تظهر «متصل عبر الشبكة الافتراضية» في المحادثة.
- **التحديث التلقائي لا يخلط النسختين:** كل نسخة لا تُحدَّث إلا بملفاتها. ملفات «الشاملة» تبدأ بـ `Sharik-Global-` و`sharik-global`، فلا تلتقطها «المحلية» ولا الإصدارات السابقة لـ 1.4.
- **تثبيت إحدى النسختين فوق الأخرى** يحتفظ بالبيانات وجهات الاتصال، لأن للتطبيق المعرّف نفسه.
- **البلياردو على الهاتف:** ترتيب الشاشة دون تداخل. الطاولة تأخذ ما بقي من المساحة، والأزرار في صفين مرتبين، والرسالة فوق الطاولة لا تتجاوز سطرين، ولا شريط فارغ مكان تنبيه غياب الخصم.

## 2026-12-07 — 1.3.8: نوافذ منبثقة للمكالمات والدعوات والرسائل، ولعبة لا تعلق حين يغيب الخصم، والأذونات والاقتران بالبلوتوث من داخل التطبيق

### أندرويد: ما يصلك وأنت في تطبيق آخر
- **نافذة منبثقة بتصميم التطبيق** تنزل من أعلى الشاشة فوق أي تطبيق: المكالمة بصورة المتصل وزرّي الرد والرفض (وزر الرد بالكاميرا للمرئية)، ودعوة اللعب بزرّي «العب» و«لاحقاً»، والرسالة بزر «رد» يفتح المحادثة. تُسحب للأعلى لإخفائها. تحتاج إذن «الظهور فوق التطبيقات»، وبدونه يظهر تنبيه أندرويد نفسه أعلى الشاشة.
- **سبب عدم ظهور التنبيه سابقاً**: كانت الإشعارات تُرسل «صامتة» (لأن التطبيق يشغّل نغماته بنفسه)، وأندرويد لا يُظهر الإشعار الصامت أعلى الشاشة بل يضعه في القائمة المنسدلة فقط. صارت تظهر أعلى الشاشة دون صوت مزدوج.
- دعوة اللعب تضيء الشاشة المطفأة كما تفعل المكالمة، وتظهر كاملة على قفل الشاشة.
- أزرار الإشعارات والنوافذ لا تقبلها إلا من التطبيق نفسه: لا يستطيع تطبيق آخر أن يرد على مكالمة أو يقبل دعوة باسمك.

### الأذونات والبلوتوث من الشاشة الرئيسية
- **شريط في الشاشة الرئيسية** يذكر ما ينقص من الأذونات اللازمة (الإشعارات، والنوافذ فوق التطبيقات، والعمل بلا قيود، والمكالمة على قفل الشاشة)، ونقرة واحدة لكل إذن، ويختفي حين تكتمل.
- **الاقتران بالبلوتوث من داخل التطبيق** في نافذة «إضافة جهاز»: «اجعل هاتفي مرئياً» على هاتف، و«ابحث عن هاتف» على الآخر، فيعرض أندرويد الأجهزة القريبة ويتم الاقتران دون الذهاب إلى الإعدادات ودون إذن الموقع، ثم يظهر «شارك» على الهاتف الآخر في القائمة.

### الألعاب
- **لعبة لا تعلق حين يغيب الخصم**: إن خرج من التطبيق أو انقطع اتصاله أو انتهى وقته ولم يلعب، يظهر ذلك فوق الطاولة، ويُطلب من جهازه احتساب انتهاء الوقت، وبعد قليل يظهر زر «احتسب الجولة لي» فتُحتسب لك فائزاً على الجهازين. (بين جهازين بإصدار 1.3.8.)
- **البلياردو**:
  - ترى عصا الخصم باهتة في دوره، تتحرك حيث يصوّب وتُسحب كما يسحبها، وترى أين يضع البيضاء والجيب الذي يسمّيه.
  - **أمسك العصا من أي مكان**: ضع إصبعك أو اضغط بالفأرة حيث تصوّب ثم اسحب للخلف واترك للضرب، وتبقى الطرق الأخرى (سحب العصا نفسها، وشريط القوة، والتثبيت بالنقر).
  - **إظهار مسارات الكرات أو إخفاؤها** يختاره مرسل الدعوة (ظاهرة افتراضياً)؛ يبقى خط التصويب المتقطع.
  - أصوات أقرب إلى الحقيقة: نقرة الكرات، وضربة جلد العصا، وارتطام الحافة، وسقوط الكرة في الجيب وتدحرجها.
  - الكرات المخططة تظهر مخططة في خانة اللاعب.

### الرسائل
- الملف الذي أوقفه الجهاز الآخر (لا مساحة، أو تعذّر الحفظ، أو أوقفه صاحبه) يظهر «فشل» مع السبب بدل «أُلغي»، ومعه زر **أعد المحاولة**؛ والملف الذي ألغيته أنت يمكن **إعادة إرساله**.

### الحاسوب
- إغلاق النافذة يصغّرها إلى شريط المهام ولا يُنهي البرنامج، والنقر على أيقونته في شريط المهام أو في منطقة الإشعارات يفتحها ويصغّرها. «إنهاء» من قائمة الأيقونة.

## 2026-12-06 — 1.3.7: البلوتوث بين الهواتف المقترنة، والبقاء يقظاً بالموقع أو بصوت صامت، وسجل اللعب، والبلياردو بقانون الضربتين ووقت الضربة وتصاميم الطاولة
- **البلوتوث بلا شبكة مشتركة (أندرويد)**: هاتفان مقترنان في إعدادات البلوتوث يتصلان وحدهما حين لا تجمعهما شبكة: الرسائل والملفات والألعاب والمكالمات الصوتية. يمر كل شيء في القناة المشفّرة نفسها وبالمصافحة نفسها، فلا يقل الأمان شيئاً. الأجهزة المقترنة فقط، دون بحث عن أجهزة ولا ظهور لها.
  - **المكالمة عبر البلوتوث صوتية فقط**: يُضغط الصوت (Opus) ويمر في القناة نفسها، لأن البلوتوث لا يحمل شبكة تصلح للمكالمة العادية.
  - **حين تعود الشبكة** ينتقل الاتصال إليها وحده.
  - **الإضافة بالرمز عبر البلوتوث**: هاتف مقترن يعمل عليه «شارك» يظهر في «إضافة جهاز» بعلامة Bluetooth. النظرة إليه لا تُظهر شيئاً على الهاتف الآخر.
  - رأس المحادثة يقول «متصل عبر البلوتوث».
- **البقاء يقظاً كما في GT-BMS**: الخدمة تعمل بنوع «أجهزة متصلة» مع البلوتوث، وبنوع «موقع» إن سمحت بالموقع التقريبي (لا يُقرأ ولا يُحفظ ولا يُرسل). وإن لم يكن البلوتوث ولا الموقع مفعّلين يعمل صوت صامت لا يُسمع ولا يوقف موسيقاك. كل ذلك في الإعدادات > العمل في الخلفية، بأزرار السماح والتشغيل والإقران.
- **سجل اللعب**: سجل دائم لكل طرف (شخص أو مجموعة أو الحاسوب) يحفظ كل جلسة بتاريخها ووقتها وعدد جولاتها والفوز والخسارة والتعادل، مع مجموع لكل لعبة. منفصل عن المحادثة فلا يُمسح بمسحها. يُفتح من زر «سجل اللعب» في نافذة اختيار اللعبة.
- **البلياردو لم تعد تجريبية**، ومعها:
  - **قانون الضربتين**: بعد كل خطأ (سقوط البيضاء، أو لمس كرة الخصم أولاً، أو عدم لمس أي كرة…) يلعب الآخر ضربتين من حيث تقف البيضاء، ومن خلف الخط إن سقطت البيضاء، ويحتفظ بالثانية ما دام يُدخل كراته. وإدخال السوداء قبل أوانها أو في جيب غير المسمّى أو مع خطأ يُخسر الجولة. القانون الجديد بين جهازين بإصدار 1.3.7، والقديم مع 1.3.6.
  - **رسالة وسط الطاولة** بعد كل خطأ تشرح سببه وجزاءه، وبعد إدخال كرة الخصم وحدها، بلغة التطبيق. ويستطيع كل لاعب إيقاف الرسائل التوضيحية عنده وحده بزر ⓘ.
  - **وقت كل ضربة**: مفتوح أو 15 أو 30 أو 60 ثانية، يظهر دائرة تتلاشى وبداخلها الثواني المتبقية، وانتهاء الوقت خطأ.
  - **تصميم الطاولة**: تسعة ألوان للقماش منها الأخضر العشبي، وخمسة إطارات (جوز داكن، بلوط فاتح، ماهوجني، أسود لامع، أبيض عصري).
  - **من يرسل الدعوة يختار** نوع الكرات والقماش والإطار والوقت، فيرى الاثنان الطاولة نفسها.
  - **سحب العصا نفسها للخلف** ثم تركها للضرب، إلى جانب شريط القوة؛ وعلى الحاسوب يثبّت النقر العصا فلا تتبع المؤشر في الطريق إلى شريط القوة، ونقرة أخرى تحررها.
  - **الهاتف أفقياً**: زر يدير الشاشة فتكبر الطاولة والأزرار بجانبها، ويعود الوضع كما كان عند الخروج.
  - **اسم اللعبة يظهر كاملاً** في رأس النافذة على الهاتف، وأيقونة جديدة: الكرة السوداء على الطاولة.
  - المجموعتان تُسمّيان «الكاملة (1–7)» و«المخططة (9–15)».
- **اختبار جديد**: bt.js (بلوتوث محاكى: النظرة، والإضافة بالرمز، والرسائل، والمكالمة الصوتية عبر القناة، والانتقال إلى الشبكة، وسجل اللعب).

## 2026-12-06 — 1.3.6: البلياردو (تجريبية)، وذكاء الألعاب ومستوياتها وشرح قوانينها، والرد والتحديد والتحويل في الرسائل، ورنة دعوة اللعب
- **البلياردو 8 كرات (لعبة تجريبية)**: طاولة مرسومة بالكامل في التطبيق بستة جيوب وحواف حقيقية، وكرات مرقّمة أو حمراء وصفراء، ولون القماش أحمر أو أخضر أو أزرق. تصويب بالإصبع أو الفأرة، وشريط قوة، ولوحة دوران (متابعة، رجوع، جانبي)، ووضع الكرة البيضاء باليد بعد الخطأ، وتسمية جيب السوداء. قوانين 8 كرات كاملة: الكسرة، والطاولة المفتوحة، والأخطاء الأربعة، وخسارة السوداء المبكرة. الفيزياء محددة بخطوة ثابتة وحساب لا يختلف بين الأجهزة، فلا تنتقل إلا الضربة نفسها ويرى الجهازان النتيجة نفسها، ويرفض كل جهاز الضربة غير الصحيحة. تعمل الطاولة قائمة على الهاتف وأفقية على الحاسوب. تُلعب بين جهازين بإصدار 1.3.6 أو أحدث، أو وحدك ضد الجهاز.
- **لعبتان جديدتان**: الطاحونة (صُفّ ثلاثاً فتُزيل قطعة) وخمسة في صف. بلا ألعاب نرد.
- **الحاسوب في البطاقات المتطابقة** لا يعرف أماكن البطاقات: يتذكر ما رآه فقط وينسى حسب المستوى.
- **الشطرنج**: محرك جديد يبحث حركات أعمق مع متابعة التبادلات، وأربعة مستويات حقيقية. ومستوى كل لعبة ظاهر في رأس نافذتها ويمكن تغييره أثناء اللعب.
- **زر «i» لكل لعبة**: يشرح فكرتها وطريقة لعبها وقوانينها وخياراتها وما يفعله الحاسوب في كل مستوى.
- **البطاقات المتطابقة**: 138 صورة في مجموعات متنوعة لا تتكرر في كل جولة.
- **زر إسكات أصوات اللعبة** في رأس نافذتها، ويُعاد تفعيله بالزر نفسه.
- **رنة خاصة لدعوة اللعب** تختلف عن رنة المكالمة.
- **الرسائل**: الرد على رسالة بسحبها يميناً (يظهر اقتباسها)، وسحبها يساراً يفتح خيارات المشاركة داخل التطبيق أو خارجه؛ تحديد عدة رسائل بنقرة مطولة على الهاتف أو Ctrl مع النقر على الحاسوب، ثم النسخ أو التحويل أو الحذف؛ الرسالة المحوّلة تحمل علامة «محوَّلة».
- **عارض الصور**: تكبير بنقرتين أو بإصبعين أو بعجلة الفأرة مع Ctrl، وزر إغلاق، وقائمة ⋮ فيها الرد والمشاركة وحفظ نسخة والحذف.
- **نوافذ التأكيد** (مسح المحادثة، الحذف، الاستسلام…) صارت بتصميم التطبيق على الهاتف والحاسوب بدل نافذة النظام.
- **البقاء متصلاً على أندرويد**: إعادة تشغيل الخدمة إن أُغلقت مع التطبيق، وإيقاظ قصير عند كل حدث، وإعادة تحميل الواجهة إن توقفت، والعودة بعد الإقلاع السريع في بعض الهواتف، وإشعار الخدمة صار هادئاً.
- **إصلاح**: الرسالة المكونة من رموز تعبيرية فقط لم تكن تظهر كبيرة ومتحركة بعد إضافة الرد.
- **اختبارات جديدة**: msgs.js للرسائل و pool.js للبلياردو، وقواعد البلياردو في game-rules.test.mjs.

## 2026-12-05 — 1.3.5: التواصل الخاص بالرمز فقط، والمكالمة تنتظر استيقاظ الجهاز، وإعادة إرسال الملفات، ودعم أندرويد 8 و9
- **أمان: من تعرفه عبر مجموعة فقط** (أضافه مسؤولها ولم تُضِفه أنت بالرمز) يبقى للمجموعة وحدها: رسائلها ومكالمتها وألعابها. الرسائل والملفات والمكالمات والألعاب الخاصة معه تحتاج أن يضيف كلٌّ منكما الآخر بالرمز أولاً. كان ذلك يُقبل دون توثيق، وصار يُرفض عند الاستلام أيضاً مهما كان إصدار الجهاز المرسل. ولا تستطيع إضافته إلى مجموعة تنشئها ولا المشاركة إليه حتى تضيفه بالرمز.
- **نافذة «إضافة جهاز»** كانت تقول «مضاف» عن عضو المجموعة رغم أنه ليس في جهات اتصالك؛ صارت تعرضه «من مجموعة، لم تُضِفه بعد» مع زر «إضافة» بالرمز. والمحادثة الخاصة معه تشرح ذلك وفيها الزر نفسه، وتختفي منها أزرار الاتصال واللعب.
- **الاتصال بجهاز غير متصل** لا يُرفض فوراً: تنتظر المكالمة حتى دقيقة ونصف وتعرض «بانتظار استيقاظ جهازه»، فإن أوقظ الجهاز (منبّه 1.3.3 كل دقيقة) رنّ عنده فوراً. وإن جمّده هاتفه ثانيةً قبل أن يرنّ، تعود المكالمة إلى الانتظار في المهلة نفسها. وإن لم يستيقظ انتهت وسُجّلت «لم يستيقظ الجهاز». وتُلغى في أي لحظة.
- **الملف الذي ينقطع في الطريق** (تجمّد الهاتف الآخر، أو خرج من الشبكة) يعود إلى قائمة الانتظار «بانتظار الاتصال» بدل «فشل الإرسال»، ويُرسل من جديد حين يعود الجهاز، حتى خمس مرات. وما فشل خلال آخر 24 ساعة يُعاد كذلك عند عودة الجهاز. ويستقبل الطرف الآخر الملف المُعاد من جديد، ولا يبقى عنده نصف ملف. ويمكن إلغاء الملف المنتظر.
- **الحاسوب**: الملفات نصف المستلَمة من تشغيل توقف فجأة تُحذف عند بدء «شارك».
- **يُثبَّت الآن على أندرويد 8.0 فأحدث** بعد أن كان يشترط أندرويد 10، فيعمل على الأجهزة اللوحية والهواتف الأقدم.
- لا يتغير شيء على أندرويد 10 فأحدث، فكل ما يلي مشروط بإصدار النظام:
  - **الملفات المستلمة** على أندرويد 8 و9 تُحفظ في Download/GT-SHARIK كما في غيرهما، بعد إذن التخزين الذي يُطلب عند أول تشغيل. يُكتب الملف باسم مخفي حتى يكتمل، ويُحذف إن انقطع الاستلام. وإن رُفض الإذن تُحفظ في مجلد «شارك» الخاص (Android/data).
  - **رنة الهاتف للمكالمة** تتكرر على أندرويد 8 بمشغّل الصوت، لأن مشغّل النغمات فيه لا يكرّر.
  - **الظهور فوق شاشة القفل** عند المكالمة يعمل بالطريقة القديمة على أندرويد 8.0.
  - **التحديث من داخل التطبيق** يتحقق من التوقيع والإصدار بالطريقة المتاحة في أندرويد 8، وبالشروط نفسها: الحزمة نفسها، ومفتاح التوقيع نفسه، وإصدار أحدث.

## 2026-12-05 — 1.3.3: البقاء متصلاً في الخلفية على هواتف ريلمي وأوبو وشاومي
- **السبب**: بيّن الفحص الذاتي أن الهاتف يجمّد «شارك» كلّه بعد ثوانٍ من مغادرته الشاشة، فقد عمل 4% فقط من الوقت والشاشة مطفأة، رغم الخدمة الدائمة وقفل المعالج. هذا ما تفعله هواتف ريلمي وأوبو وون بلس وشاومي بالتطبيقات التي ليست أمامك.
- **الإصلاح، على نمط GT-BMS**:
  - **منبّه كل دقيقة** يُسمح به والهاتف خامل: يوقظ «شارك» لحظة ليعلن وجوده على الشبكة ويعيد الاتصال ويستلم ما ينتظره، فلا تنتظر الرسالة أكثر من دقيقة تقريباً. وإن كان النظام أوقف الخدمة يعيد تشغيلها.
  - **عند تشغيل الهاتف وبعد كل تحديث**: يعود «شارك» وحده إن كان يعمل قبلها، ولا يعود إن اخترت «إنهاء».
  - **وأنت في تطبيق آخر**: إن منحت إذن «شاشة المكالمة فوق التطبيقات» تبقى لـ«شارك» نافذة بحجم نقطة واحدة، شفافة ولا تُلمس، فلا يجمّده الهاتف.
  - **بعد كل تجميد**: يعيد «شارك» الاتصال فور عودته.
  - خدمة البقاء متصلاً من نوع «اتصال بأجهزة» كما في GT-BMS.

## 2026-12-05 — 1.3.2: الرموز التعبيرية، وإصلاح البطاقات المتطابقة، والبقاء متصلاً
- **الرموز التعبيرية**: زر بجانب حقل الكتابة يفتح لوحة رموز مصنّفة (الوجوه، الأيدي والناس، القلوب، الطبيعة، الطعام، الأنشطة) مع آخر ما استعملته. والرسالة المكوّنة من رمز إلى ثلاثة رموز وحدها تظهر **كبيرة ومتحركة** (القلب ينبض، الضحك يهتز، اليد تلوّح، النار تتوهج…)، وتعيد الحركة بلمسة.
- **البطاقات المتطابقة**: الزوج المكتشف كان يعود مقلوباً على ظهره باهتاً بعد الدور التالي؛ صار يبقى مكشوفاً حتى نهاية الجولة.
- **الرنة الافتراضية**: عود — حجاز على كل الأجهزة، ورنة الهاتف خيار متاح كما كانت.
- **حول**: زران لموقع البرنامج ولمستودعه يفتحان المتصفح.
- **العمل في الخلفية (أندرويد)**: بطاقة قيود الشركة المصنّعة صارت نصاً كاملاً بخطوات مرقّمة وتحته زر «افتح الإعدادات»، مع خطوة «تحسين الاستعداد أثناء النوم» في ريلمي وأوبو. ويسجّل «شارك» كل مرة يجمّده فيها النظام ويعرضها هنا. وخدمة البقاء متصلاً معلَنة أيضاً خدمة اتصال بالأجهزة على الشبكة.

## 2026-12-05 — 1.3.1: إصلاحات الهاتف
- **التنسيق**: أزرار الاختيار (من ينشر، مستوى الصعوبة…) كانت تنكسر كلماتها حرفاً حرفاً على الهاتف؛ صارت الكلمات كاملة والأزرار تنتقل إلى سطر ثانٍ عند الحاجة. وحجم «أربعة على التوالي» يُكتب 7×6 لا 6×7.
- **العمل والشاشة مطفأة (أندرويد)**: يُستعاد قفل الوايفاي والبث الجماعي والمعالج عند كل إطفاء للشاشة. وفي «العمل في الخلفية»: زر لإعدادات «شارك» في النظام مع شرح قيود الشركات المصنّعة (ريلمي، أوبو، شاومي…) التي توقف التطبيقات رغم الأذونات، و**فحص ذاتي** يبيّن كم بقي «شارك» يعمل في آخر مرة أُطفئت فيها الشاشة.
- **شاشة الرد كاملة**: إذن جديد اختياري «شاشة المكالمة فوق التطبيقات»؛ حين يُمنح تظهر شاشة الرد كاملة عند الاتصال وأنت في تطبيق آخر، لا الإشعار وحده.
- **اللعب أثناء المكالمة**: زر «العب» في شاشة المكالمة (الثنائية والجماعية) يصغّر المكالمة ويعرض الألعاب للطرف نفسه. وعند الطرف الآخر تُصغَّر المكالمة تلقائياً حين تصله الدعوة، ولا يغطي شريطُ المكالمة عنوانَ نافذة اللعبة.

## 2026-12-05 — 1.3.0: مجموعات بصلاحيات، مكالمات جماعية، ألعاب أكثر، واللعب وحدك
- **المشاركة من التطبيقات الأخرى (أندرويد)**: يظهر «شارك» في قائمة «مشاركة» لأي ملف أو عدة ملفات أو نص؛ يُفتح ويعرض المحادثات والمجموعات لتختار من ترسل إليهم. الملفات الكبيرة تُقرأ قطعةً قطعة ولا تُحمَّل كاملة في الذاكرة.
- **اختيار عدة ملفات** للإرسال يعمل الآن على الهاتف (كان أندرويد يعيد ملفاً واحداً).
- **رأس المحادثة**: الاسم وحالة الاتصال وآخر ظهور في سطر فوق أزرار الاتصال واللعب والمعلومات، فلا يتداخلان على الهاتف.
- **المجموعات**: لمنشئ المجموعة أن يعيّن مشرفين، ويحدد من ينشر (الجميع، المشرفون، هو وحده للعرض فقط، أو أعضاء يختارهم)، ويحذف المجموعة (تبقى عند الأعضاء للقراءة فقط). وله وللمشرفين إخراج عضو أو حظره، والحد من منشوراته (رسالة كل 5 دقائق) أو منعه من النشر. كل جهاز يطبّق القواعد على ما يصله، فلا يمكن لجهاز معدَّل تجاوزها.
- **مكالمة جماعية** في المجموعات (حتى 8 أشخاص، صوت وكاميرا)، كل جهاز يتصل بالآخرين مباشرة داخل الشبكة المحلية، بلا خادم.
- **المكالمة المرئية**: ضوء في الكاميرتين: الكشاف الخلفي مع الكاميرا الخلفية، ومع الأمامية تضيء الشاشة بالأبيض وبأقصى سطوع، ويتبع الضوء الكاميرا عند تبديلها. الصورة تملأ إطارها. زر **تصغير** المكالمة إلى شريط صغير لمتابعة المحادثة أو اللعب.
- **العمل والشاشة مطفأة (أندرويد)**: نبضة من التطبيق كل 5 ثوانٍ تُبقي الاتصالات حية، وخيار جديد «ابقَ متصلاً والشاشة مطفأة» (مفعّل افتراضياً) يُبقي المعالج يقظاً بقدر يسير.
- **ألعاب جديدة**: البطاقات المتطابقة (اقلب بطاقتين وتذكّر؛ 8 أو 12 أو 18 زوجاً، بصور ملوّنة متنوعة)، وقلب الأقراص، والمنقلة. وحلّت البطاقات المتطابقة محل «جِد المختلف» في القائمة (يبقى قبول دعوته من جهاز بالإصدار 1.2).
- **أحجام لكل لعبة**: دائرة وعلامة 3×3 و4×4 و5×5، أربعة على التوالي 7×6 و8×7 و9×8، الدامة 8×8 و10×10، قلب الأقراص 6×6 و8×8 و10×10، المنقلة 3 إلى 6 بذور.
- **العب على هذا الجهاز** من الشاشة الرئيسية: ضد الجهاز بأربعة مستويات (سهل، متوسط، صعب، محترف) أو مع شخص بجانبك تتبادلان الدور. الجهاز يفكّر في الخلفية فلا تتجمد الشاشة.
- **ألعاب المجموعة**: ألعاب الجميع (مربعات النقاط، البطاقات المتطابقة) يلعبها كل من ينضم بالدور؛ وألعاب الاثنين يلعبها اثنان والبقية يشاهدون، والفائز يبقى ويدخل التالي.
- **نهاية الجولة**: بطاقة وسط الشاشة، بقصاصات ملوّنة ولحن صاعد للفائز، وبمطر رمادي ولحن هابط للخاسر؛ تُغلق بـ× دون الخروج من اللعبة، ويبقى «خروج» و«جولة أخرى» في الأسفل.
- **الألوان ثابتة لكل لاعب**: صاحب الدعوة بالأزرق والآخر بالذهبي على الجهازين (كان كل لاعب يرى نفسه بالأزرق).
- **الحديث أثناء اللعب**: زر مكالمة صوتية، ورسالة صوتية تُسجَّل وتُسمع دون مغادرة اللعبة، وتفاعلات سريعة تظهر كبيرة وسط الشاشة ثانيتين.
- إصلاح: الوميض عند كل دور للخصم (كانت نافذة اللعبة تُبنى من جديد فيُعاد ظهورها المتحرك)؛ صارت تتغير في مكانها.
- كل جهاز يُعلم الآخر بإصداره، فلا تُعرض على جهاز بالإصدار 1.2 إلا الألعاب والأحجام التي يعرفها.
- اختبارات: `desktop/test/v13.js` (جهازان: الألعاب والأحجام والألوان والتفاعلات والبطاقات والمجموعات والمكالمة الجماعية)، و`app/test/game-ai.test.mjs` لمستويات الجهاز. نسخ الاختبار لا ترى الأجهزة الحقيقية في الشبكة ولا تراها الأجهزة الحقيقية.

## 2026-12-04 — 1.2.0: ألعاب بين طرفين
- **ست ألعاب** من زر جديد في رأس المحادثة (المحادثات الفردية): دائرة وعلامة، أربعة على التوالي، مربعات النقاط (3×3 أو 4×4 أو 5×5)، الدامة، الشطرنج (التبييت، الأخذ بالتجاوز، الترقية باختيار القطعة، كِش مات، والتعادل بالجمود وبالتكرار ثلاثاً وبخمسين حركة وبنقص القطع)، وجِد المختلف (سهل/متوسط/صعب، أول من يبلغ 5). القواعد والرسوم مأخوذة من مشكاة (GT-MISHKATKIDS).
- دعوة يقبلها الطرف الآخر أو يعتذر عنها، وجولات متتالية بنتيجة (يبدأ الفائز الجولة التالية)، واستسلام، ونافذة تُصغَّر إلى زر صغير لمتابعة المحادثة. ترى كل لوحة من جهتك (الشطرنج والدامة).
- كل جهاز يتحقق من كل حركة بالقواعد نفسها؛ حركة مرفوضة تُنهي اللعبة ولا تُطبَّق. صور «جِد المختلف» من بذرة يصنعها الجهازان معاً (التزام ثم كشف) فلا يختارها أحدهما.
- نتيجة كل لعبة تُحفظ في المحادثة على الجهاز فقط.
- **النقر على مكالمة في المحادثة** يعرض معاودة الاتصال بالطريقة نفسها (صوتية أو مرئية) بعد رسالة تأكيد؛ و**النقر على لعبة** يعرض دعوة جديدة إليها.

## 2026-12-04 — 1.1.2: لا صوت قبل الرد
- إصلاح: في المكالمة المرئية كانت معاينة الكاميرا عند المتصل تشغّل صوت ميكروفونه، فيُسمع الكلام قبل أن يرد الطرف الآخر أو يرفض. صارت المعاينة مكتومة دائماً، ولا يُسمع أي صوت قبل الرد (مع اختبار يتحقق من ذلك عند الطرفين).

## 2026-12-04 — 1.1.1: إصلاح نافذة التحديث على الهاتف، والاسم العربي
- إصلاح: نافذة «إصدار جديد متاح» كانت تتجاوز عرض الهاتف (كلمة طويلة في ملاحظات الإصدار، كبصمة التوقيع) فيختفي زر «تنزيل وتثبيت». صارت أي كلمة طويلة في أي نافذة تنكسر إلى السطر التالي.
- سطح المكتب: يظهر البرنامج في قائمة التطبيقات باسم «شارك» حين تكون لغة النظام العربية (وبـ Sharik في غيرها)، مع وصف وكلمات بحث عربية.
- ملاحظات الإصدارات صارت بلا كلمات طويلة، فتظهر نافذة التحديث كاملة حتى في 1.0.0.

## 2026-12-04 — 1.1.0: رنات حقيقية، مكالمات أوضح، العمل في الخلفية
- **رنات حرة** من صنع المشروع (عود — حجاز، ماريمبا، أجراس، هادئة، هاتف قديم، رقمية) وثلاث نغمات للرسائل، بدل صوت النقرة. يمكن اختيار رنة من رنات الهاتف أو ملف صوتي من الجهاز (حتى 8 ميغابايت، يُتحقق أنه صوت). على أندرويد تتبع الرنة وضع الهاتف (صامت / اهتزاز).
- **مكالمة الكاميرا تتم ولو لم يكن بأحد الجهازين كاميرا أو ميكروفون**؛ يظهر بدل الفيديو صورة الشخص.
- **ثلاثة أزرار** للمكالمة المرئية الواردة: رفض، رد صوتي (الكاميرا من طرف واحد)، رد بالكاميرا. ويمكن تشغيل الكاميرا لاحقاً.
- **تبديل الكاميرا** الأمامية والخلفية؛ النقر على الصورة الصغيرة يكبّرها؛ سحبها إلى أي زاوية؛ زر مكبّر الصوت.
- **أندرويد**: تنبيه مكالمة من النظام بأزرار رد ورفض (و«رد بالكاميرا») فوق التطبيقات، وشاشة المكالمة على الشاشة المقفلة؛ الوايفاي والمعالج يبقيان يعملان أثناء المكالمة، وتنطفئ الشاشة عند الأذن؛ صفحة «العمل في الخلفية» لإذن البطارية والتنبيه بملء الشاشة والإشعارات.
- **سطح المكتب**: إغلاق النافذة يُبقي شارك في شريط المهام (الزر الأيمن ← «إنهاء» يغلقه)، الظهور فوق النوافذ عند الرنين، خيار التشغيل مع بدء الحاسوب.
- **الإعدادات** أقسام في مربعات بأيقونات مع زر العودة.
- **مشاركة التطبيق**: ملف التثبيت (APK على أندرويد)، ورابط الموقع مع نص تعريفي بالعربية أو الإنجليزية يتقدمه #GNUTUX.
- أمان: شارك لم يعد يظهر فوق الشاشة المقفلة إلا أثناء الرنين أو المكالمة (كان يمكن رؤية المحادثات دون فتح القفل). مشاركة الـAPK عبر FileProvider مقصور على نسخة الملف وحدها.
- اختبار جديد `desktop/test/features.js` لكل ما سبق على سطح المكتب.

## 2026-12-03 — 1.0.0: أول إصدار مستقر (سطح المكتب وأندرويد)
- جُرّب على هاتف أندرويد حقيقي مع حاسوب لينكس: الإضافة بالرمز، الرسائل، مكالمة، إرسال ملف.
- إصلاح: اسم ملف طويل (أو رسالة طويلة بلا مسافات) كان يوسّع قائمة المحادثات أكثر من الشاشة فيدفع الصور خارجها، ويوسّع معه نوافذ الإعدادات والإضافة والمجموعة على الهاتف. صار الاسم يُختصر بـ«…» ولا شيء يتجاوز عرض الشاشة.
- إصلاح: فقاعة الملف في المحادثة لا تتجاوز عرض الشاشة.
- رسالة الإضافة في المحادثة صارت «أُضيف هذا الجهاز بعد تطابق الرمز على الجهازين» بدل تكرار ملاحظة التشفير.
- اختبار جديد `desktop/test/narrow.js` يفحص كل النوافذ بعرض هاتف (360 بكسل).

## 2026-12-03 — 0.2.1 (تجريبي): أندرويد + التحديث من داخل التطبيق
- **أندرويد** (`android/`، أندرويد 10+، ثم 8+ منذ 1.3.4): الواجهة نفسها داخل WebView معزول، اكتشاف واتصالات محلية، حفظ في Download/GT-SHARIK، إشعارات الرسائل والمكالمات، العمل في الخلفية، زر الرجوع، مكبّر الصوت في المكالمة المرئية.
- **التحديث من داخل التطبيق** على سطح المكتب وأندرويد: لافتة عند صدور إصدار جديد، تنزيل مع التحقق من بصمة SHA-256، وعلى أندرويد من مفتاح التوقيع أيضاً. يمكن إيقاف البحث التلقائي من الإعدادات.
- مهلة انقطاع الاتصال صارت 100 ثانية (الهواتف تؤخر المؤقتات في الخلفية).

## 2026-12-03 — 0.2.0: شارك يصبح تطبيق مراسلة عائلي على الشبكة المحلية
- **تطبيق جديد** بواجهة مشتركة (`app/`) وغلاف Electron لسطح المكتب (`desktop/`)، بدل نواة Kotlin وواجهة Compose (باقيتان في تاريخ git).
- جهات اتصال بصور وأسماء (12 صورة جاهزة أو صورة من الجهاز)، قائمة المحادثات مع آخر رسالة وعدد غير المقروء والبحث.
- محادثات نصية مع علامات الإرسال والوصول والقراءة و«يكتب…»، ورسائل تنتظر الجهاز الغائب.
- مكالمات صوتية ومرئية (WebRTC بلا خوادم)، سجل المكالمات، رنين وإشعارات.
- رسائل صوتية، صور داخل المحادثة، ملفات بلا حدّ مع تقدّم وإلغاء وإعادة المحاولة.
- مجموعة العائلة مع تعريف الأعضاء ببعضهم.
- إضافة برمز يظهر على الجهازين ويؤكده الطرفان (يحمي الجانبين من الوسيط).
- أيقونات Font Awesome Free، وألوان الشعار، والعربية/الإنجليزية والداكن/الفاتح.
- صفحة المشروع الجديدة بهوية الشعار ولقطات من التطبيق.
- أداة المتصفح `web/` باقية لمشاركة الملفات فقط.

## 2026-12-03 — الهوية الجديدة: شارك — GT-SHARIK
- الاسم الجديد **شارك / GT-SHARIK** (تقريب لـ *share* و *shark*) بدل GT-MOCHARAKA، مع الشعار الجديد والألوان المأخوذة منه (الكحلي والأزرق والأصفر) في المتصفح والموقع وسطح المكتب.
- المستودع: `SalehGNUTUX/GT-SHARIK`، والموقع: https://salehgnutux.github.io/GT-SHARIK/
- المعرّفات الداخلية تغيّرت أيضاً (لم يُصدر شيء بعد): الحزمة `com.gnutux.sharik`، مجلد الإعداد `~/.config/gt-sharik`، حزمة `gt-sharik`، بادئة PeerJS `gtsk-v1-`، تخزين المتصفح `sharik.*`. الأجهزة المحفوظة في نسخة المتصفح السابقة تحتاج اقتراناً جديداً.

## 2026-12-03 — web 1.0 + core/desktop 0.1.0

### نسخة المتصفح (جديدة بالكامل، تحل محل الصفحة القديمة)
- اقتران برمز من 6 أرقام أو رمز QR، مع **موافقة** المستلم و**رمز تحقق** من 4 أرقام على الشاشتين.
- «تذكّر هذا الجهاز» بموافقة الطرفين؛ إعادة اتصال تلقائية بإثبات متبادل مربوط باتصال DTLS؛ «نسيان».
- إرسال ملفات (عدة دفعة واحدة، سحب وإفلات) ونصوص في الاتجاهين؛ قبول/رفض؛ إلغاء؛ تقدّم وسرعة؛ حفظ تلقائي اختياري.
- عربي/إنجليزي وداكن/فاتح بزرّين ظاهرين في الأعلى؛ PWA قابلة للتثبيت.
- أمان: CSP صارمة، مكتبات محفوظة محلياً، مفاتيح غير قابلة للاستخراج، الملفات الواردة خام دائماً، رفض العمل داخل إطار، نبضة لكشف الانقطاع.
- إصلاح عيوب الصفحة القديمة: إرسال القطع كمصفوفات JSON (أبطأ ~4 مرات)، لا تحكم بالتدفق، الملف كاملاً في الذاكرة، روابط «ملفاتي» تتعطل بعد التحميل، ثغرة في تهريب أسماء الملفات.

### النواة وسطح المكتب
- اكتشاف على الشبكة المحلية، مصافحة ECDH بالتزام ورمز من 6 أرقام، AES-256-GCM، الأجهزة المحفوظة.
- حدود ضد التخمين والإغراق (نافذة رمز واحدة لكل عنوان، إيقاف متصاعد بعد الفشل)، فحص المساحة الحرة، صلاحيات 600/700 لملفات المفاتيح.
- واجهة Compose بالعربية والإنجليزية وداكن/فاتح؛ حزمة deb.

### المستودع
- README جديد (القديم كان لمشروع آخر)، SECURITY.md، PLAN.md؛ حذف package.json و sw.js و manifest.json القديمة.
