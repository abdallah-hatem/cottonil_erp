/**
 * Closed vocabulary for correcting OCR'd Arabic names (from the Protection ERP), written in the
 * cards' and certificates' conventions: no hamza on alef (احمد), ه for a final ta marbuta (فاطمه),
 * compound names joined (عبدالله). A misread word close to a known name is snapped to it; a word
 * with no close entry is kept as read, so a rare name is never forced into a common one.
 */
const NAMES = `
احمد محمد محمود مصطفى على علي عمر عمرو خالد ابراهيم اسماعيل يوسف حسن حسين حسام حمدى حمدي طارق
تامر هشام هانى هاني وليد ياسر ايمن ايهاب اشرف اسامه اسلام انس امير امين انور اكرم عادل عاطف عصام
عماد عمار عزت عزيز عبده عرفه عوض عيد فتحى فتحي فريد فؤاد فوزى فوزي فارس فادى فادي فيصل كريم كمال
كامل مجدى مجدي مدحت مراد مرسى مرسي مصطفي معتز منير منصور مهدى مهدي مؤمن مومن ناصر نبيل نادر نصر
نصار نور نورالدين هانى هيثم وائل وجدى وجيه يحيى يحيي يسرى يسري يونس رامى رامي رامز رضا رفعت
رمضان رجب رشاد رشدى رأفت رافت زكريا زكى زكي زياد زين سامح سامى سامي سعد سعيد سعودى سليمان سلامه
سمير سيد السيد شادى شادي شريف شعبان شوقى صابر صالح صبحى صبري صبرى صفوت صلاح ضياء طلعت طه ظريف
جمال جلال جابر جاد جودة جوده جميل حازم حاتم حافظ حامد حمزه حمادة حماده حسنى حسني بكر بلال باسم
بهاء بدر بدوى ثروت توفيق تقى خليل خميس خيرى دياب ربيع رزق رياض ريان زهير سالم سراج سلطان سند
شاكر شحاته شهاب شوقي صديق عاشور عامر عبيد عدلى عدلي عزالدين علاء عياد غريب فاروق فتح فهمى فهمي
قاسم قطب لطفى لطفي ماهر مازن مبروك متولى متولي محسن مختار مدنى مرزوق مسعد مسعود معاذ معوض مكرم
ممدوح منتصر موسى موسي ميلاد مينا نجيب نشأت نشات نعيم هادى هادي هلال وحيد وهبه ياسين يوسف جرجس
بطرس شنوده
فاطمه عائشه عايشه خديجه مريم زينب سارة ساره نور نوره هدى هدي منى مني منه منة امل امانى اماني
اسماء اسراء ايمان ايه ياسمين رانيا رنا ريم ريهام رحمه رضوى سلمى سلمي سميه سميرة سميره سناء شيماء
شيرين صفاء عبير علا عزه فرح فريده لبنى ليلى ليلي لمياء مها مروه ملك منار نجلاء نادية ناديه نجوى
نسرين نهى نهي نهال هالة هاله هبه هناء هند وفاء ولاء يارا يسرا يسرى دعاء دينا داليا جيهان حنان
حياة حياه حبيبه بسمه بسنت تسنيم تغريد ثناء جنا جميله حنين خلود رباب رشا روان سحر سعاد سهام سهير
شروق شهد صباح عفاف غاده فايزه كريمه ماجده مديحه ميرنا نيره هيام نرمين نيرمين ميرفت سوزان عزيزه
نعمات فوزيه انتصار احلام كوثر نجاه منال ابتسام سعاديه زينات صفيه رقيه نفيسه امينه سهيله ساميه
عليه نبيله ناهد نوال نعمه وداد
عبدالله عبدالرحمن عبدالرحيم عبدالعزيز عبدالحميد عبدالمجيد عبدالفتاح عبدالحليم عبدالمنعم
عبدالسلام عبدالجواد عبدالحكيم عبدالحى عبدالحي عبدالباسط عبدالرازق عبدالرؤف عبدالرءوف عبدالستار
عبدالصمد عبدالعال عبدالعظيم عبدالغنى عبدالغني عبدالقادر عبدالكريم عبداللطيف عبدالمحسن عبدالمطلب
عبدالمقصود عبدالناصر عبدالنبى عبدالنبي عبدالهادى عبدالهادي عبدالوهاب عبدالتواب عبدالبارى
عبدالباري عبدالجليل عبدالخالق عبدالرسول عبدالشافى عبدالشافي عبدالعليم عبدالمعطى عبدالمعطي
عبدالمولى عبدالله
`;

/** Letter variants folded for comparison only: hamza seats, ta marbuta, alef maqsura. */
const fold = (s: string) =>
  s
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');

const index = new Map<string, string>();
for (const word of NAMES.split(/\s+/).filter(Boolean))
  if (!index.has(fold(word))) index.set(fold(word), word);

function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

/**
 * Edits tolerated for a word of this length: short words must match exactly, longer ones may be
 * one letter off. Two was too many: «عبدالحافظ», not in the list, became «عبدالشافى».
 */
const tolerance = (length: number) => (length <= 3 ? 0 : 1);

/** Whether `part` is `whole` with letters dropped: OCR drops letters more than it adds them. */
function contains(whole: string, part: string): boolean {
  let i = 0;
  for (const ch of whole) if (ch === part[i]) i++;
  return i === part.length;
}

function nearest(word: string): { word: string; distance: number } | null {
  const key = fold(word);
  const exact = index.get(key);
  if (exact) return { word: exact, distance: 0 };
  const limit = tolerance(key.length);
  let best: { word: string; distance: number; contains: boolean } | null = null;
  for (const [folded, spelling] of index) {
    if (Math.abs(folded.length - key.length) > limit) continue;
    const d = editDistance(key, folded);
    if (d > limit) continue;
    const within = contains(folded, key);
    if (!best || d < best.distance || (d === best.distance && within && !best.contains))
      best = { word: spelling, distance: d, contains: within };
  }
  return best && { word: best.word, distance: best.distance };
}

/**
 * A name's words snapped to the vocabulary where one is close; two words OCR split apart
 * («عبد الله») are tried joined, as the documents print them. Other words are kept as read.
 */
export function correctName(name: string): string {
  const tokens = name.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const single = nearest(tokens[i]);
    const next = tokens[i + 1];
    const joined = next ? nearest(tokens[i] + next) : null;
    // Joined only onto an exact name: «عبد الحافظ» must not become a neighbouring compound.
    if (joined && joined.distance === 0) {
      out.push(joined.word);
      i++;
    } else {
      // A word that is already a name, up to letter variants (فاطمة, علي), keeps its spelling.
      out.push(single && single.distance > 0 ? single.word : tokens[i]);
    }
  }
  return out.join(' ');
}
