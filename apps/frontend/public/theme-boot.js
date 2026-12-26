// คืนธีม/ภาษาที่เลือกไว้ก่อนวาดหน้า จะได้ไม่กะพริบ — ต้องตรงกับ src/hooks/use-theme.ts และ src/lib/new-year.ts
// เป็นไฟล์แยก (ไม่ใช่ inline ใน index.html) เพราะ CSP ของเว็บจริง (script-src 'self') บล็อก inline script
(function () {
    const root = document.documentElement;
    const read = function (key) {
        try {
            return localStorage.getItem(key);
        } catch {
            return null; // โหมดส่วนตัว/ปิด storage
        }
    };
    if (read('lang') === 'en') root.lang = 'en';

    let theme = read('theme');
    if (theme === 'christmas') {
        // ธีมคริสต์มาส (ธ.ค. 2026) ถูกแทนด้วยธีมปีใหม่
        theme = 'newyear';
        try {
            localStorage.setItem('theme', theme);
        } catch {
            // จำไม่ได้ก็ย้ายให้ใหม่ทุกครั้งที่เปิด
        }
    }
    if (!theme) {
        // ยังไม่เคยเลือก: ช่วงเทศกาลได้ธีมปีใหม่ นอกช่วงตามระบบ
        const forced = new URLSearchParams(location.search).get('festival');
        const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' });
        if (forced ? forced === 'new-year' : today >= '2026-12-26' && today <= '2027-01-15') theme = 'newyear';
    }

    if (theme === 'classic' || theme === 'newyear') root.classList.add('dark', theme);
    else if (theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)) root.classList.add('dark');
})();
