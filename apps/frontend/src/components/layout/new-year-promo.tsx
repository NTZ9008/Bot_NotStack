import { useState } from 'react';
import { toast } from 'sonner';
import { Sparkles, X } from '@/components/icons';
import { Button } from '@/components/ui/button';
import mascot from '@/features/landing/mascot/thumbs-up.webp';
import { useTheme } from '@/hooks/use-theme';
import { useT } from '@/lib/i18n';
import { isNewYearSeason } from '@/lib/new-year';

// ==========================================
// 🎆 ป้ายแนะนำธีมปีใหม่ (ชั่วคราว) — การ์ดลอยมุมขวาล่างทุกหน้าใน Dashboard ช่วงเทศกาล
// ซ่อนเมื่อใช้ธีมปีใหม่อยู่แล้ว หรือกด "ลองใช้เลย" / "ไว้ทีหลัง" ไปแล้ว (จำไว้ใน localStorage ไม่ถามซ้ำ)
// สีการ์ดตายตัว (ม่วงเที่ยงคืน) ไม่ตามธีมที่ใช้อยู่ จะได้เด่นทั้งธีมสว่างและมืด
// ==========================================
const DISMISS_KEY = 'new-year-promo-2027';

function wasDismissed() {
    try {
        return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
        return false;
    }
}

export function NewYearThemePromo() {
    const [theme, setTheme] = useTheme();
    const [hidden, setHidden] = useState(wasDismissed);
    const t = useT();
    if (hidden || theme === 'newyear' || !isNewYearSeason()) return null;

    const dismiss = () => {
        try {
            localStorage.setItem(DISMISS_KEY, '1');
        } catch {
            // ปิด storage: ซ่อนแค่หน้านี้
        }
        setHidden(true);
    };
    const tryIt = () => {
        setTheme('newyear');
        dismiss();
        toast.success(t('layout.newYearPromoApplied'));
    };

    return (
        <aside
            aria-labelledby="new-year-promo-title"
            className="fixed right-3 bottom-[calc(var(--dash-bottom,0px)+0.75rem)] z-40 w-[min(24rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl bg-[radial-gradient(20rem_12rem_at_100%_0%,#6d28d9,transparent)] bg-[#1a1030] p-4 pr-28 text-white shadow-2xl ring-1 shadow-black/40 ring-white/15 animate-in duration-500 fade-in slide-in-from-bottom-6 motion-reduce:animate-none sm:right-6 sm:bottom-6"
        >
            <img src={mascot} alt="" aria-hidden className="pointer-events-none absolute -right-1 -bottom-16 h-52 w-auto" />
            <button
                type="button"
                onClick={dismiss}
                aria-label={t('layout.newYearPromoLater')}
                className="absolute top-2 right-2 z-10 grid size-10 place-items-center rounded-full bg-black/40 text-white transition-colors hover:bg-black/60 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
            >
                <X className="size-4" />
            </button>
            <h2 id="new-year-promo-title" className="relative flex items-center gap-1.5 text-base font-bold">
                <Sparkles aria-hidden className="size-4 shrink-0 text-[#ffd166]" />
                {t('layout.newYearPromoTitle')}
            </h2>
            <p className="relative mt-1.5 text-sm text-pretty text-white/85">{t('layout.newYearPromoText')}</p>
            <div className="relative mt-3 flex flex-wrap gap-2">
                <Button onClick={tryIt} className="bg-white text-[#1a1030] hover:bg-white/90">
                    {t('layout.newYearPromoTry')}
                </Button>
                <Button variant="ghost" onClick={dismiss} className="text-white hover:bg-white/15 hover:text-white dark:hover:bg-white/15">
                    {t('layout.newYearPromoLater')}
                </Button>
            </div>
        </aside>
    );
}
