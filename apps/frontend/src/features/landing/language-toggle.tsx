import { Button } from '@/components/ui/button';
import { tr, useLang } from '@/lib/i18n';

// สลับ ไทย ⇄ English — ป้ายเป็นชื่อภาษาปลายทางในภาษานั้นเอง (อ่านออกแม้ไม่รู้ภาษาที่แสดงอยู่)
export function LanguageToggle() {
    const [lang, setLang] = useLang();
    const next = lang === 'th' ? 'en' : 'th';
    return (
        <Button variant="ghost" lang={next} onClick={() => void setLang(next)} className="px-3">
            {next === 'en' ? 'English' : tr('layout.thaiLanguageName')}
        </Button>
    );
}
