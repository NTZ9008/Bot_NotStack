import { useEffect, useRef, useState } from 'react';
import { SearchInput } from '@/components/search-input';
import { tr } from '@/lib/i18n';
import type { BoardGroup } from './circles';
import { Face, groupName, type BoardData } from './parts';

const MAX_MATCHES = 6;

export function PersonSearch({ byId, groups, onPick }: { byId: BoardData['byId']; groups: BoardGroup[]; onPick(id: string): void }) {
    const [text, setText] = useState('');
    const [open, setOpen] = useState(false);
    const root = useRef<HTMLDivElement>(null);
    // จอสัมผัสบางรุ่นแตะนอกช่องแล้วโฟกัสไม่หลุด จึงรอ blur อย่างเดียวไม่ได้
    useEffect(() => {
        if (!open) return;
        const onPress = (event: PointerEvent) => {
            if (!root.current?.contains(event.target as Node)) setOpen(false);
        };
        document.addEventListener('pointerdown', onPress);
        return () => document.removeEventListener('pointerdown', onPress);
    }, [open]);
    const wanted = text.trim().toLowerCase();
    const matches = wanted
        ? [...byId.values()].filter((person) => person.name.toLowerCase().includes(wanted) || person.userId === wanted).slice(0, MAX_MATCHES)
        : [];
    return (
        <div
            ref={root}
            className="relative min-w-0 flex-1 lg:max-w-75"
            onFocus={() => setOpen(true)}
            onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}
            onKeyDown={(event) => {
                if (event.key !== 'Escape' || !open || !wanted) return;
                event.preventDefault(); // ไม่งั้นช่อง search ของเบราว์เซอร์ล้างคำที่พิมพ์
                root.current?.querySelector('input')?.focus();
                setOpen(false);
            }}
        >
            <SearchInput
                value={text}
                onChange={(next) => {
                    setText(next);
                    setOpen(true);
                }}
                placeholder={tr('relations.findPerson')}
                className="[&_input]:h-11"
            />
            {open && wanted && (
                // Safari ไม่โฟกัสปุ่มที่กด โฟกัสจึงต้องมีที่ลงในกล่องนี้ ไม่งั้นกล่องปิดก่อนกดติด
                <div tabIndex={-1} className="outline-none absolute top-full z-20 mt-1.5 w-full rounded-2xl bg-popover p-1.5 shadow-soft ring-1 ring-border">
                    {matches.length === 0 && (
                        <p role="status" className="px-2 py-1.5 text-sm text-muted-foreground">
                            {tr('relations.nobodyByThatName')}
                        </p>
                    )}
                    <ul>
                        {matches.map((person) => {
                            const group = groups.find(({ members }) => members.includes(person.userId));
                            return (
                                <li key={person.userId}>
                                    <button
                                        type="button"
                                        className="flex min-h-12 w-full items-center gap-2.5 rounded-xl px-2 py-1 text-left text-sm outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring"
                                        onClick={() => {
                                            setText('');
                                            onPick(person.userId);
                                        }}
                                    >
                                        <Face person={person} userId={person.userId} className="size-8" />
                                        <span className="min-w-0">
                                            <span className="block truncate font-semibold">{person.name}</span>
                                            <span className="block truncate text-[13px] text-muted-foreground">
                                                {group ? groupName(group, byId) : tr('relations.leftTheServer')}
                                            </span>
                                        </span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}
        </div>
    );
}
