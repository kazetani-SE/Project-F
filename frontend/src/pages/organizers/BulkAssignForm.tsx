import { useState, type FormEvent } from 'react';
import * as XLSX from 'xlsx';
import { button, ErrorNotice, field, secondary } from '../../components/ui/CrudUi';
import { ORGANIZER_ROLE_LABEL } from '../../constants/enum/event';
import { useMutation } from '../../hooks/useMutation';
import { eventService } from '../../services/eventService';
import { memberService } from '../../services/memberService';
import type { OrganizerResponse, OrganizerRole } from '../../types/models/event';

const MAX_MEMBERS = 100;
const isHeader = (value: string) => /^(student\s*id|mã sinh viên|mssv)$/iu.test(value);

async function findActiveMember(studentId: string) {
    for (let page = 0; ; page++) {
        const result = await memberService.list({ keyword: studentId, isActive: true, page, size: 20 });
        const member = result.items.find((item) => item.studentId.toUpperCase() === studentId);
        if (member || !result.hasNext) return member;
    }
}

export function BulkAssignForm({ eventId, assigned, onComplete, onClose }: {
    eventId: string;
    assigned: OrganizerResponse[];
    onComplete: (added: OrganizerResponse[]) => void;
    onClose: () => void;
}) {
    const [input, setInput] = useState('');
    const [result, setResult] = useState<{ added: number; skipped: number; failures: string[] }>();
    const file = useMutation();
    const submit = useMutation();
    const busy = file.busy || submit.busy;

    async function readFile(selected: File) {
        if (!/\.(xlsx|xls|csv)$/i.test(selected.name)) throw new Error('Hãy chọn tệp .xlsx, .xls hoặc .csv.');
        const workbook = XLSX.read(await selected.arrayBuffer(), { type: 'array' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        if (!sheet) throw new Error('Tệp không có trang tính.');
        const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, defval: '' });
        const ids = rows.map((row) => row[0]?.trim()).filter(Boolean);
        if (ids.length && isHeader(ids[0])) ids.shift();
        if (!ids.length) throw new Error('Cột đầu tiên không có mã sinh viên.');
        setInput(ids.join('\n'));
        setResult(undefined);
    }

    function assign(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const role = data.get('role') as OrganizerRole;
        const ids = input.split(/[\n,;]+/).map((id) => id.trim()).filter(Boolean);
        if (ids.length && isHeader(ids[0])) ids.shift();
        const unique = [...new Set(ids.map((id) => id.toUpperCase()))];

        void submit.mutate(async () => {
            setResult(undefined);
            if (!unique.length || unique.length > MAX_MEMBERS) {
                throw new Error('Hãy nhập từ 1 đến 100 mã sinh viên khác nhau.');
            }
            const assignedIds = new Set(assigned.map((item) => item.memberId));
            const added: OrganizerResponse[] = [];
            const failures: string[] = [];
            const failedIds: string[] = [];
            let skipped = ids.length - unique.length;

            for (const studentId of unique) {
                try {
                    const member = await findActiveMember(studentId);
                    if (!member) throw new Error('Không tìm thấy thành viên đang hoạt động.');
                    if (assignedIds.has(member.id)) {
                        skipped++;
                        continue;
                    }
                    added.push(await eventService.assign(eventId, { memberId: member.id, role, assignedTasks: null }));
                    assignedIds.add(member.id);
                } catch (error) {
                    failedIds.push(studentId);
                    const message = typeof error === 'object' && error && 'message' in error
                        ? String(error.message) : 'Không thể phân công thành viên.';
                    failures.push(`${studentId} — ${message}`);
                }
            }

            setInput(failedIds.join('\n'));
            setResult({ added: added.length, skipped, failures });
            onComplete(added);
        });
    }

    return <form className="space-y-3 rounded-lg border border-slate-200 p-4" onSubmit={assign}>
        <h3 className="font-medium">Thêm hàng loạt thành viên BTC</h3>
        <p className="text-sm text-slate-600">
            Dùng mã sinh viên của thành viên CLB đang hoạt động. Với tệp Excel hoặc CSV, đặt mã ở cột đầu tiên.
            Có thể dùng tiêu đề studentId, Mã sinh viên hoặc MSSV.
        </p>
        <label className="block">Tệp Excel hoặc CSV
            <input className={field} type="file" accept=".xlsx,.xls,.csv" disabled={busy} onChange={(event) => {
                const selected = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (selected) void file.mutate(() => readFile(selected));
            }} />
        </label>
        <ErrorNotice error={file.error} />
        <label className="block">Danh sách mã sinh viên
            <textarea className={field} rows={5} value={input} disabled={busy}
                placeholder="Mỗi dòng một mã sinh viên" onChange={(event) => setInput(event.target.value)} />
        </label>
        <label className="block">Vai trò áp dụng cho cả danh sách
            <select className={field} name="role" defaultValue="MEMBER" disabled={busy}>
                {Object.entries(ORGANIZER_ROLE_LABEL).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
        </label>
        <ErrorNotice error={submit.error} />
        {result && <div className="space-y-2 text-sm" role="status">
            <p>Đã thêm {result.added} · Bỏ qua {result.skipped} mã trùng hoặc đã thuộc BTC · Lỗi {result.failures.length}</p>
            {result.failures.length > 0 && <ul className="list-disc space-y-1 pl-5 text-rose-800">
                {result.failures.map((failure) => <li key={failure}>{failure}</li>)}
            </ul>}
        </div>}
        <div className="flex gap-3">
            <button className={button} disabled={busy || !input.trim()}>{submit.busy ? 'Đang phân công…' : 'Phân công hàng loạt'}</button>
            <button className={secondary} type="button" disabled={busy} onClick={onClose}>Đóng</button>
        </div>
    </form>;
}
