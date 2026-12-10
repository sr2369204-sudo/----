import type { TourDefinition } from 'guideway';

import { continueJourney, useJourney, type ChapterId } from './journey';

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

  'reader-page': { icon: 'book', hint: 'جرّب: اضغط على الصفحة' },
  'reader-mic': { icon: 'mic' },
  'reader-play': { icon: 'play' },
  'reader-nav': { icon: 'navigate' },

  'khatma-top': { icon: 'ribbon' },
  'khatma-list': { icon: 'stats-chart' },

  'prayer-hero': { icon: 'time' },
  'prayer-bell': { icon: 'notifications' },
  'prayer-city': { icon: 'location' },

  'azkar-sets': { icon: 'sunny' },
  'azkar-hisn': { icon: 'shield-checkmark' },
};

export const TOUR_ID: Record<ChapterId, string> = {
  home: 'tour.home',
  reader: 'tour.reader',
  khatma: 'tour.khatma',
  prayer: 'tour.prayer',
  azkar: 'tour.azkar',
};

export const TOURS: TourDefinition[] = [
  {
    id: TOUR_ID.home,
    onComplete: () => continueJourney('home'),
    onSkip: () => void useJourney.getState().finish('home'),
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
    ],
  },
  {
    id: TOUR_ID.reader,
    onComplete: () => continueJourney('reader'),
    onSkip: () => void useJourney.getState().finish('reader'),
    steps: [
      {
        id: 'reader-page',
        title: 'ده المصحف',
        body: 'اضغط على الصفحة مرة واحدة تظهر الأدوات. واضغط على أي آية تفتح التفسير الميسر ومعاني الكلمات.',
        cutout: { shape: 'rounded', radius: 18, padding: 10 },
        placement: 'bottom',
      },
      {
        id: 'reader-mic',
        title: 'تسميع',
        body: 'من هنا تبدأ التسميع: التطبيق يسمعك ويصحح لك كلمة بكلمة على الصفحة نفسها.',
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
        id: 'reader-nav',
        title: 'الشريط العلوي',
        body: 'من هنا تروح لأي سورة أو صفحة أو جزء، وتفتح دليل التجويد، وإعدادات المصحف.',
        cutout: { shape: 'rounded', radius: 18, padding: 6 },
        placement: 'bottom',
      },
    ],
  },
  {
    id: TOUR_ID.khatma,
    onComplete: () => continueJourney('khatma'),
    onSkip: () => void useJourney.getState().finish('khatma'),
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
    onSkip: () => void useJourney.getState().finish('prayer'),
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
    id: TOUR_ID.azkar,
    onComplete: () => continueJourney('azkar'),
    onSkip: () => void useJourney.getState().finish('azkar'),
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
];
