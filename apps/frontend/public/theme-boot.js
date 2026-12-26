// คืนธีม/ภาษาที่เลือกไว้ก่อนวาดหน้า จะได้ไม่กะพริบ — ต้องตรงกับ src/hooks/use-theme.ts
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

    // ไม่เคยเลือก = ตามระบบ ; ธีมที่เลิกใช้แล้ว (classic, christmas, newyear) เป็นธีมมืดทั้งหมด จึงได้ธีมมืด
    const theme = read('theme');
    if (theme ? theme !== 'light' : matchMedia('(prefers-color-scheme: dark)').matches) root.classList.add('dark');
})();
