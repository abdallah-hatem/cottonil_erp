import type { DocumentKind, IdentityField } from '@cottonil/shared';
import { useText } from '@/shared/locale';

export type ScanErrorKind = 'tooLarge' | 'unsupported' | 'unreadable' | 'network' | 'expired';

export function useNewHireLabels() {
  const { ar, t } = useText();

  const docs: Record<DocumentKind, string> = {
    nationalId: t('National ID', 'الرقم القومي'),
    nationalIdBack: t('ID card · back', 'البطاقة · الخلف'),
    birthCertificate: t('Birth certificate', 'شهادة الميلاد'),
  };

  const fields: Record<IdentityField | 'department' | 'jobTitle' | 'startDate', string> = {
    fullName: t('Full name', 'الاسم الكامل'),
    nationalId: t('National ID (14 digits)', 'الرقم القومي (14 رقم)'),
    birthDate: t('Date of birth', 'تاريخ الميلاد'),
    department: t('Department', 'القسم'),
    jobTitle: t('Job title', 'المسمى الوظيفي'),
    startDate: t('Start date', 'تاريخ التعيين'),
  };

  const scanError = (kind: ScanErrorKind): string => {
    switch (kind) {
      case 'tooLarge':
        return t(
          'Image exceeds the 8 MiB limit. Choose a smaller JPEG or PNG, or enter fields manually.',
          'حجم الصورة يتجاوز 8 ميجابايت. اختر صورة أصغر أو أدخل البيانات يدوياً.',
        );
      case 'unsupported':
        return t(
          'Unsupported file format. Upload a JPEG or PNG image, or enter fields manually.',
          'صيغة الملف غير مدعومة. ارفع صورة JPEG أو PNG أو أدخل البيانات يدوياً.',
        );
      case 'unreadable':
        return t(
          'Could not read text from this image. Try a clearer image or enter fields manually.',
          'تعذر قراءة النص من الصورة. جرّب صورة أوضح أو أدخل البيانات يدوياً.',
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

  return { ar, t, docs, fields, scanError };
}
