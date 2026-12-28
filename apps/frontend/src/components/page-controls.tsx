import { useId, useRef, type ReactNode } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { tr } from '@/lib/i18n';
import { RotateCcw, Save } from '@/components/icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useSaveShortcut } from '@/hooks/use-unsaved-changes';
import { cn } from '@/lib/utils';

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);

// ปุ่ม/สวิตช์มาตรฐานของทุกหน้า เพื่อให้ตำแหน่งและพฤติกรรมเหมือนกัน:
// - สวิตช์เปิด/ปิดทั้งฟีเจอร์ → ใส่ใน PageHeader actions เสมอ (บันทึกทันที)
// - หน้าที่แก้ค่าแล้วต้องกดบันทึก → SaveBar ลอยติดขอบล่าง: [ปุ่มรอง…] ··· [มีการแก้ไข] [ยกเลิกการแก้ไข] [บันทึก]

export function FeatureSwitch({
    checked,
    onCheckedChange,
    disabled,
    label = tr('common.enabled'),
    title,
}: {
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
    disabled?: boolean;
    label?: string;
    title?: string;
}) {
    const id = useId();
    return (
        <Label
            htmlFor={id}
            className={cn(
                'flex h-9 cursor-pointer items-center gap-2.5 rounded-full border px-3.5 text-sm font-medium transition-colors',
                checked ? 'border-success/40 bg-success/8 text-foreground' : 'border-border bg-card text-muted-foreground',
                disabled && 'cursor-not-allowed opacity-60',
            )}
            title={title}
        >
            <span
                aria-hidden
                className={cn('size-2 rounded-full transition-colors', checked ? 'bg-success' : 'bg-muted-foreground/40')}
            />
            {label}
            <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} />
        </Label>
    );
}

export function SaveBar({
    dirty,
    saving,
    onSave,
    onReset,
    invalid,
    saveLabel = tr('common.save'),
    children,
}: {
    dirty: boolean;
    saving: boolean;
    onSave: () => void;
    onReset?: () => void;
    invalid?: boolean;
    saveLabel?: string;
    children?: ReactNode;
}) {
    // Ctrl/⌘ + S บันทึกเฉพาะแถบที่มองเห็น (แท็บที่ซ่อนแต่ยัง mount อยู่จะไม่ถูกบันทึกตามไปด้วย)
    const bar = useRef<HTMLDivElement>(null);
    useSaveShortcut(() => {
        if (dirty && !saving && !invalid && bar.current?.checkVisibility()) onSave();
    });
    return (
        <div
            ref={bar}
            className={cn(
                'sticky bottom-2 z-20 flex flex-col gap-2 rounded-2xl border bg-card/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-soft backdrop-blur-md transition-[border-color,box-shadow] duration-200 sm:bottom-3 sm:flex-row sm:flex-wrap sm:items-center sm:pb-3',
                dirty ? 'border-primary/40 ring-2 ring-primary/15' : 'border-border',
            )}
        >
            {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
            <div className="flex flex-wrap items-center justify-end gap-2 sm:ms-auto">
                {dirty && (
                    <Badge variant="warning" className="mr-auto gap-1.5 sm:mr-0">
                        <span aria-hidden className="size-1.5 rounded-full bg-warning" />
                        {tr('common.youHaveUnsavedChanges')}
                    </Badge>
                )}
                {onReset && (
                    <Button variant="outline" className="flex-1 sm:flex-initial" disabled={!dirty || saving} onClick={onReset}>
                        <RotateCcw /> {tr('common.cancelChanges')}
                    </Button>
                )}
                <Button className="flex-1 sm:flex-initial" onClick={onSave} disabled={!dirty || saving || invalid} title={isMac ? '⌘S' : 'Ctrl+S'}>
                    {saving ? <Spinner /> : <Save />} {saveLabel}
                    <Kbd className="ml-1 hidden border-primary-foreground/25 bg-primary-foreground/15 text-[10px] text-primary-foreground sm:inline-flex">
                        {isMac ? '⌘S' : 'Ctrl+S'}
                    </Kbd>
                </Button>
            </div>
        </div>
    );
}
