import {
  hireAddressMax,
  hireJobTitleMax,
  hireMotherNameMax,
  hireNameMax,
  isoDay,
  latestStart,
  minHireAge,
  normalizeDigits,
  type DocumentKind,
  type HireFormField,
  type HireProblem,
  type IdentityField,
  type Religion,
} from '@cottonil/shared';
import { useText } from '@/shared/locale';

export type ScanErrorKind =
  'tooLarge' | 'unsupported' | 'unreadable' | 'busy' | 'network' | 'expired' | 'pdf';

/** What is wrong with one part of the form: the form's own checks, or the API's refusal. */
export type FieldProblem = HireProblem | 'DUPLICATE_ID' | 'DEPARTMENT_GONE';

/** Keeps a date or number reading left to right inside Arabic text. */
const ltr = (text: string) => `\u2066${text}\u2069`;

export function useNewHireLabels() {
  const { ar, t } = useText();

  const docs: Record<DocumentKind, string> = {
    nationalId: t('ID card · front', 'البطاقة · الأمام'),
    nationalIdBack: t('ID card · back', 'البطاقة · الخلف'),
    birthCertificate: t('Birth certificate', 'شهادة الميلاد'),
  };

  // What each document gives, shown before an upload.
  const docHints: Record<DocumentKind, string> = {
    nationalId: t(
      'Card front: name, national ID and address. A two-page PDF also fills the back.',
      'وجه البطاقة: الاسم والرقم القومي والعنوان. ملف PDF من صفحتين يملأ الظهر أيضاً.',
    ),
    nationalIdBack: t(
      'Card back: national ID, religion and expiry date.',
      'ظهر البطاقة: الرقم القومي والديانة وتاريخ الانتهاء.',
    ),
    birthCertificate: t(
      "Birth certificate: the child's name and national ID, and the mother's name.",
      'شهادة الميلاد: اسم المولود ورقمه القومي واسم الأم.',
    ),
  };

  const fields: Record<IdentityField | 'department' | 'jobTitle' | 'startDate', string> = {
    fullName: t('Full name', 'الاسم الكامل'),
    nationalId: t('National ID (14 digits)', 'الرقم القومي (14 رقم)'),
    birthDate: t('Date of birth', 'تاريخ الميلاد'),
    motherName: t("Mother's name", 'اسم الأم'),
    address: t('Address', 'العنوان'),
    religion: t('Religion', 'الديانة'),
    idExpiryDate: t('ID expiry date', 'تاريخ انتهاء البطاقة'),
    department: t('Department', 'القسم'),
    jobTitle: t('Job title', 'المسمى الوظيفي'),
    startDate: t('Start date', 'تاريخ التعيين'),
  };

  const religions: Record<Religion, string> = {
    muslim: t('Muslim', 'مسلم'),
    christian: t('Christian', 'مسيحي'),
    jewish: t('Jewish', 'يهودي'),
    other: t('Other', 'أخرى'),
  };

  const scanError = (kind: ScanErrorKind): string => {
    switch (kind) {
      case 'pdf':
        return t(
          'Could not open this PDF. Try another file or a photo, or enter fields manually.',
          'تعذر فتح ملف PDF. جرّب ملفاً آخر أو صورة، أو أدخل البيانات يدوياً.',
        );
      case 'tooLarge':
        return t(
          'Image exceeds the 8 MiB limit. Choose a smaller file, or enter fields manually.',
          'حجم الصورة يتجاوز 8 ميجابايت. اختر صورة أصغر أو أدخل البيانات يدوياً.',
        );
      case 'unsupported':
        return t(
          'Unsupported file format. Upload a JPEG, PNG or PDF, or enter fields manually.',
          'صيغة الملف غير مدعومة. ارفع ملف JPEG أو PNG أو PDF أو أدخل البيانات يدوياً.',
        );
      case 'unreadable':
        return t(
          'Could not read text from this image. Try a clearer image or enter fields manually.',
          'تعذر قراءة النص من الصورة. جرّب صورة أوضح أو أدخل البيانات يدوياً.',
        );
      case 'busy':
        return t(
          'The scanner is busy with other documents. Wait a moment, then retry, or enter the fields manually.',
          'القارئ مشغول بمستندات أخرى. انتظر قليلاً ثم أعد المحاولة، أو أدخل البيانات يدوياً.',
        );
      case 'expired':
        return t(
          'Scan reference expired. Re-scan the document or confirm with your verified values.',
          'انتهت صلاحية مرجع المسح. أعد المسح أو أكّد الحفظ بالقيم التي راجعتها.',
        );
      default:
        return t(
          'Scan upload failed. Retry or enter the employee fields manually.',
          'فشل رفع المستند. أعد المحاولة أو أدخل البيانات يدوياً.',
        );
    }
  };

  const missing: Record<HireFormField, string> = {
    fullName: t('Enter the full name.', 'أدخل الاسم الكامل.'),
    nationalId: t('Enter the national ID.', 'أدخل الرقم القومي.'),
    birthDate: t('Enter the date of birth.', 'أدخل تاريخ الميلاد.'),
    motherName: t("Enter the mother's name.", 'أدخل اسم الأم.'),
    address: t('Enter the address.', 'أدخل العنوان.'),
    religion: t('Choose the religion.', 'اختر الديانة.'),
    idExpiryDate: t('Enter the ID expiry date.', 'أدخل تاريخ انتهاء البطاقة.'),
    departmentId: t('Choose a department.', 'اختر القسم.'),
    jobTitle: t('Enter the job title.', 'أدخل المسمى الوظيفي.'),
    startDate: t('Enter the start date.', 'أدخل تاريخ التعيين.'),
    confirmed: t(
      'Check the identity fields, then tick this box.',
      'راجع بيانات الهوية ثم ضع علامة هنا.',
    ),
  };

  /** What to put right in `field`; `value` is what it holds now. */
  const problem = (field: HireFormField, code: FieldProblem, value: string): string => {
    switch (code) {
      case 'REQUIRED':
      case 'NOT_CONFIRMED':
        return missing[field];
      case 'TOO_LONG': {
        const max =
          field === 'jobTitle'
            ? hireJobTitleMax
            : field === 'address'
              ? hireAddressMax
              : field === 'motherName'
                ? hireMotherNameMax
                : hireNameMax;
        return t(`Use ${max} characters or fewer.`, `الحد الأقصى ${max} حرفاً.`);
      }
      case 'NOT_14_DIGITS': {
        const typed = normalizeDigits(value.trim());
        return /^\d+$/.test(typed)
          ? t(
              `The national ID has 14 digits; this one has ${typed.length}.`,
              `الرقم القومي مكوّن من 14 رقماً، وعدد الأرقام المُدخلة ${typed.length}.`,
            )
          : t(
              'The national ID has 14 digits, with no letters or spaces.',
              'الرقم القومي مكوّن من 14 رقماً بدون حروف أو مسافات.',
            );
      }
      case 'NOT_A_DATE':
        return t(
          'Enter a real date as year-month-day, like 1998-06-14.',
          `أدخل تاريخاً صحيحاً بترتيب السنة ثم الشهر ثم اليوم، مثل ${ltr('1998-06-14')}.`,
        );
      case 'BIRTH_IN_FUTURE':
        return t(
          'The date of birth is in the future. Check the year.',
          'تاريخ الميلاد في المستقبل. راجع السنة.',
        );
      case 'UNDER_MIN_AGE':
        return t(
          `The employee must be at least ${minHireAge} years old on the start date.`,
          `يجب ألا يقل عمر الموظف عن ${minHireAge} سنة في تاريخ التعيين.`,
        );
      case 'START_TOO_FAR': {
        const latest = isoDay(latestStart());
        return t(
          `The start date can be at most one year ahead: ${latest} or earlier.`,
          `تاريخ التعيين بحد أقصى سنة من اليوم: ${ltr(latest)} أو قبله.`,
        );
      }
      case 'CONFLICT':
        return t(
          'Choose which document is right, or type the value.',
          'اختر المستند الصحيح أو اكتب القيمة.',
        );
      case 'DUPLICATE_ID':
        return t(
          'An employee with this national ID already exists.',
          'يوجد موظف مسجّل بهذا الرقم القومي بالفعل.',
        );
      case 'DEPARTMENT_GONE':
        return t(
          'This department is no longer available. Choose another department.',
          'هذا القسم لم يعد متاحاً. اختر قسماً آخر.',
        );
    }
  };

  /** The mark on a value a scan filled, naming every document that read it (§2). */
  const readFromDocs = (kinds: readonly DocumentKind[]) => {
    const names = new Intl.ListFormat(ar ? 'ar' : 'en').format(kinds.map((kind) => docs[kind]));
    return t(`Read from ${names}`, `مقروء من ${names}`);
  };

  /** HR typed a value the documents do not read: theirs stays, and the reading is shown (§2). */
  const readOtherwiseBy = (kinds: readonly DocumentKind[], value: string) => {
    const names = new Intl.ListFormat(ar ? 'ar' : 'en').format(kinds.map((kind) => docs[kind]));
    // First-strong isolate: a name may be in either language.
    const read = `\u2068${value}\u2069`;
    return t(
      `Your entry is kept. ${names} reads: ${read}`,
      `أُبقي على ما كتبته. المقروء من ${names}: ${read}`,
    );
  };

  /** The birth date and the one inside the national ID differ: a warning, never a block (§2). */
  const idBirthDate = (inId: string) =>
    t(
      `The national ID says ${inId}. Check both; you can still confirm.`,
      `الرقم القومي يدل على ${ltr(inId)}. راجع القيمتين، ويمكنك التأكيد مع ذلك.`,
    );

  /** The birth date as the national ID encodes it, while HR has not typed their own. */
  const fromId = t('Calculated from the national ID', 'محسوب من الرقم القومي');

  return {
    ar,
    t,
    docs,
    religions,
    fromId,
    docHints,
    fields,
    scanError,
    problem,
    readFromDocs,
    readOtherwiseBy,
    idBirthDate,
  };
}
