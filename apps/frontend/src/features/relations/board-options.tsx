import type { RelationRole } from '@notstack/shared';
import { SlidersHorizontal } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export interface BoardOptions {
    grouping: 'circle' | 'role';
    excludedRoles: ReadonlySet<string>;
    allLines: boolean;
    showGone: boolean;
    includeBots: boolean;
}

// ปุ่มเลือกหนึ่งอย่างแบบเดียวกับแท็บของ dashboard
export function Segmented({
    label,
    value,
    options,
    onChange,
    className,
}: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onChange(value: string): void;
    className?: string;
}) {
    return (
        <ToggleGroup
            type="single"
            spacing={0}
            aria-label={label}
            value={value}
            onValueChange={(next) => next && onChange(next)}
            className={cn(
                'rounded-full bg-muted p-1 ring-1 ring-border [&>span]:rounded-full [&>span]:bg-card [&>span]:shadow-sm dark:[&>span]:bg-primary/25',
                className,
            )}
        >
            {options.map((option) => (
                <ToggleGroupItem
                    key={option.value}
                    value={option.value}
                    className="h-10 flex-1 rounded-full! px-4! text-muted-foreground hover:bg-transparent data-[state=on]:text-primary pointer-coarse:h-11 dark:data-[state=on]:text-foreground"
                >
                    {option.label}
                </ToggleGroupItem>
            ))}
        </ToggleGroup>
    );
}

function RolePicker({ roles, excluded, onChange }: { roles: RelationRole[]; excluded: ReadonlySet<string>; onChange(next: ReadonlySet<string>): void }) {
    const toggle = (roleId: string, checked: boolean) => {
        const next = new Set(excluded);
        if (checked) next.delete(roleId);
        else next.add(roleId);
        onChange(next);
    };
    return (
        <div className="space-y-2">
            <p className="text-[13px] text-muted-foreground">{tr('relations.countPickedRoles')}</p>
            <div className="flex gap-1">
                <Button size="sm" variant="secondary" className="pointer-coarse:h-11" onClick={() => onChange(new Set())}>
                    {tr('relations.selectAll')}
                </Button>
                <Button size="sm" variant="secondary" className="pointer-coarse:h-11" onClick={() => onChange(new Set(roles.map((role) => role.id)))}>
                    {tr('relations.selectNone')}
                </Button>
            </div>
            <ul className="max-h-56 overflow-y-auto">
                {roles.map((role) => (
                    <li key={role.id}>
                        <Label className="flex min-h-9 items-center gap-2 rounded-md px-1.5 font-normal hover:bg-accent pointer-coarse:min-h-11">
                            <Checkbox checked={!excluded.has(role.id)} onCheckedChange={(checked) => toggle(role.id, checked === true)} />
                            <span className="size-2.5 shrink-0 rounded-full bg-muted-foreground" style={role.color ? { background: role.color } : undefined} />
                            <span className="truncate">{role.name}</span>
                        </Label>
                    </li>
                ))}
            </ul>
        </div>
    );
}

export function OptionsPopover({
    options,
    roles,
    modMap,
    onChange,
}: {
    options: BoardOptions;
    roles: RelationRole[];
    modMap: boolean;
    onChange(patch: Partial<BoardOptions>): void;
}) {
    const switches = [
        { key: 'allLines', label: tr('relations.allLines'), hint: tr('relations.allLinesHint') },
        { key: 'showGone', label: tr('relations.showGone'), hint: tr('relations.showGoneHint') },
        { key: 'includeBots', label: tr('relations.showBots'), hint: tr('relations.showBotsHint') },
    ] as const;
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button variant="outline" aria-label={tr('relations.options')} className="h-11 rounded-xl px-4">
                    <SlidersHorizontal />
                    <span className="max-sm:hidden">{tr('relations.options')}</span>
                </Button>
            </PopoverTrigger>
            <PopoverContent
                align="end"
                sideOffset={8}
                aria-label={tr('relations.options')}
                className="max-h-(--radix-popover-content-available-height) w-80 max-w-[calc(100vw-1.5rem)] gap-3 overflow-y-auto p-4"
            >
                <p className="font-semibold">{tr('relations.groupBy')}</p>
                <Segmented
                    label={tr('relations.groupBy')}
                    value={options.grouping}
                    options={[
                        { value: 'circle', label: tr('relations.circles') },
                        { value: 'role', label: tr('relations.roles') },
                    ]}
                    onChange={(grouping) => onChange({ grouping: grouping as BoardOptions['grouping'] })}
                    className="w-full"
                />
                {options.grouping === 'role' && roles.length > 0 && (
                    <RolePicker roles={roles} excluded={options.excludedRoles} onChange={(excludedRoles) => onChange({ excludedRoles })} />
                )}
                <div className="border-t pt-1.5">
                    {/* แผนที่แอดมินแสดงคนที่ออกไปแล้วและเส้นครบเสมอ */}
                    {(modMap ? switches.filter(({ key }) => key === 'includeBots') : switches).map(({ key, label, hint }) => (
                        <Label key={key} className="flex min-h-12 items-center gap-3 py-1 font-medium">
                            <span className="min-w-0 flex-1">
                                {label}
                                <span id={`relation-${key}`} className="block text-[13px] leading-normal font-normal text-muted-foreground">
                                    {hint}
                                </span>
                            </span>
                            <Switch
                                aria-label={label}
                                aria-describedby={`relation-${key}`}
                                checked={options[key]}
                                onCheckedChange={(checked) => onChange({ [key]: checked })}
                            />
                        </Label>
                    ))}
                </div>
            </PopoverContent>
        </Popover>
    );
}
