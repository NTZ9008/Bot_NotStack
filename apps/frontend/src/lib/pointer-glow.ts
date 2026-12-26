// ✨ แสงตามเมาส์ทั้งแอป — ฟัง pointermove ตัวเดียว แล้วส่งตำแหน่งเป็น --mx/--my ให้การ์ดและปุ่มที่ชี้อยู่
// ตัวแสงวาดด้วย CSS ใน index.css (หัวข้อ "แสงตามเมาส์") ; อยากให้ชิ้นอื่นมีแสงด้วยใส่ class dash-spot
// (ปุ่มอ้างด้วย class เพราะ data-slot โดน trigger ที่ห่ออยู่เขียนทับได้)
const SURFACES = '[data-slot="card"], .group\\/button, [data-sidebar="menu-button"], .dash-spot';

export function trackPointerGlow(doc: Document = document) {
    let frame = 0;
    let last: PointerEvent;
    const paint = () => {
        frame = 0;
        // การ์ดที่มีปุ่มอยู่ข้างใน: ได้แสงทั้งปุ่มและการ์ด
        let surface = (last.target as Element | null)?.closest?.<HTMLElement>(SURFACES);
        while (surface) {
            const { left, top } = surface.getBoundingClientRect();
            surface.style.setProperty('--mx', `${Math.round(last.clientX - left)}px`);
            surface.style.setProperty('--my', `${Math.round(last.clientY - top)}px`);
            surface = surface.parentElement?.closest<HTMLElement>(SURFACES);
        }
    };
    const onMove = (event: PointerEvent) => {
        if (event.pointerType === 'touch') return;
        last = event;
        frame ||= requestAnimationFrame(paint);
    };
    doc.addEventListener('pointermove', onMove, { passive: true });
    return () => {
        doc.removeEventListener('pointermove', onMove);
        cancelAnimationFrame(frame);
    };
}
