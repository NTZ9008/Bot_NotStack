import { config } from 'zod';

// CSP ของเว็บห้าม eval: ถ้าไม่ปิด JIT zod จะลอง new Function() ตอนเริ่ม แล้วเบราว์เซอร์รายงาน CSP violation ทุกหน้า
config({ jitless: true });
