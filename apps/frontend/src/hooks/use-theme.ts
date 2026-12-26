import { useSyncExternalStore } from 'react';

// ธีม 4 แบบ: สว่าง / มืด / สีเดิม (สีของ Dashboard เดิม slate + indigo) / ปีใหม่ 2027
// เก็บใน localStorage ('light' | 'dark' | 'classic' | 'newyear'; ไม่มีค่า = ปีใหม่ในช่วงเทศกาล นอกนั้นตามระบบ)
// public/theme-boot.js ใส่ class ให้ก่อนวาดหน้าแล้ว ; สีเดิม/ปีใหม่เป็นธีมมืดด้วย จึงใส่ทั้ง "dark" และชื่อธีม
export type Theme = 'light' | 'dark' | 'classic' | 'newyear';
const NAMED: Theme[] = ['classic', 'newyear'];

const listeners = new Set<() => void>();
export const readTheme = (): Theme => {
    const list = document.documentElement.classList;
    const named = NAMED.find((name) => list.contains(name));
    if (named) return named;
    return list.contains('dark') ? 'dark' : 'light';
};

export function setTheme(theme: Theme) {
    const list = document.documentElement.classList;
    list.toggle('dark', theme !== 'light');
    NAMED.forEach((name) => list.toggle(name, theme === name));
    try {
        localStorage.setItem('theme', theme);
    } catch {
        // โหมดส่วนตัว/ปิด storage: ใช้ได้แค่หน้านี้
    }
    listeners.forEach((fn) => fn());
}

export function useTheme(): [Theme, (theme: Theme) => void] {
    const theme = useSyncExternalStore(
        (fn) => {
            listeners.add(fn);
            return () => listeners.delete(fn);
        },
        readTheme,
        () => 'light' as Theme,
    );
    return [theme, setTheme];
}
