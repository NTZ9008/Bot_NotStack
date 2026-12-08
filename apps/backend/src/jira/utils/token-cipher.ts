import crypto from 'node:crypto';

// ==========================================
// 🔐 เข้ารหัส Jira API token ก่อนเก็บลงฐานข้อมูล (AES-256-GCM)
// กุญแจได้จาก JWT_SECRET — ถ้าเปลี่ยน JWT_SECRET ต้องกรอก API token ใหม่ในหน้าเว็บ
// รูปแบบที่เก็บ: v1.<iv>.<tag>.<ciphertext> (base64url)
// ==========================================
const VERSION = 'v1';

export class TokenCipher {
    private readonly keys: Buffer[];

    constructor(secret: string | undefined, ...fallbackSecrets: Array<string | undefined>) {
        const seen = new Set<string>();
        const derived: Buffer[] = [];
        for (const candidate of [secret, ...fallbackSecrets]) {
            if (!candidate || candidate.length < 32 || seen.has(candidate)) continue;
            seen.add(candidate);
            derived.push(crypto.createHash('sha256').update(`jira-api-token:${candidate}`).digest());
        }
        this.keys = derived;
    }

    get available(): boolean {
        return this.keys.length > 0;
    }

    encrypt(plain: string): string {
        const primary = this.keys[0];
        if (!primary) throw new Error('ไม่มีกุญแจเข้ารหัส');
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv('aes-256-gcm', primary, iv);
        const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
        return [VERSION, iv, cipher.getAuthTag(), data].map((part) => (typeof part === 'string' ? part : part.toString('base64url'))).join('.');
    }

    // ถอดไม่ได้ (กุญแจเปลี่ยน / ข้อมูลเสีย) = null — ลองถอดด้วยกุญแจหลักก่อนแล้ว fallback กุญแจเดิมเพื่อรองรับการ rotate JWT_SECRET
    decrypt(stored: string): string | null {
        if (this.keys.length === 0 || !stored) return null;
        const [version, iv, tag, data] = stored.split('.');
        if (version !== VERSION || !iv || !tag || data === undefined) return null;
        const ivBuf = Buffer.from(iv, 'base64url');
        const tagBuf = Buffer.from(tag, 'base64url');
        const dataBuf = Buffer.from(data, 'base64url');
        for (const key of this.keys) {
            try {
                const decipher = crypto.createDecipheriv('aes-256-gcm', key, ivBuf);
                decipher.setAuthTag(tagBuf);
                return Buffer.concat([decipher.update(dataBuf), decipher.final()]).toString('utf8');
            } catch {
                // try next fallback key
            }
        }
        return null;
    }
}
