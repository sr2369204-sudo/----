import type { TourDefinition } from './guideway';

import { continueJourney, type ChapterId } from './journey';

/**
 * One spotlight step's look. The id is the same id the screen registers with
 * `useTourTarget`, so a step and its target can never drift apart silently.
 */
export type StepMeta = {
  /** Ionicons glyph shown in the tooltip's chip. */
  icon: string;
  /** A short "try it" line, for the steps where the spotlight stays tappable. */
  hint?: string;
};

export const STEP_META: Record<string, StepMeta> = {
  'home-search': { icon: 'search', hint: 'جرّب: اكتب «الكهف»' },
  'home-continue': { icon: 'bookmark' },
  'home-heart': { icon: 'heart' },
  'home-recordings': { icon: 'mic' },
  'home-actions': { icon: 'grid', hint: 'جرّب: افتح الأذكار' },
  'home-khatma': { icon: 'trophy' },
  'home-surahs': { icon: 'list' },
  'home-streak': { icon: 'flame' },
  'home-settings': { icon: 'settings', hint: 'جرّب: افتح الإعدادات' },

  'reader-page': { icon: 'book', hint: 'جرّب: اضغط على الصفحة' },
  'reader-nav': { icon: 'navigate' },
  'reader-mic': { icon: 'mic' },
  'reader-play': { icon: 'play' },
  'reader-select-zone': { icon: 'hand-left', hint: 'جرّب: اضغط مطوّل على أي كلمة' },
  'sel-ring': { icon: 'ellipse' },
  'sel-play': { icon: 'volume-high', hint: 'جرّب: اسمع الآية' },
  'sel-meaning': { icon: 'information-circle' },
  'sel-tafsir': { icon: 'reader' },
  'sel-highlight': { icon: 'color-palette' },
  'sel-note': { icon: 'create' },
  'sel-search': { icon: 'search' },
  'shuba-word': { icon: 'volume-high' },
  'sel-save': { icon: 'bookmark' },
  'sel-daily-reading': { icon: 'checkmark-circle' },
  'reader-tajweed': { icon: 'color-filter' },
  'reader-shuba': { icon: 'git-compare' },

  'khatma-top': { icon: 'ribbon' },
  'khatma-list': { icon: 'stats-chart' },

  'prayer-hero': { icon: 'time' },
  'prayer-bell': { icon: 'notifications' },
  'prayer-city': { icon: 'location' },

  'adhan-enable': { icon: 'notifications' },
  'adhan-strip': { icon: 'albums' },
  'adhan-muezzin': { icon: 'musical-notes' },
  'adhan-images': { icon: 'images' },

  'azkar-sets': { icon: 'sunny' },
  'azkar-hisn': { icon: 'shield-checkmark' },

  'tajweed-search': { icon: 'search' },
  'tajweed-chapters': { icon: 'library' },

  'heart-map': { icon: 'heart' },
  'heart-multiselect': { icon: 'checkbox' },
  'heart-colors': { icon: 'color-palette' },

  'settings-appearance': { icon: 'moon' },
  'settings-offline': { icon: 'cloud-offline' },
  'settings-downloads': { icon: 'download' },
  'settings-backup': { icon: 'cloud-upload' },

  'occasions-hero': { icon: 'calendar' },
};

export const TOUR_ID: Record<ChapterId, string> = {
  home: 'tour.home',
  reader: 'tour.reader',
  khatma: 'tour.khatma',
  prayer: 'tour.prayer',
  adhan: 'tour.adhan',
  azkar: 'tour.azkar',
  tajweed: 'tour.tajweed',
  heart: 'tour.heart',
  settings: 'tour.settings',
  occasions: 'tour.occasions',
};

export const TOURS: TourDefinition[] = [
  {
    id: TOUR_ID.home,
    onComplete: () => continueJourney('home'),
    onSkip: () => continueJourney('home'),
    steps: [
      {
        id: 'home-search',
        title: 'دوّر على أي حاجة',
        body: 'اكتب اسم سورة، أو رقم آية، أو كلمة من الآية. النتيجة تظهر فورًا، والبحث شغّال من غير نت.',
        cutout: { shape: 'pill', padding: 8 },
        placement: 'bottom',
      },
      {
        id: 'home-continue',
        title: 'كمّل من حيث وقفت',
        body: 'التطبيق فاكر آخر صفحة قريتها. اضغط تكمّل من نفس المكان، أو ثبّت الموضع يرجع لك في الأول.',
        cutout: { shape: 'rounded', radius: 22, padding: 6 },
        placement: 'bottom',
      },
      {
        id: 'home-heart',
        title: 'قلب القرآن',
        body: 'خريطة حفظ على شكل قلب: كل سورة في مكانها، وتشوف منها اللي حفظته واللي لسه.',
        cutout: { shape: 'rounded', radius: 22, padding: 6 },
        placement: 'bottom',
      },
      {
        id: 'home-recordings',
        title: 'ملاحظاتك الصوتية',
        body: 'سجّل ملاحظتك على آية أو كلمة، وكل تسجيلاتك محفوظة هنا.',
        cutout: { shape: 'rounded', radius: 22, padding: 6 },
        placement: 'bottom',
      },
      {
        id: 'home-actions',
        title: 'ستة أبواب',
        body: 'المحفوظات والإشارات، التجويد، الأذكار، الختمة، الصلاة، المناسبات. كل حاجة من هنا.',
        cutout: { shape: 'rounded', radius: 26, padding: 6 },
        placement: 'top',
      },
      {
        id: 'home-khatma',
        title: 'الختمة',
        body: 'اختار النطاق (مصحف كامل أو جزء أو سورة)، وحدّد وردك اليومي، والتطبيق يعدّ معاك ويحسب الباقي.',
        cutout: { shape: 'rounded', radius: 26, padding: 6 },
        placement: 'top',
      },
      {
        id: 'home-surahs',
        title: 'سور القرآن',
        body: 'الفهرس كامل، وتقدر تفلتر المكي والمدني. اضغط أي سورة تفتح المصحف.',
        cutout: { shape: 'rounded', radius: 18, padding: 6 },
        placement: 'bottom',
      },
      {
        id: 'home-streak',
        title: 'أيام متتالية',
        body: 'كل يوم تقرأ فيه بيتسجّل لوحده، والسلسلة بتطول. الشعلة دي بتفكّرك إنك لسه مكمّل.',
        cutout: { shape: 'pill', padding: 8 },
        placement: 'bottom',
      },
      {
        id: 'home-settings',
        title: 'الإعدادات',
        body: 'من هنا تظبّط المظهر وحجم المصحف والتحميل والنسخة الاحتياطية. هنعدّي على كل ده في الآخر.',
        cutout: { shape: 'circle', padding: 8 },
        placement: 'bottom',
      },
    ],
  },
  {
    id: TOUR_ID.reader,
    onComplete: () => continueJourney('reader'),
    onSkip: () => continueJourney('reader'),
    steps: [
      {
        id: 'reader-page',
        title: 'ده المصحف',
        body: 'الصفحة زي المصحف المطبوع. اسحب يمين وشمال تنقّل، واضغط مرة تظهر الأدوات وتختفي.',
        cutout: { shape: 'rounded', radius: 18, padding: 10 },
        placement: 'bottom',
      },
      {
        id: 'reader-nav',
        title: 'الشريط العلوي',
        body: 'من هنا تروح لأي سورة أو صفحة أو جزء، وتفتح دليل التجويد وإعدادات المصحف.',
        cutout: { shape: 'rounded', radius: 18, padding: 6 },
        placement: 'bottom',
      },
      {
        id: 'reader-mic',
        title: 'تسميع',
        body: 'من هنا تبدأ التسميع: الآيات تتغطى بضبابية وانت بتسجل بصوتك، ولما تخلص تظهر وتسمع تسجيلك وتصحح لنفسك.',
        cutout: { shape: 'circle', padding: 8 },
        placement: 'top',
      },
      {
        id: 'reader-play',
        title: 'مشغّل التلاوة',
        body: 'ومن هنا تفتح المشغّل: تختار القارئ، تكرّر آية، تغيّر السرعة، أو تظبّط مؤقّت النوم.',
        cutout: { shape: 'circle', padding: 8 },
        placement: 'top',
      },
      {
        id: 'reader-select-zone',
        title: 'أهم حاجة: اضغط مطوّل',
        body: 'اضغط مطوّل على أي كلمة في الصفحة. هتطلع لك دايرة أدوات حواليها، وكل زرار فيها بيعمل حاجة على الكلمة أو الآية. شوفها دلوقتي.',
        cutout: { shape: 'rounded', radius: 18, padding: 10 },
        placement: 'top',
      },
      {
        id: 'sel-ring',
        title: 'دايرة الكلمة',
        body: 'دي القائمة اللي بتطلع لما تضغط مطوّل على أي كلمة. الأدوات حوالي الكلمة، وكل واحدة بتشتغل على الكلمة أو الآية اللي تحتها.',
        cutout: { shape: 'circle', padding: 26 },
        placement: 'top',
      },
      {
        id: 'sel-play',
        title: 'استماع',
        body: 'يسمّعك الآية من القارئ اللي مختاره. ولو ضغطت مطوّل على الزرار، تفتح لك قايمة أوسع تختار منها النطاق.',
        cutout: { shape: 'circle', padding: 6 },
        placement: 'top',
      },
      {
        id: 'sel-meaning',
        title: 'معنى الكلمة',
        body: 'معنى الكلمة اللي وقفت عليها من معاجم غريب القرآن، وتقدر تتنقّل بين الكلمات اللي حواليها.',
        cutout: { shape: 'circle', padding: 6 },
        placement: 'top',
      },
      {
        id: 'sel-tafsir',
        title: 'تفسير الآية',
        body: 'التفسير الميسّر للآية كلها في صفحة كاملة، وتقدر تتنقّل آية آية من غير ما تسيب مكانك.',
        cutout: { shape: 'circle', padding: 6 },
        placement: 'top',
      },
      {
        id: 'sel-highlight',
        title: 'تمييز',
        body: 'لوّن الآية بلون تختاره، واللون بيفضل عليها وانت راجع لها في أي وقت.',
        cutout: { shape: 'circle', padding: 6 },
        placement: 'top',
      },
      {
        id: 'sel-note',
        title: 'ملاحظة',
        body: 'اكتب ملاحظتك على الآية. ولو ضغطت مطوّل على الزرار ده، تسجّل ملاحظتك بصوتك بدل ما تكتبها.',
        cutout: { shape: 'circle', padding: 6 },
        placement: 'top',
      },
      {
        id: 'sel-save',
        title: 'حفظ',
        body: 'احفظ الكلمة أو الآية، وترجع لها من «المحفوظات» في أي وقت.',
        cutout: { shape: 'circle', padding: 6 },
        placement: 'top',
      },
      {
        id: 'sel-search',
        title: 'بحث في المصحف',
        body: 'تبحث عن الكلمة أو جذرها في المصحف كله، وتشوف كل المواضع اللي جت فيها.',
        cutout: { shape: 'circle', padding: 6 },
        placement: 'top',
      },
      {
        id: 'sel-daily-reading',
        title: 'سجّل وردك',
        body: 'بالزرار ده تسجّل الآية في ورد الختمة، فيتحسب لك في التقدّم وفي الحسنات.',
        cutout: { shape: 'circle', padding: 6 },
        placement: 'top',
      },
      {
        id: 'reader-tajweed',
        title: 'التجويد',
        body: 'الألوان اللي على الحروف دي أحكام التجويد، ومن الزرار ده تفتح الدليل اللي يشرح كل لون وحكمه بأمثلة من القرآن.',
        cutout: { shape: 'circle', padding: 6 },
        placement: 'bottom',
      },
      {
        id: 'reader-shuba',
        title: 'الروايتين',
        body: 'الزرار ده يوريك فروق حفص وشعبة على نفس الصفحة: الكلمات اللي بينهم اختلاف بتتعلم بعلامة ذهبية. شغّلناه لك دلوقتي.',
        cutout: { shape: 'circle', padding: 6 },
        placement: 'bottom',
      },
      {
        id: 'shuba-word',
        title: 'الفرق بين شعبة وحفص',
        body: 'دوسنا لك على كلمة فيها اختلاف: البوكس اللي طالع بيوريك قراءة حفص وقراءة شعبة جنب بعض، وكل واحدة ليها سماعة تسمعها بيها. شغّلنا لك قراءة شعبة.',
        cutout: { shape: 'rounded', radius: 18, padding: 10 },
        placement: 'top',
      },
    ],
  },
  {
    id: TOUR_ID.khatma,
    onComplete: () => continueJourney('khatma'),
    onSkip: () => continueJourney('khatma'),
    steps: [
      {
        id: 'khatma-top',
        title: 'الختمات',
        body: 'من هنا تبدأ ختمة جديدة أو تفتح واحدة شغّالة. تقدر تفتح لحد ٥ ختمات في نفس الوقت، كل واحدة بنطاقها.',
        cutout: { shape: 'rounded', radius: 22, padding: 6 },
        placement: 'bottom',
      },
      {
        id: 'khatma-list',
        title: 'الورد ومتابعته',
        body: 'كل ختمة بتوريك النسبة والباقي وورد اليوم. و«وصلت هنا» بيسجّل اللي قرأته ويحسب الحسنات.',
        cutout: { shape: 'rounded', radius: 26, padding: 6 },
        placement: 'top',
      },
    ],
  },
  {
    id: TOUR_ID.prayer,
    onComplete: () => continueJourney('prayer'),
    onSkip: () => continueJourney('prayer'),
    steps: [
      {
        id: 'prayer-hero',
        title: 'الصلاة القادمة',
        body: 'الوقت الباقي بيتحدّث لحظة بلحظة، والمواقيت محسوبة على جهازك من غير نت.',
        cutout: { shape: 'rounded', radius: 26, padding: 6 },
        placement: 'bottom',
      },
      {
        id: 'prayer-bell',
        title: 'الأذان',
        body: 'من الجرس هنا تختار مؤذن كل صلاة لوحده، وتظبّط صور شاشة الأذان.',
        cutout: { shape: 'circle', padding: 8 },
        placement: 'bottom',
      },
      {
        id: 'prayer-city',
        title: 'مدينتك',
        body: 'اختار مدينتك من القايمة، أو سيبها «تلقائي» على الـ GPS، والتوقيت يتظبّط لوحده.',
        cutout: { shape: 'pill', padding: 6 },
        placement: 'bottom',
      },
    ],
  },
  {
    id: TOUR_ID.adhan,
    onComplete: () => continueJourney('adhan'),
    onSkip: () => continueJourney('adhan'),
    steps: [
      {
        id: 'adhan-enable',
        title: 'فعّل الأذان',
        body: 'من هنا تشغّل الأذان. التطبيق بيقيس على جهازك، ومحتاج إذن الإشعارات والبطارية عشان ميتأخرش.',
        cutout: { shape: 'rounded', radius: 20, padding: 6 },
        placement: 'bottom',
      },
      {
        id: 'adhan-strip',
        title: 'شريط الصلاة',
        body: 'شريط بيفضل في الإشعارات يقولك الوقت الباقي للصلاة الجاية، من غير ما تفتح التطبيق.',
        cutout: { shape: 'rounded', radius: 20, padding: 6 },
        placement: 'bottom',
      },
      {
        id: 'adhan-muezzin',
        title: 'المؤذن',
        body: 'تختار صوت المؤذن لكل صلاة لوحده، وتجرّبه قبل ما تحفظ. وتقدر تسمع أذان الفجر بنفس الصوت.',
        cutout: { shape: 'rounded', radius: 22, padding: 6 },
        placement: 'top',
      },
      {
        id: 'adhan-images',
        title: 'صور شاشة الأذان',
        body: 'اختار الصور اللي تظهر على شاشة الأذان، ورتّبها، وحدّد اللي تحبه.',
        cutout: { shape: 'rounded', radius: 18, padding: 6 },
        placement: 'top',
      },
    ],
  },
  {
    id: TOUR_ID.azkar,
    onComplete: () => continueJourney('azkar'),
    onSkip: () => continueJourney('azkar'),
    steps: [
      {
        id: 'azkar-sets',
        title: 'الأذكار',
        body: 'اختار مجموعة، وهتظهر ذكر ذكر في صفحة كاملة بالعدّاد، زي حالات الواتس.',
        cutout: { shape: 'rounded', radius: 22, padding: 6 },
        placement: 'bottom',
      },
      {
        id: 'azkar-hisn',
        title: 'حصن المسلم',
        body: '١٤٢ ذكر في ١٠ مجموعات، كلها محفوظة على الجهاز وتشتغل من غير نت.',
        cutout: { shape: 'rounded', radius: 18, padding: 6 },
        placement: 'bottom',
      },
    ],
  },
  {
    id: TOUR_ID.tajweed,
    onComplete: () => continueJourney('tajweed'),
    onSkip: () => continueJourney('tajweed'),
    steps: [
      {
        id: 'tajweed-search',
        title: 'دوّر على حكم',
        body: 'اكتب اسم الباب أو الحكم، وتوصله على طول من غير ما تلف في الصور.',
        cutout: { shape: 'pill', padding: 8 },
        placement: 'bottom',
      },
      {
        id: 'tajweed-chapters',
        title: 'الأحكام في صور',
        body: 'الموسوعة مقسّمة أبواب: مقدمات التلاوة، أحكام النون والتنوين، الميم الساكنة. وكل حكم في صورة من المصحف، تضغطها تكبر وتقرأ المثال بوضوح.',
        cutout: { shape: 'rounded', radius: 22, padding: 6 },
        placement: 'bottom',
      },
    ],
  },
  {
    id: TOUR_ID.heart,
    onComplete: () => continueJourney('heart'),
    onSkip: () => continueJourney('heart'),
    steps: [
      {
        id: 'heart-map',
        title: 'خريطة الحفظ',
        body: 'كل خلية سورة. علّم اللي حفظته، والتطبيق يحسب لك نسبة الحفظ والباقي.',
        cutout: { shape: 'rounded', radius: 22, padding: 6 },
        placement: 'bottom',
      },
      {
        id: 'heart-multiselect',
        title: 'تحديد دفعة واحدة',
        body: 'شغّل «تحديد متعدد» تعلّم كذا سورة أو جزء مرة واحدة بدل خلية خلية.',
        cutout: { shape: 'pill', padding: 6 },
        placement: 'bottom',
      },
      {
        id: 'heart-colors',
        title: 'ألوان القلب',
        body: 'خصّص ألوان القلب زي ما تحب، والمراجعة بتوريك السور اللي محتاجة تثبيت.',
        cutout: { shape: 'circle', padding: 6 },
        placement: 'bottom',
      },
    ],
  },
  {
    id: TOUR_ID.settings,
    onComplete: () => continueJourney('settings'),
    onSkip: () => continueJourney('settings'),
    steps: [
      {
        id: 'settings-appearance',
        title: 'المظهر',
        body: 'تلقائي مع النظام، أو فاتح، أو داكن، أو ليلي مريح للعين في القراءة الطويلة.',
        cutout: { shape: 'rounded', radius: 22, padding: 6 },
        placement: 'bottom',
      },
      {
        id: 'settings-offline',
        title: 'المصحف بدون إنترنت',
        body: 'نزّل المصحف مرة واحدة، ويبقى معاك على الجهاز من غير نت.',
        cutout: { shape: 'rounded', radius: 22, padding: 6 },
        placement: 'bottom',
      },
      {
        id: 'settings-downloads',
        title: 'تلاوات وصوت الكلمات',
        body: 'تنزّل تلاوات القارئ اللي تحبه، وصوت نطق الكلمات، وتفضل على الجهاز بدون إنترنت.',
        cutout: { shape: 'rounded', radius: 22, padding: 6 },
        placement: 'bottom',
      },
      {
        id: 'settings-backup',
        title: 'نسخة احتياطية',
        body: 'خد نسخة من محفوظاتك وملاحظاتك، وترجّعها على أي جهاز تاني. ومن هنا كمان تعيد الجولة التعريفية.',
        cutout: { shape: 'rounded', radius: 22, padding: 6 },
        placement: 'top',
      },
    ],
  },
  {
    id: TOUR_ID.occasions,
    onComplete: () => continueJourney('occasions'),
    onSkip: () => continueJourney('occasions'),
    steps: [
      {
        id: 'occasions-hero',
        title: 'المناسبة القادمة',
        body: 'التاريخ الهجري والمناسبة الجاية والوقت الباقي عليها، كل ده محسوب على جهازك. وتحت منها قايمة مناسبات العام الهجري كله، اللي فات واللي جاي.',
        cutout: { shape: 'rounded', radius: 26, padding: 6 },
        placement: 'bottom',
      },
    ],
  },
];
