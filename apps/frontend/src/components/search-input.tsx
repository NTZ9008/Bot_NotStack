import { tr } from '../lib/i18n';
import { Search, X } from '@/components/icons';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

// ช่องค้นหามาตรฐานพร้อมปุ่มล้างคำค้นหา (สูง h-9 ตรงกับปุ่ม/Select ทั้งระบบ)
export function SearchInput({
    value,
    onChange,
    placeholder,
    className,
    ariaLabel,
}: {
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    className?: string;
    ariaLabel?: string;
}) {
    return (
        <div className={cn('relative', className)}>
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
                type="search"
                aria-label={ariaLabel ?? placeholder}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder}
                className="h-9 pr-9 pl-9 text-sm [&::-webkit-search-cancel-button]:hidden"
            />
            {value && (
                <button
                    type="button"
                    onClick={() => onChange('')}
                    aria-label={tr('common.clearSearch')}
                    className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                    <X className="size-3.5" />
                </button>
            )}
        </div>
    );
}
