import { tr } from '../../../../../lib/i18n';
import { createFileRoute } from '@tanstack/react-router';
import { relationBoardQuery } from '@/api/relations';
import { PageHeader } from '@/components/page-header';
import { RelationBoardView } from '@/features/relations/relation-board';
import { parseRelationSearch } from '@/features/relations/selection';
import { useGuildId } from '@/hooks/use-guild';

export const Route = createFileRoute('/_app/servers/$guildId/_manage/relations')({
    validateSearch: parseRelationSearch,
    loaderDeps: ({ search }) => ({ days: search.days ?? 30 }),
    // ไม่รอข้อมูลตอนเปิดจริง: หน้ามีโครงโหลดของตัวเอง และตัวเลือกที่ตั้งไว้ต้องไม่หายตอนเปลี่ยนช่วงเวลา
    loader: ({ context: { queryClient }, params, deps, preload }) => {
        const loading = queryClient.prefetchQuery(relationBoardQuery(params.guildId, { days: deps.days, includeBots: false }));
        return preload ? loading : undefined;
    },
    component: RelationsPage,
});

function RelationsPage() {
    const guildId = useGuildId();
    const search = Route.useSearch();
    const navigate = Route.useNavigate();
    return (
        <>
            <PageHeader help="relations" title={tr('common.relationsBoard')} description={tr('relations.boardIntro')} />
            <RelationBoardView
                key={guildId}
                guildId={guildId}
                search={search}
                onSearch={(next, replace) => void navigate({ search: next, replace, resetScroll: false })}
            />
        </>
    );
}
